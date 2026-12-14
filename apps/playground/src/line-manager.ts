import type { Chart, Drawing, DrawingStyle } from '@funnest/charts';
import { createT, intlLocale } from './i18n';

const t = createT({
  ko: {
    title: '가격선 · 라인 관리', closeAria: '라인 설정 닫기',
    help: '가격을 입력해 수평선을 추가하거나 차트에서 두 점을 골라 추세선을 그리세요. 선을 선택하면 드래그로 위치를 조정할 수 있습니다.',
    kind: '선 종류', horizontalOpt: '가격 수평선', trendline: '추세선', name: '이름', namePh: '예: 지지선, 목표가', price: '가격', endPrice: '끝 가격',
    color: '색상', dash: '선 모양', solid: '실선', dashed: '파선', dotted: '점선', width: '선 굵기', newLine: '새 선', add: '추가',
    listHeading: '현재 종목의 선', saveChanges: '변경 저장', pickTwo: '차트에서 두 점 선택', addPrice: '가격선 추가',
    empty: '저장된 선이 없습니다.', horizontal: '수평선', edit: '수정', show: '표시', hide: '숨기기', remove: '삭제',
    errNoQuotes: '종목 시세를 불러온 뒤 추가해주세요.', errPrice: '0보다 큰 유효한 가격을 입력해주세요.', saved: '저장했습니다. 종목별로 자동 보관됩니다.',
  },
  en: {
    title: 'Price lines · Line manager', closeAria: 'Close line settings',
    help: 'Enter a price to add a horizontal line, or pick two points on the chart to draw a trend line. Select a line to drag it into place.',
    kind: 'Line type', horizontalOpt: 'Price horizontal line', trendline: 'Trend line', name: 'Name', namePh: 'e.g. Support, Target', price: 'Price', endPrice: 'End price',
    color: 'Color', dash: 'Line style', solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted', width: 'Line width', newLine: 'New line', add: 'Add',
    listHeading: 'Lines for this symbol', saveChanges: 'Save changes', pickTwo: 'Pick two points on chart', addPrice: 'Add price line',
    empty: 'No saved lines.', horizontal: 'Horizontal line', edit: 'Edit', show: 'Show', hide: 'Hide', remove: 'Delete',
    errNoQuotes: 'Add a line after the symbol quotes have loaded.', errPrice: 'Enter a valid price greater than 0.', saved: 'Saved. Lines are stored automatically per symbol.',
  },
});

/** Exact price entry plus a per-symbol list; freehand trend lines use the engine's handles. */
export function mountLineManager(chart: Chart) {
  const dialog=document.createElement('dialog');
  dialog.className='price-dialog';dialog.setAttribute('aria-labelledby','price-dialog-title');
  dialog.innerHTML=`
    <header><h2 id="price-dialog-title">${t('title')}</h2><button type="button" id="line-close" aria-label="${t('closeAria')}">×</button></header>
    <p class="line-help">${t('help')}</p>
    <form id="line-form">
      <label>${t('kind')}<select id="line-kind"><option value="horizontal">${t('horizontalOpt')}</option><option value="trendline">${t('trendline')}</option></select></label>
      <label>${t('name')}<input id="line-name" type="text" maxlength="60" placeholder="${t('namePh')}" /></label>
      <label id="line-price-label">${t('price')}<input id="line-price" type="number" step="any" min="0" /></label>
      <label id="line-end-label" hidden>${t('endPrice')}<input id="line-end" type="number" step="any" min="0" /></label>
      <label>${t('color')}<input id="line-color" type="color" value="#f59e0b" /></label>
      <label>${t('dash')}<select id="line-dash"><option value="solid">${t('solid')}</option><option value="dashed">${t('dashed')}</option><option value="dotted">${t('dotted')}</option></select></label>
      <label>${t('width')}<select id="line-width"><option value="1">1 px</option><option value="2" selected>2 px</option><option value="3">3 px</option><option value="4">4 px</option><option value="5">5 px</option><option value="6">6 px</option><option value="7">7 px</option><option value="8">8 px</option></select></label>
      <div class="line-preview" aria-hidden="true"><span></span></div>
      <p id="line-error" role="status"></p>
      <div class="line-actions"><button type="button" id="line-new">${t('newLine')}</button><button type="submit" id="line-save">${t('add')}</button></div>
    </form>
    <h3>${t('listHeading')}</h3><div id="line-list" class="line-list"></div>`;
  document.body.append(dialog);
  const el=<T extends HTMLElement>(id:string)=>dialog.querySelector<T>(`#${id}`)!;
  const input=(id:string)=>el<HTMLInputElement>(id);
  const kind=el<HTMLSelectElement>('line-kind'),dash=el<HTMLSelectElement>('line-dash'),width=el<HTMLSelectElement>('line-width');
  let editing:string|null=null;
  let pending:{name:string;symbol:string;ids:Set<string>}|null=null;
  const style=():DrawingStyle=>({width:Number(width.value),dash:dash.value as NonNullable<DrawingStyle['dash']>,text:input('line-name').value.trim()});
  function preview(){const p=dialog.querySelector<HTMLElement>('.line-preview span')!;p.style.borderTop=`${width.value}px ${dash.value} ${input('line-color').value}`;}
  function fields(){
    const trend=kind.value==='trendline';
    el('line-price-label').hidden=trend&&!editing;el('line-end-label').hidden=!trend||!editing;
    input('line-price').required=!trend||!!editing;input('line-end').required=trend&&!!editing;
    el('line-save').textContent=editing?t('saveChanges'):trend?t('pickTwo'):t('addPrice');preview();
  }
  function reset(){editing=null;kind.disabled=false;input('line-name').value='';input('line-price').value=String(chart.bars.at(-1)?.close??'');el('line-error').textContent='';fields();}
  function edit(d:Drawing){
    editing=d.id;kind.value=d.type;kind.disabled=true;input('line-name').value=d.style?.text??'';
    input('line-price').value=String(d.points[0]!.price);input('line-end').value=String(d.points.at(-1)!.price);
    input('line-color').value=/^#[\da-f]{6}$/i.test(d.color??'')?d.color!:'#3182f6';
    dash.value=d.style?.dash??'solid';width.value=String(d.style?.width??2);fields();input('line-name').focus();
  }
  function renderList(){
    const list=el('line-list');list.replaceChildren();
    const drawings=chart.getDrawings().filter(d=>d.type==='horizontal'||d.type==='trendline');
    if(!drawings.length){const p=document.createElement('p');p.textContent=t('empty');list.append(p);return;}
    for(const d of drawings){
      const row=document.createElement('div');row.className='line-row';
      const title=document.createElement('span');const name=d.style?.text||(d.type==='horizontal'?t('horizontal'):t('trendline'));
      title.textContent=`${name} · ${d.points.map(p=>p.price.toLocaleString(intlLocale(),{maximumFractionDigits:6})).join(' → ')}`;title.title=title.textContent;
      const swatch=document.createElement('i');swatch.style.borderTop=`${d.style?.width??2}px ${d.style?.dash??'solid'} ${d.color??'#3182f6'}`;
      row.append(swatch,title);
      for(const [label,action] of [[t('edit'),()=>edit(d)],[d.style?.hidden?t('show'):t('hide'),()=>chart.updateDrawing(d.id,{style:{...d.style,hidden:!d.style?.hidden}})],[t('remove'),()=>{chart.removeDrawing(d.id);if(editing===d.id)reset();}]] as const){
        const button=document.createElement('button');button.type='button';button.textContent=label;button.setAttribute('aria-label',`${name} ${label}`);button.onclick=action;row.append(button);
      }
      list.append(row);
    }
  }
  el<HTMLFormElement>('line-form').onsubmit=event=>{
    event.preventDefault();el('line-error').textContent='';
    const s=style(),color=input('line-color').value;
    if(!chart.symbolInfo||!chart.bars.length){el('line-error').textContent=t('errNoQuotes');return;}
    if(!editing&&kind.value==='trendline'){
      chart.setDrawingDefaults({...chart.getDrawingDefaults(),trendline:{color,style:{width:s.width!,dash:s.dash!}}});
      pending={name:s.text??'',symbol:chart.symbolInfo.symbol,ids:new Set(chart.getDrawings().map(d=>d.id))};
      chart.setDrawingTool('trendline');dialog.close();return;
    }
    const price=Number(input('line-price').value),end=Number(input('line-end').value);
    if(!Number.isFinite(price)||price<=0||(kind.value==='trendline'&&(!Number.isFinite(end)||end<=0))){el('line-error').textContent=t('errPrice');return;}
    if(editing){
      const drawing=chart.getDrawings().find(d=>d.id===editing);if(!drawing){reset();return;}
      chart.updateDrawing(editing,{color,style:{...drawing.style,...s},points:drawing.points.map((p,i)=>({...p,price:i===0?price:end}))});
    }else{
      chart.addDrawing({type:'horizontal',points:[{time:chart.bars.at(-1)!.time,price}],color,style:s});
    }
    reset();renderList();el('line-error').textContent=t('saved');
  };
  el('line-new').onclick=reset;
  el('line-close').onclick=()=>dialog.close();
  kind.onchange=fields;dash.onchange=preview;width.onchange=preview;input('line-color').oninput=preview;
  dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();const e=event as MouseEvent;if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  chart.on('drawingsChange',drawings=>{
    if(pending&&pending.symbol===chart.symbolInfo?.symbol){const d=drawings.find(d=>d.type==='trendline'&&!pending!.ids.has(d.id));if(d){const name=pending.name;pending=null;if(name)chart.updateDrawing(d.id,{style:{...d.style,text:name}});}}
    if(dialog.open)renderList();
  });
  chart.on('symbolChange',()=>{pending=null;if(dialog.open){reset();renderList();}});
  document.getElementById('price-lines')!.onclick=()=>{reset();renderList();dialog.showModal();};
}
