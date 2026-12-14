// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import {supportsExtendedHours} from './datafeeds/extended-hours';
import {resolutionLabel, type Chart} from '@funnest/charts';
import {MarketDatafeed} from './market-datafeed';
import type {Snapshot} from './datafeeds/yahoo';
import {evaluateAlert, isQueuedAlert, type Rule} from './telegram-rules';
import {createT, getLang, intlLocale} from './i18n';

const t = createT({
  ko: {
    title: '텔레그램 알림',
    close: '닫기',
    help: '앱이 열려 있고 Mac이 깨어 있을 때 약 1분마다 저장한 종목을 확인합니다.',
    botToken: '봇 토큰',
    chatPlaceholder: '-100… 또는 @채널명',
    saveConnection: '연결 정보 저장',
    sendTest: '테스트 메시지 보내기',
    disconnect: '연결 해제',
    addHeading: '현재 차트에 조건 추가',
    ruleType: '조건 종류',
    kindPrice: '가격',
    kindMacd: 'MACD 교차',
    triggerTiming: '판정 시점',
    directionLabel: '방향',
    targetPrice: '지정 가격',
    macdPeriods: 'MACD EMA 기간',
    fast: '빠른',
    slow: '느린',
    signal: '시그널',
    addRule: '알림 조건 추가',
    ruleHelp: '가격 도달은 조회한 봉의 범위를 확인합니다. 진행 중 MACD 신호는 봉 마감 전에 바뀔 수 있습니다.',
    suggestedHeading: 'Claude Code가 제안한 조건',
    savedHeading: '저장한 조건',
    withExtended: '프리·애프터 포함',
    regularSession: '정규장',
    pickChart: '시세 차트에서 종목과 봉 주기를 선택해주세요.',
    optCheckClose: '봉 마감 확인',
    optLive: '봉 진행 중',
    optTouch: '가격 도달',
    optCloseCross: '봉 마감 종가 교차',
    optBothMacd: 'BUY / SELL 모두',
    optBuy: 'BUY / LONG',
    optSell: 'SELL / SHORT',
    optBoth: '양방향',
    optUp: '상향',
    optDown: '하향',
    noRules: '등록한 조건이 없습니다.',
    trigClose: '봉 마감',
    trigTouch: '도달',
    trigLive: '봉 진행 중',
    pause: '일시 중지',
    resume: '재개',
    delete: '삭제',
    alertTitle: 'CandleDock 알림',
    priceAndStart: '가격 {price} · 봉 시작 {time} KST',
    andMore: '외 {count}건',
    sentCount: '알림 {count}건 전송 · {time}',
    quoteFailed: '시세 확인 실패 · {symbols}. 다음 조회에서 다시 확인합니다.',
    watching: '감시 중 · 조건 {count}개 · {time}',
    sendFailed: '텔레그램 전송 실패 · {error}',
    savedKeychain: '연결 정보를 macOS 키체인에 저장했습니다. 테스트 메시지로 확인할 수 있습니다.',
    testText: 'CandleDock 테스트 알림입니다.',
    testSent: '테스트 메시지를 보냈습니다.',
    removed: '텔레그램 연결 정보를 삭제했습니다.',
    openChartFirst: '먼저 시세 차트를 여세요.',
    maxRules: '조건을 최대 {max}개 저장할 수 있습니다.',
    macdInvalid: 'MACD 기간에는 빠른 EMA가 느린 EMA보다 작은 양의 정수를 입력해주세요.',
    priceInvalid: '0보다 큰 가격을 입력해주세요.',
    savedRule: '조건을 저장했습니다. 연결 정보를 저장하면 감시를 시작합니다.',
    priceCond: '가격 {price}',
    timingTouch: '가격 도달',
    extFlag: '장외 포함',
    basicSession: '기본 세션',
    register: '등록',
    reject: '거절',
    inboxFailed: '대기 목록을 갱신하지 못했습니다. 창을 다시 열어주세요.',
    saveCredentials: '텔레그램 봇 토큰과 Chat ID를 저장해주세요.',
  },
  en: {
    title: 'Telegram alerts',
    close: 'Close',
    help: 'While the app is open and your Mac is awake, saved symbols are checked about once a minute.',
    botToken: 'Bot token',
    chatPlaceholder: '-100… or @channelname',
    saveConnection: 'Save connection',
    sendTest: 'Send test message',
    disconnect: 'Disconnect',
    addHeading: 'Add alert for current chart',
    ruleType: 'Alert type',
    kindPrice: 'Price',
    kindMacd: 'MACD cross',
    triggerTiming: 'Trigger timing',
    directionLabel: 'Direction',
    targetPrice: 'Target price',
    macdPeriods: 'MACD EMA periods',
    fast: 'Fast',
    slow: 'Slow',
    signal: 'Signal',
    addRule: 'Add alert',
    ruleHelp: 'Price touch checks the high-low range of the fetched candles. An in-progress MACD signal can change before the candle closes.',
    suggestedHeading: 'Alerts suggested by Claude Code',
    savedHeading: 'Saved alerts',
    withExtended: 'incl. pre-market/after-hours',
    regularSession: 'Regular session',
    pickChart: 'Select a symbol and timeframe on a quote chart.',
    optCheckClose: 'Check at candle close',
    optLive: 'Candle in progress',
    optTouch: 'Price touch',
    optCloseCross: 'Close crosses at candle close',
    optBothMacd: 'Both BUY / SELL',
    optBuy: 'BUY / LONG',
    optSell: 'SELL / SHORT',
    optBoth: 'Both',
    optUp: 'Up',
    optDown: 'Down',
    noRules: 'No alerts saved.',
    trigClose: 'Candle close',
    trigTouch: 'Touch',
    trigLive: 'Candle in progress',
    pause: 'Pause',
    resume: 'Resume',
    delete: 'Delete',
    alertTitle: 'CandleDock alert',
    priceAndStart: 'Price {price} · Candle start {time} KST',
    andMore: '+{count} more',
    sentCount: '{count} alerts sent · {time}',
    quoteFailed: 'Price check failed · {symbols}. Will retry on the next poll.',
    watching: 'Watching · {count} alerts · {time}',
    sendFailed: 'Telegram send failed · {error}',
    savedKeychain: 'Connection saved to the macOS Keychain. You can verify it with a test message.',
    testText: 'This is a CandleDock test alert.',
    testSent: 'Test message sent.',
    removed: 'Telegram connection removed.',
    openChartFirst: 'Open a quote chart first.',
    maxRules: 'You can save up to {max} alerts.',
    macdInvalid: 'Enter positive integers for the MACD periods, with the fast EMA smaller than the slow EMA.',
    priceInvalid: 'Enter a price greater than 0.',
    savedRule: 'Alert saved. Watching starts once you save the connection.',
    priceCond: 'Price {price}',
    timingTouch: 'Price touch',
    extFlag: 'Extended hours',
    basicSession: 'Regular hours',
    register: 'Add',
    reject: 'Reject',
    inboxFailed: 'Could not refresh the pending list. Reopen this window.',
    saveCredentials: 'Save your Telegram bot token and Chat ID.',
  },
});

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
    <header><h2 id="telegram-title">${t('title')}</h2><button type="button" id="telegram-close" aria-label="${t('close')}">×</button></header>
    <p class="line-help">${t('help')}</p>
    <form id="telegram-connection">
      <label>${t('botToken')}<input name="token" type="password" required autocomplete="off" spellcheck="false"></label>
      <label>Chat ID<input name="chatID" required autocomplete="off" spellcheck="false" placeholder="${t('chatPlaceholder')}"></label>
      <div class="telegram-actions">
        <button type="submit">${t('saveConnection')}</button>
        <button type="button" id="telegram-test">${t('sendTest')}</button>
        <button type="button" id="telegram-remove">${t('disconnect')}</button>
      </div>
    </form>
    <p id="telegram-status" role="status"></p>
    <h3>${t('addHeading')}</h3>
    <p id="telegram-context"></p>
    <form id="telegram-rule">
      <label>${t('ruleType')}<select name="kind"><option value="price">${t('kindPrice')}</option><option value="macd">${t('kindMacd')}</option></select></label>
      <label>${t('triggerTiming')}<select name="mode"></select></label>
      <label>${t('directionLabel')}<select name="direction"></select></label>
      <label id="telegram-price-field">${t('targetPrice')}<input name="price" type="number" min="0" step="any"></label>
      <fieldset id="telegram-macd-fields" hidden>
        <legend>${t('macdPeriods')}</legend>
        <label>${t('fast')}<input name="fast" type="number" min="1" max="2000" step="1" value="12"></label>
        <label>${t('slow')}<input name="slow" type="number" min="2" max="2000" step="1" value="26"></label>
        <label>${t('signal')}<input name="signal" type="number" min="1" max="2000" step="1" value="9"></label>
      </fieldset>
      <div class="telegram-actions"><button type="submit">${t('addRule')}</button></div>
    </form>
    <p class="line-help">${t('ruleHelp')}</p>
    <section id="telegram-mcp-section" hidden>
      <h3>${t('suggestedHeading')}</h3>
      <div id="telegram-mcp-list" class="line-list"></div>
    </section>
    <h3>${t('savedHeading')}</h3><div id="telegram-list" class="line-list"></div>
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
      ? `${current.symbol} · ${resolutionLabel(current.resolution,getLang())}${current.extendedHours === undefined ? '' : current.extendedHours ? ` · ${t('withExtended')}` : ` · ${t('regularSession')}`}`
      : t('pickChart');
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
    options(select('mode'),macd ? [['close',t('optCheckClose')],['live',t('optLive')]] : [['touch',t('optTouch')],['close',t('optCloseCross')]]);
    options(select('direction'),macd ? [['both',t('optBothMacd')],['up',t('optBuy')],['down',t('optSell')]]
      : [['both',t('optBoth')],['up',t('optUp')],['down',t('optDown')]]);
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
      list.textContent = t('noRules');
      return;
    }
    for (const rule of rules) {
      const row = document.createElement('div');
      row.className = 'line-row';
      const label = document.createElement('span');
      const width = resolutionLabel(rule.resolution,getLang());
      const trigger = rule.mode==='close'?t('trigClose'):rule.mode==='touch'?t('trigTouch'):t('trigLive');
      const value = rule.kind==='price' ? String(rule.price) : `MACD ${rule.fast}/${rule.slow}/${rule.signal}`;
      const direction = rule.direction==='both'?t('optBoth'):rule.direction==='up'?t('optUp'):t('optDown');
      label.textContent = `${rule.symbol} · ${width} · ${value} · ${trigger} · ${direction}${rule.extendedHours ? ` · ${t('withExtended')}` : ''}`;
      const toggle = document.createElement('button');
      toggle.type='button';
      toggle.textContent=rule.enabled?t('pause'):t('resume');
      toggle.onclick=()=>{
        rule.enabled=!rule.enabled;
        snapshots.delete(rule.id);
        updateRules();
      };
      const deleteButton = document.createElement('button');
      deleteButton.type='button';
      deleteButton.textContent=t('delete');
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
          const time=new Date(event.time).toLocaleString(intlLocale(),{timeZone:'Asia/Seoul'});
          lines.push(`${rule.symbol} · ${resolutionLabel(rule.resolution,getLang())}${rule.extendedHours ? ` · ${t('withExtended')}` : ''} · ${event.label}\n${t('priceAndStart',{price:event.price,time})}`);
        }
      }
      if (lines.length) {
        const shown=lines.slice(0,24);
        const more=lines.length-shown.length;
        const text=`${t('alertTitle')}\n\n${shown.join('\n\n')}${more? `\n\n${t('andMore',{count:more})}`:''}`;
        await host!.postMessage({action:'telegramSend',text});
        if(version===generation)tell(t('sentCount',{count:lines.length,time:new Date().toLocaleTimeString(intlLocale())}));
      } else if (failed.size) {
        tell(t('quoteFailed',{symbols:[...failed].join(', ')}));
      } else {
        tell(t('watching',{count:active.length,time:new Date().toLocaleTimeString(intlLocale())}));
      }
    } catch (error) {
      if(version===generation)tell(t('sendFailed',{error:String(error)}));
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
        tell(t('savedKeychain'));
        void poll();
      } finally { (connection.elements.namedItem('token') as HTMLInputElement).value=''; }
    });
  };
  test.onclick=()=>{void manage(async()=>{
    await host.postMessage({action:'telegramSend',text:t('testText')});
    tell(t('testSent'));
  });};
  remove.onclick=()=>{void manage(async()=>{
    await host.postMessage({action:'telegramRemove'});
    connected=false;
    generation++;
    snapshots.clear();
    tell(t('removed'));
  });};
  form.onsubmit=event=>{
    event.preventDefault();
    const current=context();
    if (!current) {tell(t('openChartFirst'));return;}
    if (rules.length>=MAX_RULES) {tell(t('maxRules',{max:MAX_RULES}));return;}
    const base={...current,id:crypto.randomUUID(),enabled:true,direction:select('direction').value as Rule['direction']};
    if (select('kind').value==='macd') {
      const [fast,slow,signal]=['fast','slow','signal'].map(name=>input(name).valueAsNumber) as [number,number,number];
      if (![fast,slow,signal].every(n=>Number.isInteger(n)&&n>=1&&n<=2000) || fast>=slow) {
        tell(t('macdInvalid'));
        return;
      }
      rules.push({...base,kind:'macd',mode:select('mode').value==='live'?'live':'close',fast,slow,signal});
    } else {
      const price=input('price').valueAsNumber;
      if (!Number.isFinite(price) || price<=0) {tell(t('priceInvalid'));return;}
      rules.push({...base,kind:'price',mode:select('mode').value==='touch'?'touch':'close',price});
    }
    updateRules();
    if(!connected)tell(t('savedRule'));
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
        const condition=draft.kind==='price' ? t('priceCond',{price:draft.price}) : `MACD ${draft.fast}/${draft.slow}/${draft.signal}`;
        const timing=draft.mode==='close'?t('trigClose'):draft.mode==='touch'?t('timingTouch'):t('trigLive');
        const direction=draft.direction==='up'?t('optUp'):draft.direction==='down'?t('optDown'):t('optBoth');
        const label=document.createElement('span');
        label.textContent=`${draft.symbol} · ${resolutionLabel(draft.resolution,getLang())} · ${condition} · ${direction} · ${timing} · ${draft.extendedHours?t('extFlag'):t('basicSession')}`;
        label.title=label.textContent;
        row.append(label);
        for (const choice of ['register','reject'] as const) {
          const action=document.createElement('button');
          action.type='button';
          action.textContent=t(choice);
          action.onclick=async()=>{
            if (choice==='register' && !rules.some(rule=>rule.id===draft.id)) {
              if (rules.length>=MAX_RULES) {tell(t('maxRules',{max:MAX_RULES}));return;}
              rules.push({...draft,enabled:true});
              updateRules();
            }
            for(const button of row.querySelectorAll('button')) button.disabled=true;
            try { await host!.postMessage({action:'telegramInboxDismiss',id:draft.id}); }
            catch { tell(t('inboxFailed')); }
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
    else tell(t('saveCredentials'));
  });
  window.setInterval(()=>{void poll();if(dialog.open)void renderInbox();},POLL_MS);
}
