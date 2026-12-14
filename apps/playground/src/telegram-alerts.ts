// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import {supportsExtendedHours} from './datafeeds/extended-hours';
import {resolutionLabel, type Chart} from '@funnest/charts';
import {MarketDatafeed} from './market-datafeed';
import type {Snapshot} from './datafeeds/yahoo';
import {evaluateAlert, isQueuedAlert, type Rule} from './telegram-rules';

type Bridge = {postMessage(message: Record<string, string>): Promise<unknown>};
const STORAGE_KEY = 'fnc-telegram-rules-v1';
const POLL_MS = 60_000;
const MAX_RULES = 12;

function readRules(): Rule[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(value) ? value.slice(0, MAX_RULES) : [];
  } catch { return []; }
}

export function mountTelegramAlerts(chart: Chart, chartExtendedHours: () => boolean) {
  const button = document.getElementById('telegram-alerts')!;
  const host = (window as Window & {webkit?: {messageHandlers: {desktop: Bridge}}}).webkit?.messageHandlers.desktop;
  if (!host) {
    button.hidden = true;
    return;
  }

  const dialog = document.createElement('dialog');
  dialog.className = 'price-dialog telegram-dialog';
  dialog.setAttribute('aria-labelledby','telegram-title');
  dialog.innerHTML = `
    <header><h2 id="telegram-title">텔레그램 알림</h2><button type="button" id="telegram-close" aria-label="닫기">×</button></header>
    <p class="line-help">앱이 열려 있고 Mac이 깨어 있을 때 약 1분마다 저장한 종목을 확인합니다.</p>
    <form id="telegram-connection">
      <label>봇 토큰<input name="token" type="password" required autocomplete="off" spellcheck="false"></label>
      <label>Chat ID<input name="chatID" required autocomplete="off" spellcheck="false" placeholder="-100… 또는 @채널명"></label>
      <div class="telegram-actions">
        <button type="submit">연결 정보 저장</button>
        <button type="button" id="telegram-test">테스트 메시지 보내기</button>
        <button type="button" id="telegram-remove">연결 해제</button>
      </div>
    </form>
    <p id="telegram-status" role="status"></p>
    <h3>현재 차트에 조건 추가</h3>
    <p id="telegram-context"></p>
    <form id="telegram-rule">
      <label>조건 종류<select name="kind"><option value="price">가격</option><option value="macd">MACD 교차</option></select></label>
      <label>판정 시점<select name="mode"></select></label>
      <label>방향<select name="direction"></select></label>
      <label id="telegram-price-field">지정 가격<input name="price" type="number" min="0" step="any"></label>
      <fieldset id="telegram-macd-fields" hidden>
        <legend>MACD EMA 기간</legend>
        <label>빠른<input name="fast" type="number" min="1" max="2000" step="1" value="12"></label>
        <label>느린<input name="slow" type="number" min="2" max="2000" step="1" value="26"></label>
        <label>시그널<input name="signal" type="number" min="1" max="2000" step="1" value="9"></label>
      </fieldset>
      <div class="telegram-actions"><button type="submit">알림 조건 추가</button></div>
    </form>
    <p class="line-help">가격 도달은 조회한 봉의 범위를 확인합니다. 진행 중 MACD 신호는 봉 마감 전에 바뀔 수 있습니다.</p>
    <section id="telegram-mcp-section" hidden>
      <h3>Claude Code가 제안한 조건</h3>
      <div id="telegram-mcp-list" class="line-list"></div>
    </section>
    <h3>저장한 조건</h3><div id="telegram-list" class="line-list"></div>
  `;
  document.body.append(dialog);
  const get = <T extends HTMLElement>(id: string) => dialog.querySelector<T>(`#${id}`)!;
  const form = get<HTMLFormElement>('telegram-rule');
  const connection = get<HTMLFormElement>('telegram-connection');
  const status = get('telegram-status');
  const tell = (message:string) => { status.textContent = message; };
  const field = <T extends HTMLInputElement | HTMLSelectElement>(name:string) => form.elements.namedItem(name) as T;
  const input = (name:string) => field<HTMLInputElement>(name);
  const select = (name:string) => field<HTMLSelectElement>(name);
  const test = get<HTMLButtonElement>('telegram-test');
  const remove = get<HTMLButtonElement>('telegram-remove');

  let rules = readRules();
  let connected = false;
  let busy = false;
  let generation = 0;
  const snapshots = new Map<string,Snapshot>();
  const lastSent = new Map<string,number>();
  const feed = new MarketDatafeed();

  function context() {
    const symbol=chart.symbolInfo?.symbol;
    const resolution=chart.currentResolution;
    if (!symbol || !resolution || symbol.startsWith('BACKTEST:')) return undefined;
    const supportsExtended = supportsExtendedHours(chart.symbolInfo,resolution);
    return {symbol,resolution,...(supportsExtended ? {extendedHours:chartExtendedHours()} : {})};
  }
  function renderContext() {
    const current = context();
    get('telegram-context').textContent = current
      ? `${current.symbol} · ${resolutionLabel(current.resolution,'ko')}${current.extendedHours === undefined ? '' : current.extendedHours ? ' · 프리·애프터 포함' : ' · 정규장'}`
      : '시세 차트에서 종목과 봉 주기를 선택해주세요.';
    form.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled = !current;
  }
  function options(element: HTMLSelectElement, entries: [string,string][]) {
    element.replaceChildren(...entries.map(([key,label]) => new Option(label,key)));
  }
  function renderForm() {
    const macd = select('kind').value === 'macd';
    get('telegram-price-field').hidden = macd;
    get('telegram-macd-fields').hidden = !macd;
    input('price').required = !macd;
    options(select('mode'),macd ? [['close','봉 마감 확인'],['live','봉 진행 중']] : [['touch','가격 도달'],['close','봉 마감 종가 교차']]);
    options(select('direction'),macd ? [['both','BUY / SELL 모두'],['up','BUY / LONG'],['down','SELL / SHORT']]
      : [['both','양방향'],['up','상향'],['down','하향']]);
    if (macd) {
      const indicator = chart.getIndicators().find(i=>i.type==='macd-strategy');
      if (indicator) for (const name of ['fast','slow','signal']) input(name).value=String(indicator.params[name]);
    }
  }
  function renderRules() {
    button.setAttribute('aria-pressed',String(connected && rules.some(r=>r.enabled)));
    test.disabled = !connected;
    remove.disabled = !connected;
    const list = get('telegram-list');
    list.replaceChildren();
    if (!rules.length) {
      list.textContent = '등록한 조건이 없습니다.';
      return;
    }
    for (const rule of rules) {
      const row = document.createElement('div');
      row.className = 'line-row';
      const label = document.createElement('span');
      const width = resolutionLabel(rule.resolution,'ko');
      const trigger = rule.mode==='close'?'봉 마감':rule.mode==='touch'?'도달':'봉 진행 중';
      const value = rule.kind==='price' ? String(rule.price) : `MACD ${rule.fast}/${rule.slow}/${rule.signal}`;
      const direction = rule.direction==='both'?'양방향':rule.direction==='up'?'상향':'하향';
      label.textContent = `${rule.symbol} · ${width} · ${value} · ${trigger} · ${direction}${rule.extendedHours ? ' · 프리·애프터 포함' : ''}`;
      const toggle = document.createElement('button');
      toggle.type='button';
      toggle.textContent=rule.enabled?'일시 중지':'재개';
      toggle.onclick=()=>{
        rule.enabled=!rule.enabled;
        snapshots.delete(rule.id);
        updateRules();
      };
      const deleteButton = document.createElement('button');
      deleteButton.type='button';
      deleteButton.textContent='삭제';
      deleteButton.onclick=()=>{
        rules=rules.filter(candidate=>candidate.id!==rule.id);
        snapshots.delete(rule.id);
        updateRules();
      };
      row.append(label,toggle,deleteButton);
      list.append(row);
    }
  }
  let rerun = false;
  function updateRules() {
    localStorage.setItem(STORAGE_KEY,JSON.stringify(rules));
    generation++;
    renderRules();
    void poll();
  }
  async function poll() {
    if (!connected || !rules.some(rule=>rule.enabled)) return;
    if (busy) { rerun=true; return; }
    busy=true;
    const version=generation;
    try {
      const active=rules.filter(rule=>rule.enabled);
      const requests=new Map<string,Promise<Snapshot>>();
      const requestKey = (rule: Rule) => `${rule.symbol}|${rule.resolution}|${rule.extendedHours === true}`;
      for (const rule of active) {
        const key = requestKey(rule);
        if (!requests.has(key)) requests.set(key,feed.alertSnapshot(rule.symbol,rule.resolution,rule.extendedHours === true));
      }
      const results=await Promise.allSettled([...requests.values()]);
      if (version!==generation) return;
      const byKey=new Map([...requests.keys()].map((key,i)=>[key,results[i]!]));
      const lines:string[]=[];
      const failed=new Set<string>();
      for (const rule of active) {
        const result=byKey.get(requestKey(rule));
        if (result?.status!=='fulfilled' || !result.value.bars.length) {
          failed.add(rule.symbol);
          continue;
        }
        const current=result.value;
        const previous=snapshots.get(rule.id);
        if (previous && current.requestedAt <= previous.requestedAt) continue;
        snapshots.set(rule.id,current);
        if (previous && current.requestedAt-previous.requestedAt>5*POLL_MS) continue;
        for (const event of evaluateAlert(rule,previous,current)) {
          const key=`${rule.id}|${rule.kind==='macd'?event.direction:'price'}`;
          if (event.time <= (lastSent.get(key) ?? -Infinity)) continue;
          lastSent.set(key,event.time);
          const time=new Date(event.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
          lines.push(`${rule.symbol} · ${resolutionLabel(rule.resolution,'ko')}${rule.extendedHours ? ' · 프리·애프터 포함' : ''} · ${event.label}\n가격 ${event.price} · 봉 시작 ${time} KST`);
        }
      }
      if (lines.length) {
        const shown=lines.slice(0,24);
        const more=lines.length-shown.length;
        const text=`CandleDock 알림\n\n${shown.join('\n\n')}${more? `\n\n외 ${more}건`:''}`;
        await host!.postMessage({action:'telegramSend',text});
        if(version===generation)tell(`알림 ${lines.length}건 전송 · ${new Date().toLocaleTimeString('ko-KR')}`);
      } else if (failed.size) {
        tell(`시세 확인 실패 · ${[...failed].join(', ')}. 다음 조회에서 다시 확인합니다.`);
      } else {
        tell(`감시 중 · 조건 ${active.length}개 · ${new Date().toLocaleTimeString('ko-KR')}`);
      }
    } catch (error) {
      if(version===generation)tell(`텔레그램 전송 실패 · ${String(error)}`);
    } finally {
      busy=false;
      if(rerun) { rerun=false; void poll(); }
    }
  }

  let connectionBusy = false;
  async function manage(action:()=>Promise<void>) {
    if(connectionBusy)return;
    connectionBusy=true;
    try { await action(); }
    catch(error) { tell(String(error)); }
    finally { connectionBusy=false; renderRules(); }
  }
  connection.onsubmit = event => {
    event.preventDefault();
    const data=new FormData(connection);
    void manage(async()=>{
      try {
        await host.postMessage({action:'telegramSave',token:String(data.get('token')??''),chatID:String(data.get('chatID')??'')});
        connected=true;
        generation++;
        snapshots.clear();
        lastSent.clear();
        connection.reset();
        tell('연결 정보를 macOS 키체인에 저장했습니다. 테스트 메시지로 확인할 수 있습니다.');
        void poll();
      } finally { (connection.elements.namedItem('token') as HTMLInputElement).value=''; }
    });
  };
  test.onclick=()=>{void manage(async()=>{
    await host.postMessage({action:'telegramSend',text:'CandleDock 테스트 알림입니다.'});
    tell('테스트 메시지를 보냈습니다.');
  });};
  remove.onclick=()=>{void manage(async()=>{
    await host.postMessage({action:'telegramRemove'});
    connected=false;
    generation++;
    snapshots.clear();
    tell('텔레그램 연결 정보를 삭제했습니다.');
  });};
  form.onsubmit=event=>{
    event.preventDefault();
    const current=context();
    if (!current) {tell('먼저 시세 차트를 여세요.');return;}
    if (rules.length>=MAX_RULES) {tell(`조건을 최대 ${MAX_RULES}개 저장할 수 있습니다.`);return;}
    const base={...current,id:crypto.randomUUID(),enabled:true,direction:select('direction').value as Rule['direction']};
    if (select('kind').value==='macd') {
      const [fast,slow,signal]=['fast','slow','signal'].map(name=>input(name).valueAsNumber) as [number,number,number];
      if (![fast,slow,signal].every(n=>Number.isInteger(n)&&n>=1&&n<=2000) || fast>=slow) {
        tell('MACD 기간에는 빠른 EMA가 느린 EMA보다 작은 양의 정수를 입력해주세요.');
        return;
      }
      rules.push({...base,kind:'macd',mode:select('mode').value==='live'?'live':'close',fast,slow,signal});
    } else {
      const price=input('price').valueAsNumber;
      if (!Number.isFinite(price) || price<=0) {tell('0보다 큰 가격을 입력해주세요.');return;}
      rules.push({...base,kind:'price',mode:select('mode').value==='touch'?'touch':'close',price});
    }
    updateRules();
    if(!connected)tell('조건을 저장했습니다. 연결 정보를 저장하면 감시를 시작합니다.');
  };
  let inboxVersion = 0;
  async function renderInbox() {
    const version = ++inboxVersion;
    try {
      const data = await host!.postMessage({action:'telegramInbox'});
      if (version !== inboxVersion || !dialog.open) return;
      const pending = Array.isArray(data) ? data.filter(isQueuedAlert) : [];
      const section = get('telegram-mcp-section');
      section.hidden = pending.length === 0;
      const list = get('telegram-mcp-list');
      list.replaceChildren();
      for (const draft of pending) {
        const row=document.createElement('div');
        row.className='line-row';
        const condition=draft.kind==='price' ? `가격 ${draft.price}` : `MACD ${draft.fast}/${draft.slow}/${draft.signal}`;
        const timing=draft.mode==='close'?'봉 마감':draft.mode==='touch'?'가격 도달':'봉 진행 중';
        const direction=draft.direction==='up'?'상향':draft.direction==='down'?'하향':'양방향';
        const label=document.createElement('span');
        label.textContent=`${draft.symbol} · ${resolutionLabel(draft.resolution,'ko')} · ${condition} · ${direction} · ${timing} · ${draft.extendedHours?'장외 포함':'기본 세션'}`;
        label.title=label.textContent;
        row.append(label);
        for (const label of ['등록','거절']) {
          const action=document.createElement('button');
          action.type='button';
          action.textContent=label;
          action.onclick=async()=>{
            if (label==='등록' && !rules.some(rule=>rule.id===draft.id)) {
              if (rules.length>=MAX_RULES) {tell(`조건을 최대 ${MAX_RULES}개 저장할 수 있습니다.`);return;}
              rules.push({...draft,enabled:true});
              updateRules();
            }
            for(const button of row.querySelectorAll('button')) button.disabled=true;
            try { await host!.postMessage({action:'telegramInboxDismiss',id:draft.id}); }
            catch { tell('대기 목록을 갱신하지 못했습니다. 창을 다시 열어주세요.'); }
            void renderInbox();
          };
          row.append(action);
        }
        list.append(row);
      }
    } catch { /* Older app bundles do not have the inbox bridge. */ }
  }
  get('telegram-close').onclick=()=>dialog.close();
  button.onclick=()=>{renderContext();renderForm();dialog.showModal();void renderInbox();};
  select('kind').onchange=renderForm;
  chart.on('symbolChange',renderContext);
  renderRules();
  void manage(async()=>{
    connected=await host.postMessage({action:'telegramStatus'})===true;
    if(connected)void poll();
    else tell('텔레그램 봇 토큰과 Chat ID를 저장해주세요.');
  });
  window.setInterval(()=>{void poll();if(dialog.open)void renderInbox();},POLL_MS);
}
