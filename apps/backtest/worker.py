# Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
"""App-bundled legacy engine. One JSON request on stdin, one response on stdout.
No HTTP listener. Stdout is reserved for the protocol; libraries log to stderr.
"""
from __future__ import annotations
import asyncio, contextlib, importlib, json, math, os, re, shutil, sys
from pathlib import Path
try:
    import fcntl  # macOS / Linux
except ImportError:  # Windows
    fcntl=None
    import msvcrt
# The desktop shell reads UTF-8 files; never inherit a locale code page (cp949 on Korean Windows).
for _stream in (sys.stdout,sys.stderr):
    with contextlib.suppress(Exception):_stream.reconfigure(encoding='utf-8')
ROOT=Path(__file__).resolve().parent
LEGACY=ROOT/'legacy'
sys.path.insert(0,str(LEGACY))
def default_store():
    if sys.platform=='win32':base=Path(os.environ.get('APPDATA') or Path.home()/'AppData/Roaming')
    elif sys.platform=='darwin':base=Path.home()/'Library/Application Support'
    else:base=Path(os.environ.get('XDG_DATA_HOME') or Path.home()/'.local/share')
    return base/'CandleDock/Backtest'
def lock_exclusive(handle):
    if fcntl:fcntl.flock(handle,fcntl.LOCK_EX);return
    handle.seek(0)
    while True:
        try:msvcrt.locking(handle.fileno(),msvcrt.LK_LOCK,1);return
        except OSError:continue  # LK_LOCK gives up after 10 s; keep waiting like flock does
STORE=Path(os.environ.get('FUNNEST_BACKTEST_DATA',str(default_store())))
STORE.mkdir(parents=True,exist_ok=True)
os.environ.setdefault('MPLCONFIGDIR',str(STORE/'matplotlib'))
# Import can print third party notices. Never contaminate the IPC JSON stream.
with contextlib.redirect_stdout(sys.stderr):
    import app as legacy_app
from i18n import set_lang, get_lang, tr
legacy_app.PORTFOLIO_FILE=str(STORE/'portfolios.json')
legacy_app.DASHBOARD_FILE=str(STORE/'dashboard_history.json')

def initialize_store():
    for name in ['portfolios.json','dashboard_history.json']:
        dest=STORE/name
        if not dest.exists():
            atomic_json(dest,[] if name=='portfolios.json' else {'vr':{},'infinite':{}})

def atomic_json(path,value):
    temp=path.with_suffix('.tmp')
    temp.write_text(json.dumps(value,ensure_ascii=False,allow_nan=False,indent=2),encoding='utf-8')
    temp.replace(path)
legacy_app._save_portfolios=lambda value:atomic_json(STORE/'portfolios.json',value)
legacy_app._save_dashboard=lambda value:atomic_json(STORE/'dashboard_history.json',value)

# Add input OHLC to the public result, so review never fetches a different adjustment.
# Capture at the engine fetch boundary; strategy source/calculation stays untouched.
frames={}
import data.fetcher as fetcher
original_fetch=fetcher.fetch

def capture_fetch(ticker,*args,**kwargs):
    df=original_fetch(ticker,*args,**kwargs)
    frames[str(ticker).upper()]=df.copy(deep=True)
    return df
fetcher.fetch=capture_fetch

# Capture the actual general-strategy simulation frames after calendar alignment.
import strategies.general as general
from strategies.special import discover_special_strategies,load_special_strategy_module
reviews=[]
def price_rows(df):
    return [{'date':str(index.date()),'open':float(row.Open),'high':float(row.High),'low':float(row.Low),'close':float(row.Close),'volume':float(row.get('Volume',0))} for index,row in df.iterrows()]
def simulator(fn):
    def run(ticker,df,*args,**kwargs):
        result=fn(ticker,df,*args,**kwargs)
        result['_chart_data']=price_rows(df)
        return result
    return run
general._simulate_buy_hold=simulator(general._simulate_buy_hold)
general._simulate_accumulate=simulator(general._simulate_accumulate)
def tracked(fn,label,module=None):
    # label is resolved while a request is served (never at import time): the language is only known then.
    # It is a plain string, a (ko,en) tuple, or a zero-argument callable returning the label.
    def current_label():
        if callable(label):return label()
        if isinstance(label,tuple):return tr(*label)
        return label
    def run(*args,**kwargs):
        outcome=fn(*args,**kwargs)
        prefix=current_label()
        items=list(outcome.get('results',[]))
        if module and module.__name__.endswith('.v2_ma'):items+=module.REVIEW_RESULTS
        for item in items:
            ticker=item.get('ticker','')
            if ticker=='Portfolio':continue
            df=frames.get(ticker.upper())
            prices=item.get('_chart_data')
            if prices is None and df is not None:prices=price_rows(df)
            if not prices:continue
            reviews.append({'ticker':ticker,'name':prefix+' · '+item.get('name',ticker),'source_name':item.get('name',''),'chart_data':prices,'chart_basis':'engine-input','currency':item.get('currency',df.attrs.get('currency','USD') if df is not None else 'USD'),'trades':item.get('execution_trades',item.get('trades',[])),'daily_data':item.get('daily_data',[])})
        return outcome
    return run
general.run_buy_hold=tracked(general.run_buy_hold,('거치식','Lump-sum'))
general.run_accumulate=tracked(general.run_accumulate,('적립식','Recurring (DCA)'))
for strategy in discover_special_strategies():
    module=load_special_strategy_module(strategy['id'])
    # Title comes from the strategy module at call time, so it follows the request language.
    module.run=tracked(module.run,(lambda module=module,fallback=strategy['id']:getattr(module,'STRATEGY_TITLE',fallback)),module)

def attach_prices(body):
    if not isinstance(body,dict) or not body.get('ok'):return body
    body['review_results']=reviews.copy()
    for result in body.get('results',[]):
        candidates=[r for r in reviews if r['ticker']==result.get('ticker')]
        if len(candidates)==1:
            source=candidates[0]
            result['chart_data']=source['chart_data'];result['chart_basis']='engine-input'
    return legacy_app.NaNSafeJSONResponse._clean(body)

ALLOWED=re.compile(r'^/api/(?:backtest/(?:general|compare|special/[A-Za-z][A-Za-z0-9_]*)|portfolios(?:/[A-Za-z0-9_-]+)?|dashboard/(?:data|parse|add|delete|export)|ticker/info)$')
async def request(payload):
    from urllib.parse import urlsplit
    # The desktop shell sends the UI language ('ko' | 'en') with every request. Set it before anything else
    # so that every message, template and chart produced below follows it (default: ko).
    set_lang(payload.get('lang') if isinstance(payload,dict) else None)
    parsed=urlsplit(str(payload.get('path','')))
    method=str(payload.get('method','GET')).upper()
    if parsed.scheme or parsed.netloc or not ALLOWED.fullmatch(parsed.path) or method not in ('GET','POST','DELETE'):
        return {'status':400,'body':{'error':tr('허용되지 않은 백테스트 요청입니다.','This backtest request is not allowed.')}}
    data=payload.get('body') or ''
    if not isinstance(data,str) or len(data.encode())>10_000_000:return {'status':413,'body':{'error':tr('요청이 너무 큽니다.','The request is too large.')}}
    frames.clear();reviews.clear()
    sent=[];received=False
    async def receive():
        nonlocal received
        if not received:
            received=True;return {'type':'http.request','body':data.encode(),'more_body':False}
        await asyncio.sleep(3600)
    async def send(message):sent.append(message)
    scope={'type':'http','asgi':{'version':'3.0'},'http_version':'1.1','method':method,'scheme':'http','path':parsed.path,'raw_path':parsed.path.encode(),'query_string':parsed.query.encode(),'headers':[(b'content-type',b'application/json'),(b'host',b'localhost')],'server':('localhost',0),'client':('127.0.0.1',0),'root_path':''}
    await legacy_app.app(scope,receive,send)
    status=next(m['status'] for m in sent if m['type']=='http.response.start')
    raw=b''.join(m.get('body',b'') for m in sent if m['type']=='http.response.body')
    try:body=json.loads(raw)
    except ValueError:body={'text':raw.decode()}
    return {'status':status,'body':attach_prices(body)}

def build_web(target,lang=None):
    # Static pages are rendered once per language (`lang`: 'ko' default | 'en'); the shell serves the matching build.
    from jinja2 import Environment,FileSystemLoader,select_autoescape
    from strategies.special import discover_special_strategies
    set_lang(lang)
    env=Environment(loader=FileSystemLoader(LEGACY/'templates'),autoescape=select_autoescape())
    env.globals['tr']=tr;env.globals['get_lang']=get_lang
    strategies=discover_special_strategies()
    pages=[('general.html','general.html',{'current_page':'general','active_strategy':'buyhold'}),('compare.html','compare.html',{'current_page':'compare'}),('portfolios.html','portfolios.html',{'current_page':'portfolios'}),('dashboard.html','dashboard.html',{'current_page':'dashboard'})]
    pages += [('special.html',f"special-{s['id']}.html",{'current_page':f"special_{s['id']}",'strategy':s}) for s in strategies]
    target.mkdir(parents=True,exist_ok=True)
    shutil.copytree(LEGACY/'static',target/'static',dirs_exist_ok=True)
    for template,name,ctx in pages:
        html=env.get_template(template).render(special_strategies=strategies,**ctx)
        html=html.replace('href="/general','href="general.html').replace('href="/compare"','href="compare.html"').replace('href="/portfolios"','href="portfolios.html"').replace('href="/dashboard"','href="dashboard.html"')
        html=re.sub(r'href="/special/([\w]+)"',r'href="special-\1.html"',html)
        html=html.replace('"/static/','"static/')
        for remote,local in [('https://cdn.jsdelivr.net/npm/flatpickr/dist/flatpickr.min.css','flatpickr.min.css'),('https://npmcdn.com/flatpickr/dist/themes/dark.css','dark.css'),('https://cdn.jsdelivr.net/npm/flatpickr/dist/l10n/ko.js','ko.js'),('https://cdn.jsdelivr.net/npm/flatpickr','flatpickr.min.js'),('https://cdn.jsdelivr.net/npm/chart.js@4','chart.umd.js')]:
            html=html.replace(remote,'static/vendor/'+local)
        # The ko and en builds sit in sibling folders (backtest/, backtest-en/). Send the viewer to the one that matches the stored app language.
        html=html.replace('</head>','<script>window.__funnestBacktest=true;(function(){var s;try{s=localStorage.getItem("candledock-lang")}catch(e){}var w=String(s||navigator.language||"en").toLowerCase().indexOf("ko")===0?"ko":"en",h=document.documentElement.lang==="en"?"en":"ko";if(w!==h){var u=location.href.replace(new RegExp("/backtest(-en)?/"),w==="en"?"/backtest-en/":"/backtest/");if(u!==location.href)location.replace(u)}})();</script></head>')
        html=html.replace('</body>','<script src="integration.js"></script></body>')
        html=html.replace('<span class="sidebar-logo-text">Backtest</span>','<span class="sidebar-logo-text">CandleDock Backtest</span>')
        html=html.replace('<span class="sidebar-logo-badge">Beta</span>','<span class="sidebar-logo-badge">'+tr('일봉','Daily')+'</span>')
        (target/name).write_text(html,encoding='utf-8')
    shutil.copy2(ROOT/'integration.js',target/'integration.js')

if __name__=='__main__':
    with contextlib.redirect_stdout(sys.stderr):
        with (STORE/'worker.lock').open('a') as lock:
            lock_exclusive(lock)
            initialize_store()
            if len(sys.argv)>1 and sys.argv[1]=='--build-web':
                # usage: worker.py --build-web <target-dir> [ko|en]
                build_web(Path(sys.argv[2]),sys.argv[3] if len(sys.argv)>3 else None);out={'ok':True}
            else:
                try:out=asyncio.run(request(json.loads(sys.stdin.buffer.read(10_000_001))))
                except Exception as error:out={'status':500,'body':{'error':str(error)}}
    sys.stdout.write(json.dumps(out,ensure_ascii=False,allow_nan=False))
