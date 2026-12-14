/* Local-file adaptation of the original backtest UI; calculation options stay intact. */
(() => {
  const host=window.webkit?.messageHandlers.desktop;
  // Language is set by the page (<html lang="ko|en">, rendered from the request language); default ko.
  const en=document.documentElement.lang==='en';
  const T=(ko,english)=>en?english:ko;
  const toolbar=document.createElement('div');
  toolbar.style.cssText='color:#edf3fc;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:12px 20px;background:#202b3a;border-bottom:1px solid #344155;position:sticky;top:0;z-index:50';
  toolbar.innerHTML='<strong>'+T('백테스트 전용 창','Backtest window')+'</strong><span style="flex:1;color:#a9b5c6;font-size:12px">'+T('기존 전략은 일봉 · 원본 계산 방식 유지','Existing strategies use daily bars · original calculation method kept')+'</span><button class="btn btn-primary btn-sm" id="legacy-review">'+T('차트에서 복기','Review on chart')+'</button><button class="btn btn-secondary btn-sm" id="legacy-chart">'+T('차트 열기','Open chart')+'</button><span id="legacy-status" role="status"></span>';
  document.body.prepend(toolbar);
  const style=document.createElement('style');style.textContent='body{display:flex;flex-direction:column}.app-layout{height:auto;flex:1;min-height:0}#legacy-chart{color:#edf3fc;background:transparent}#legacy-status{color:#d6e6fa}';document.head.append(style);
  document.getElementById('legacy-chart').onclick=()=>host?.postMessage({action:'openChart'});
  document.getElementById('legacy-review').onclick=async()=>{
    const status=document.getElementById('legacy-status');
    try {
      const result=window._currentBacktestData||window._lastResult;
      if(!result?.results?.length)throw Error(T('먼저 백테스트를 실행해주세요.','Run a backtest first.'));
      const combined={...result,results:result.review_results?.length ? result.review_results : result.results};
      if(!combined.results.some(r=>r.chart_data?.length))throw Error(T('이 결과에는 복기할 종목 가격 데이터가 없습니다. 단일 전략에서 실행해주세요.','This result has no ticker price data to review. Run it from a single strategy.'));
      await host.postMessage({action:'reviewBacktest',result:combined});status.textContent=T('차트 창에서 결과를 확인하세요.','Check the result in the chart window.');
    } catch(error){status.textContent=String(error.message||error);}
  };
  window.exportData=async()=>{
    const data=await (await fetch('/api/dashboard/export')).json();
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='dashboard-history.json';a.click();
  };
  // The existing sidebar supports native file navigation; retain portfolio behavior.
  document.addEventListener('click',async event=>{
    const a=event.target.closest?.('a[download]');if(!a||!host)return;
    event.preventDefault();
    try {
      const blob=await (await fetch(a.href)).blob();
      const base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(blob);});
      await host.postMessage({action:'exportFile',name:a.download,data:base64});
    }catch(error){document.getElementById('legacy-status').textContent=String(error);}
  },true);
  // Programmatic .click() on detached download anchors does not bubble to document.
  const click=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){
    if(!this.download||!host)return click.call(this);
    if(!this.isConnected){this.hidden=true;document.body.append(this);}
    click.call(this);
  };
})();
