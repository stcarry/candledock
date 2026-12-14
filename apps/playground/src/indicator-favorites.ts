import {type Chart} from '@funnest/charts';
import {createT,getLang} from './i18n';

const t = createT({
  ko: {macdStrategy:'MACD 전략',fiveMa:'5종 이동평균선',volume:'거래량',favorite:'{label} 즐겨찾기'},
  en: {macdStrategy:'MACD strategy',fiveMa:'Moving averages (5)',volume:'Volume',favorite:'{label} favorite'},
});

const STORAGE_KEY = 'fnc-indicator-favorites-v1';
const menuOnly = new Set(['bb','macd-strategy']);
const knownButtons: Record<string,string> = {
  'macd-strategy':'macd-toggle',
  'custom-five-ma':'ma-toggle',
  bb:'bb-toggle',
  rsi:'rsi-toggle',
  volume:'volume-toggle',
};

export function mountIndicatorFavorites(chart:Chart) {
  const list = document.querySelector<HTMLElement>('.indicator-visibility-list')!;
  const toolbar = document.querySelector<HTMLElement>('#indicator-favorites')!;
  const indicators = chart.indicatorDefinitions()
    .filter(definition=>!definition.hidden)
    .map(definition=>({type:definition.type,label:definition.type==='macd-strategy'?t('macdStrategy'):
      definition.type==='custom-five-ma'?t('fiveMa'):definition.name[getLang()]}));
  const entries = [
    ...indicators,
    {type:'volume',label:t('volume')},
  ];
  const controls = new Map<string,{toggle:HTMLButtonElement;star:HTMLButtonElement}>();
  const shortcuts = new Map<string,HTMLButtonElement>();
  const allowed = new Set(entries.filter(entry=>!menuOnly.has(entry.type)).map(entry=>entry.type));
  let favorites = new Set<string>();
  try {
    const saved:unknown = JSON.parse(localStorage.getItem(STORAGE_KEY)??'[]');
    if(Array.isArray(saved)) favorites=new Set(saved.filter((type):type is string=>typeof type==='string'&&allowed.has(type)));
  } catch { /* Use an empty favorite list if settings are invalid. */ }

  function updateStar(type:string) {
    const star = controls.get(type)!.star;
    const favorite = favorites.has(type);
    star.setAttribute('aria-pressed',String(favorite));
    star.textContent=favorite?'★':'☆';
  }

  function syncShortcut(type:string) {
    const shortcut = shortcuts.get(type);
    if(!shortcut)return;
    const toggle = controls.get(type)!.toggle;
    shortcut.disabled=toggle.disabled;
    shortcut.title=toggle.title || toggle.textContent || '';
    shortcut.setAttribute('aria-pressed',toggle.getAttribute('aria-pressed')??'false');
  }

  function renderFavorites() {
    toolbar.replaceChildren();
    shortcuts.clear();
    for(const type of favorites){
      const toggle = controls.get(type)!.toggle;
      const button = document.createElement('button');
      button.type='button';
      button.textContent=toggle.textContent;
      button.onclick=()=>toggle.click();
      shortcuts.set(type,button);
      toolbar.append(button);
      syncShortcut(type);
    }
    toolbar.hidden=favorites.size===0;
  }

  const observer = new MutationObserver(records=>{
    for(const record of records){
      const target=record.target as HTMLElement;
      if(target.dataset.indicatorType) syncShortcut(target.dataset.indicatorType);
    }
  });

  for(const {type,label} of entries){
    const row=document.createElement('div');
    row.className='indicator-visibility-row';
    const toggle=document.createElement('button');
    toggle.type='button';
    toggle.className='indicator-toggle';
    toggle.id=knownButtons[type]??`indicator-${type}-toggle`;
    toggle.dataset.indicatorType=type;
    toggle.textContent=label;
    toggle.setAttribute('aria-pressed','false');
    const star=document.createElement('button');
    star.type='button';
    star.className='indicator-star';
    star.setAttribute('aria-label',t('favorite',{label}));
    star.title=t('favorite',{label});
    star.onclick=()=>{
      if(favorites.has(type)) favorites.delete(type);
      else favorites.add(type);
      localStorage.setItem(STORAGE_KEY,JSON.stringify([...favorites]));
      updateStar(type);
      renderFavorites();
    };
    controls.set(type,{toggle,star});
    row.append(toggle);
    if(allowed.has(type))row.append(star);
    list.append(row);
    updateStar(type);
    observer.observe(toggle,{attributes:true,attributeFilter:['disabled','aria-pressed','title']});
  }

  let ready = false;
  function sync() {
    const configs=chart.getIndicators();
    for(const {type} of indicators){
      const toggle=controls.get(type)!.toggle;
      toggle.disabled=!ready;
      toggle.setAttribute('aria-pressed',String(configs.some(c=>c.type===type&&c.visible!==false)));
    }
    controls.get('volume')!.toggle.setAttribute('aria-pressed',String(chart.settings.volume));
  }
  for(const {type} of indicators){
    controls.get(type)!.toggle.onclick=()=>{
      const matches=chart.getIndicators().filter(c=>c.type===type);
      if(!matches.length){chart.addIndicator(type);return;}
      const show=!matches.some(c=>c.visible!==false);
      for(const config of matches) chart.updateIndicator(config.id,{visible:show});
    };
  }
  controls.get('volume')!.toggle.onclick=()=>chart.setVolumeVisible(!chart.settings.volume);
  chart.on('settingsChange',sync);
  chart.on('indicatorsChange',sync);
  sync();
  renderFavorites();
  return () => {
    ready=true;
    sync();
  };
}
