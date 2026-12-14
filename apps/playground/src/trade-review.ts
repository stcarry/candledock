import {matchTradeLots,parseTradeFile,resolutionToMs,type Chart,type VisualFill,type ImportedDataset} from '@funnest/charts';
export function mountTradeReview(chart:Chart){
 const panel=document.createElement('section');panel.className='trade-review';panel.id='trade-review-panel';panel.hidden=true;
 panel.innerHTML=`<header><strong>거래 복기 · Buy / Sell</strong><button type="button" id="review-file">CSV · JSON 불러오기</button><button type="button" id="review-internal">현재 가상매매 보기</button><button type="button" id="review-close" aria-label="거래 복기 닫기">닫기</button></header>
 <div class="review-settings"><label>불러온 결과<select id="review-dataset"></select></label><label>차트 종목<input id="review-symbol" placeholder="예: TQQQ, 005930.KS, HYPERLIQUID:BTC" /></label><label>시간대 (날짜만 있으면 거래일 기준)<select id="review-zone"><option value="exchange">현재 거래소</option><option value="UTC">UTC</option><option value="Asia/Seoul">한국 시간</option><option value="America/New_York">뉴욕 시간</option></select></label><button type="button" id="review-apply">차트에 적용</button></div>
 <div class="review-controls"><label><input id="review-markers" type="checkbox" checked /> Buy / Sell</label><label><input id="review-entry" type="checkbox" checked /> 진입 가격선</label><label><input id="review-exit" type="checkbox" checked /> 청산 가격선·연결선</label><label><input id="review-selected" type="checkbox" checked /> 선택 거래만 가격선</label><button type="button" id="review-fit">거래 구간 보기</button></div>
 <p id="review-message" role="status"></p><div class="review-table"><table><thead><tr><th>날짜</th><th>매매</th><th>체결가 / 참고가</th><th>수량</th><th>구분</th></tr></thead><tbody id="review-rows"></tbody></table></div><input id="review-input" type="file" accept=".csv,.json,text/csv,application/json" hidden />`;
 document.getElementById('chart')!.after(panel);
 const el=<T extends HTMLElement>(id:string)=>panel.querySelector<T>(`#${id}`)!;
 const checked=(id:string)=>el<HTMLInputElement>(`review-${id}`).checked;
 let pending:ImportedDataset[]=[],rawText='',fileName='',external:ImportedDataset|null=null,externalSymbol='',mode:'internal'|'import'='internal';
 let internal:{symbol:string;fills:VisualFill[];name:string}={symbol:'',fills:[],name:'가상매매'},selectedId='',active:VisualFill[]=[],allRows:VisualFill[]=[],applyGeneration=0;
 const say=(text:string)=>el('review-message').textContent=text;
 let lots=matchTradeLots([]);
 function align(fills:readonly VisualFill[]){
   const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:chart.symbolInfo?.timezone??'UTC',year:'numeric',month:'2-digit',day:'2-digit'}),days=new Map<string,number>();
   for(const bar of chart.bars){const date=formatter.format(new Date(bar.time));if(!days.has(date))days.set(date,bar.time);}
   const first=chart.bars[0]?.time??Infinity,last=(chart.bars.at(-1)?.time??-Infinity)+resolutionToMs(chart.currentResolution??'1D');
   const all=fills.map(fill=>({...fill,time:fill.day?(days.get(fill.day)??fill.time):fill.time}));
   const shown=all.filter(fill=>fill.day?days.has(fill.day):mode==='internal'||fill.time>=first&&fill.time<=last);
   return {all,shown};
 }
 function focus(time:number){
   const bars=chart.bars;if(!bars.length)return;let best=0;for(let i=1;i<bars.length;i++)if(Math.abs(bars[i]!.time-time)<Math.abs(bars[best]!.time-time))best=i;
   const scale=chart.timeScale;scale.rightOffset=best-.5+scale.width/(2*scale.barSpacing)-(bars.length-1);scale.clamp();overlay.redraw();
 }
 function fit(){
   if(!active.length||!chart.bars.length)return;let lo=Infinity,hi=-Infinity;for(const f of active){lo=Math.min(lo,f.time);hi=Math.max(hi,f.time);}
   let first=chart.bars.findIndex(b=>b.time>=lo);if(first<0)first=chart.bars.length-1;let last=chart.bars.findIndex(b=>b.time>=hi);if(last<0)last=chart.bars.length-1;
   const scale=chart.timeScale;scale.barSpacing=Math.max(.5,Math.min(16,(scale.width-60)/Math.max(12,last-first+12)));scale.rightOffset=last+5-(chart.bars.length-1);scale.clamp();overlay.redraw();
 }
 function rows(){
   const body=el('review-rows');body.replaceChildren();
   for(const fill of allRows.slice(-200).reverse()){
     const row=document.createElement('tr');row.tabIndex=0;row.setAttribute('role','button');row.setAttribute('aria-label',`${fill.side==='buy'?'Buy':'Sell'} ${fill.price} ${fill.quantity}`);row.dataset.selected=String(fill.id===selectedId);
     const cells=[fill.day??new Date(fill.time).toLocaleString('ko-KR'),fill.side==='buy'?'Buy':'Sell',fill.price.toLocaleString('ko-KR',{maximumFractionDigits:8}),fill.quantity.toLocaleString('ko-KR',{maximumFractionDigits:8}),fill.estimated?'종가 참고':'체결가'];
     for(const value of cells){const cell=document.createElement('td');cell.textContent=value;row.append(cell);}
     const select=()=>{selectedId=fill.id;focus(fill.time);rows();if(!active.some(f=>f.id===fill.id))say('이 거래일의 캔들은 조회 범위 밖입니다. 전체 원본 거래를 FIFO 매칭에 포함해 진입 가격선을 표시합니다.');overlay.redraw();};row.onclick=select;row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select();}};body.append(row);
   }
 }
 function refresh(){
   const symbol=chart.symbolInfo?.symbol??'';
   const raw=mode==='import'?(externalSymbol===symbol?external?.fills??[]:[]):internal.symbol===symbol?internal.fills:[];
   const aligned=align(raw);allRows=aligned.all;active=aligned.shown;const byId=new Map(allRows.map(f=>[f.id,f]));const matched=matchTradeLots(raw,{longOnly:mode==='import'&&external?.basis==='daily-reference'});lots={closed:matched.closed.map(l=>({...l,entry:byId.get(l.entry.id)!,exit:byId.get(l.exit.id)!})),open:matched.open.map(l=>({...l,entry:byId.get(l.entry.id)!}))};if(!allRows.some(f=>f.id===selectedId))selectedId=allRows.at(-1)?.id??'';
   chart.setExecutions(checked('markers')?active.map(f=>({time:f.time,price:f.price,side:f.side,quantity:f.quantity})):[]);
   if(!panel.hidden)rows();overlay.redraw();
 }
 const overlay=chart.addOverlay({priceRange:range=>{
   const first=chart.bars[range.from]?.time,last=chart.bars[range.to]?.time;if(first===undefined||last===undefined)return null;let min=Infinity,max=-Infinity;
   const take=(price:number)=>{min=Math.min(min,price);max=Math.max(max,price);};
   for(const leg of lots.closed){const selected=selectedId===leg.entry.id||selectedId===leg.exit.id;if(checked('selected')&&!selected||leg.exit.time<first||leg.entry.time>last)continue;if(checked('entry'))take(leg.entry.price);if(checked('exit'))take(leg.exit.price);}
   for(const lot of lots.open)if(lot.entry.time<=last&&checked('entry')&&(!checked('selected')||lot.entry.id===selectedId))take(lot.entry.price);
   for(const fill of active)if(fill.id===selectedId&&checked('markers')&&fill.time>=first&&fill.time<=last)take(fill.price);
   return Number.isFinite(min)?{min,max}:null;
 },render:({painter:p,coords:c})=>{
   if(!allRows.length)return;const ctx=p.ctx;ctx.save();ctx.font='600 10px -apple-system,sans-serif';
   const {closed,open}=lots,visible=active.filter(f=>{const x=c.timeToX(f.time);return x>=0&&x<=c.plotWidth;});
   const priceLine=(from:number,to:number,price:number,color:string,text:string,estimated:boolean,selected:boolean)=>{
     const x1=c.timeToX(from),x2=c.timeToX(to),y=c.priceToY(price);if(Math.max(x1,x2)<0||Math.min(x1,x2)>c.plotWidth||y<0||y>c.height)return;
     p.line(Math.max(0,x1),y,Math.min(c.plotWidth,Math.max(x1+12,x2)),y,color,selected?2:1,estimated?[2,4]:[6,4]);
     if(selected){const x=Math.max(8,Math.min(c.plotWidth-p.measure(text)-12,x1+5));p.roundRect(x-4,y-18,p.measure(text)+8,17,3,color);p.text(text,x,y-10,'#fff');}
   };
   for(const leg of closed){const selected=selectedId===leg.entry.id||selectedId===leg.exit.id;if(checked('selected')&&!selected)continue;
     const color=leg.grossPnl>=0?'#168c65':'#e5485a',estimated=leg.entry.estimated||leg.exit.estimated;
     if(checked('entry'))priceLine(leg.entry.time,leg.exit.time,leg.entry.price,'#3182f6',`${leg.side==='long'?'Buy':'Short'} ${c.formatPrice(leg.entry.price)}${estimated?' (참고)':''}`,estimated,selected);
     if(checked('exit')){priceLine(leg.entry.time,leg.exit.time,leg.exit.price,'#e5485a',`${leg.side==='long'?'Sell':'Cover'} ${c.formatPrice(leg.exit.price)}${estimated?' (참고)':''}`,estimated,selected);p.line(c.timeToX(leg.entry.time),c.priceToY(leg.entry.price),c.timeToX(leg.exit.time),c.priceToY(leg.exit.price),color,selected?2:1,[3,3]);
       if(selected){const pct=(leg.exit.price/leg.entry.price-1)*100*(leg.side==='long'?1:-1);p.text(`${estimated?'참고 ':''}${pct>=0?'+':''}${pct.toFixed(2)}% · FIFO ${leg.quantity.toLocaleString('ko-KR',{maximumFractionDigits:4})} · 비용 전`,Math.max(8,Math.min(c.plotWidth-280,c.timeToX(leg.exit.time)+8)),Math.max(14,Math.min(c.height-14,c.priceToY(leg.exit.price)+18)),color);}}
   }
   for(const lot of open){const selected=selectedId===lot.entry.id;if(checked('selected')&&!selected)continue;if(checked('entry'))priceLine(lot.entry.time,Math.max(lot.entry.time,chart.bars.at(-1)?.time??lot.entry.time),lot.entry.price,'#3182f6',`${lot.side==='long'?'Buy':'Short'} ${c.formatPrice(lot.entry.price)} · 보유${lot.entry.estimated?' (참고)':''}`,lot.entry.estimated,selected);}
   if(checked('markers'))for(const fill of visible){if(visible.length>35&&fill.id!==selectedId)continue;const x=c.timeToX(fill.time),y=c.priceToY(fill.price),buy=fill.side==='buy',color=buy?'#3182f6':'#e5485a';if(y<0||y>c.height)continue;p.text(`${buy?'Buy':'Sell'} ${c.formatPrice(fill.price)}${fill.estimated?' *':''}`,Math.max(8,Math.min(c.plotWidth-90,x+6)),Math.max(12,Math.min(c.height-12,y+(buy?15:-15))),color);}
   ctx.restore();
 }});
 function parse(text:string,name:string){
   const zone=el<HTMLSelectElement>('review-zone').value,timeZone=zone==='exchange'?chart.symbolInfo?.timezone??'UTC':zone;
   const data=parseTradeFile(text,name,{timeZone});applyGeneration++;rawText=text;fileName=name;pending=data;
   const select=el<HTMLSelectElement>('review-dataset');select.replaceChildren();data.forEach((d,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=`${d.symbol??d.name} · ${d.fills.length}건 · ${d.basis==='execution'?'체결':'종가 참고'}`;select.append(option);});
   el<HTMLInputElement>('review-symbol').value=data[0]?.symbol??chart.symbolInfo?.symbol??'';say(`${name}: 결과 ${data.length}개. 종목·시간대를 확인하고 “차트에 적용”을 누르세요.`);panel.hidden=false;const practice=document.getElementById('practice-panel');if(practice)practice.hidden=true;return data;
 }
 async function apply(){
   const generation=++applyGeneration;
   try{
     if(!pending.length)throw Error('거래 CSV 또는 JSON을 먼저 불러와주세요.');
     const index=Number(el<HTMLSelectElement>('review-dataset').value),symbol=el<HTMLInputElement>('review-symbol').value.trim(),text=rawText,name=fileName,zone=el<HTMLSelectElement>('review-zone').value;
     if(!symbol)throw Error('차트 종목을 입력해주세요.');const dataset=pending[index]!;
     const resolution=dataset.fills.some(f=>f.day)?'1D':chart.currentResolution??'1D';
     if(chart.symbolInfo?.symbol.toUpperCase()!==symbol.toUpperCase()||chart.currentResolution!==resolution)await chart.setSymbol(symbol,resolution);
     if(generation!==applyGeneration)return;
     if(chart.symbolInfo?.symbol.toUpperCase()!==symbol.toUpperCase()||chart.currentResolution!==resolution)throw Error('종목 선택이 변경되어 적용을 취소했습니다. 현재 종목을 확인하고 다시 적용해주세요.');
     const parsed=parseTradeFile(text,name,{timeZone:zone==='exchange'?chart.symbolInfo.timezone:zone})[index];if(!parsed)throw Error('선택한 결과를 찾지 못했습니다.');
     external=parsed;externalSymbol=chart.symbolInfo.symbol;mode='import';refresh();fit();
     const missing=external.fills.length-active.length;say(`${external.name} · ${active.length}건 표시 · ${external.basis==='execution'?'기록된 체결가':'종가 참고 (체결가 미제공)'} · 전체 원본 FIFO 매칭, 선 구간 손익은 수수료 전.${missing?` 캔들 범위 밖 ${missing}건도 FIFO 매칭에 포함합니다.`:''} 기록 가격을 포함해 Y축을 맞춥니다. ${external.basis==='daily-reference'?'일별 참고 CSV의 가격선은 확인된 매수량에 대응하는 매도만 연결합니다.':''} ${external.notes.join(' ')}`);
   }catch(error){if(generation===applyGeneration)say(String(error));}
 }
 el('review-apply').onclick=()=>{void apply();};
 el<HTMLInputElement>('review-symbol').oninput=()=>{applyGeneration++;};el<HTMLSelectElement>('review-zone').onchange=()=>{applyGeneration++;};
 el<HTMLSelectElement>('review-dataset').onchange=()=>{applyGeneration++;const data=pending[Number(el<HTMLSelectElement>('review-dataset').value)];el<HTMLInputElement>('review-symbol').value=data?.symbol??chart.symbolInfo?.symbol??'';};
 el('review-internal').onclick=()=>{applyGeneration++;mode='internal';refresh();say(`${internal.name} · ${active.length}건. 행을 선택하면 진입가·청산가·보유 구간을 강조합니다.`);};
 el('review-close').onclick=()=>{panel.hidden=true;};el('review-fit').onclick=fit;
 for(const id of ['markers','entry','exit','selected'])el(`review-${id}`).onchange=refresh;
 el<HTMLInputElement>('review-input').onchange=async()=>{try{const file=el<HTMLInputElement>('review-input').files?.[0];if(!file)return;if(file.size>10_000_000)throw Error('최대10MB의 CSV/JSON 파일을 불러올 수 있습니다.');parse(await file.text(),file.name);}catch(error){say(String(error));}};
 el('review-file').onclick=async()=>{
   if((window as Window & {__funnestDesktop?:boolean}).__funnestDesktop){try{const file=await (window as any).webkit.messageHandlers.desktop.postMessage({action:'readFile'});if(file)parse(file.text,file.name);}catch(error){say(String(error));}}
   else el<HTMLInputElement>('review-input').click();
 };
 document.getElementById('trade-review-toggle')!.onclick=()=>{panel.hidden=!panel.hidden;if(!panel.hidden){const practice=document.getElementById('practice-panel');if(practice)practice.hidden=true;refresh();if(mode==='internal')say(`${internal.name} · ${active.length}건. 거래 행을 클릭해 복기하세요.`);}};
 chart.on('symbolChange',refresh);chart.on('dataChange',()=>{if(mode==='import')refresh();});
 return {
   readState(){return JSON.parse(JSON.stringify({closed:lots.closed,open:lots.open,sourceCount:allRows.length,shownCount:active.length,mode,symbol:externalSymbol}));},
   setInternalTrades(fills:readonly {id:string;time:number;side:'buy'|'sell';price:number;quantity:number;fee:number}[],name:string){internal={symbol:chart.symbolInfo?.symbol??'',fills:fills.map(f=>({...f,estimated:false})),name};if(mode==='internal')refresh();},
   showInternal(){applyGeneration++;mode='internal';refresh();},
   importText:parse,
   apply,
 };
}
export type TradeReview = ReturnType<typeof mountTradeReview>;
