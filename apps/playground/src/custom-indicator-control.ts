import type {Chart,IndicatorConfig} from '@funnest/charts';
import {compileIndicatorFormula,formulaIndicators} from './indicator-formula';

export function mountCustomIndicators(chart:Chart,menu:HTMLDetailsElement) {
  const toolbar=document.createElement('div');
  toolbar.className='custom-indicator-list';
  const list=document.createElement('div');
  const add=document.createElement('button');
  add.type='button';
  add.className='indicator-toggle custom-indicator-add';
  add.textContent='수식 지표 추가';
  toolbar.append(list,add);
  menu.querySelector('.indicator-visibility-list')!.append(toolbar);

  const dialog=document.createElement('dialog');
  dialog.className='price-dialog custom-indicator-dialog';
  dialog.setAttribute('aria-labelledby','custom-indicator-heading');
  dialog.innerHTML=`<form>
    <h2 id="custom-indicator-heading">수식 지표</h2>
    <label>지표 이름<input name="name" type="text" maxlength="40" required /></label>
    <label>표시 위치<select name="pane"><option value="price">가격 차트</option><option value="separate">아래 패널</option></select></label>
    <label>지표 코드<textarea name="formula" maxlength="512" rows="4" spellcheck="false" required></textarea></label>
    <p class="practice-note">open, high, low, close, volume · sma, ema, rsi, lag · + − × ÷</p>
    <p class="practice-note">예시 <code>ema(close, 12) - ema(close, 26)</code></p>
    <p class="custom-indicator-error" role="status"></p>
    <footer>
      <button type="button" data-remove>삭제</button>
      <button type="button" data-close>취소</button>
      <button type="submit">저장</button>
    </footer>
  </form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form')!;
  const name=form.elements.namedItem('name') as HTMLInputElement;
  const pane=form.elements.namedItem('pane') as HTMLSelectElement;
  const formula=form.elements.namedItem('formula') as HTMLTextAreaElement;
  const error=dialog.querySelector<HTMLElement>('.custom-indicator-error')!;
  const remove=dialog.querySelector<HTMLButtonElement>('[data-remove]')!;
  let editing:IndicatorConfig|undefined;

  function open(config?:IndicatorConfig) {
    editing=config;
    name.value=config?String(config.params.name):'';
    formula.value=config?String(config.params.formula):'sma(20)';
    pane.value=config?.type===formulaIndicators[1]!.type?'separate':'price';
    remove.hidden=!config;
    error.textContent='';
    dialog.showModal();
    name.focus();
  }
  add.onclick=()=>open();
  dialog.querySelector<HTMLButtonElement>('[data-close]')!.onclick=()=>dialog.close();
  remove.onclick=()=>{
    if(editing)chart.removeIndicator(editing.id);
    dialog.close();
  };
  dialog.onclose=()=>{menu.open=true;add.focus();};
  form.onsubmit=event=>{
    event.preventDefault();
    const script=formula.value.trim(),title=name.value.trim();
    try{
      if(!title)throw Error('지표 이름을 입력해주세요.');
      compileIndicatorFormula(script);
      const type=formulaIndicators[pane.value==='price'?0:1]!.type;
      const params={name:title,formula:script};
      if(editing?.type===type)chart.updateIndicator(editing.id,{params});
      else if(editing){
        chart.setIndicators(chart.getIndicators().map(config=>config.id===editing?.id?{...config,type,params}:config));
      }else chart.addIndicator(type,params);
      dialog.close();
    }catch(problem){
      error.textContent=problem instanceof Error?problem.message:String(problem);
    }
  };

  function render() {
    list.replaceChildren(...chart.getIndicators().filter(config=>formulaIndicators.some(entry=>entry.type===config.type)).map(config=>{
      const row=document.createElement('div'),toggle=document.createElement('button'),edit=document.createElement('button');
      row.className='indicator-visibility-row';
      toggle.type='button';
      toggle.className='indicator-toggle';
      toggle.textContent=String(config.params.name);
      toggle.setAttribute('aria-pressed',String(config.visible!==false));
      toggle.onclick=()=>chart.updateIndicator(config.id,{visible:config.visible===false});
      edit.type='button';
      edit.className='custom-indicator-edit';
      edit.textContent='편집';
      edit.setAttribute('aria-label',`${toggle.textContent} 편집`);
      edit.onclick=()=>open(config);
      row.append(toggle,edit);
      return row;
    }));
  }
  chart.on('indicatorsChange',render);
  render();
}
