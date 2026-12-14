import type { IndicatorDefinition, IndicatorParamSpec, IndicatorSeries } from '../indicators/definitions.js';
import { FIVE_DEFAULTS, fiveMa, macdTrades } from './strategies.js';
import { msg } from './messages.js';
const num=(key:string,ko:string,en:string,min=1,max=2000,step=1):IndicatorParamSpec=>({key,label:{ko,en},kind:'number',min,max,step});
const bool=(key:string,ko:string,en:string):IndicatorParamSpec=>({key,label:{ko,en},kind:'boolean'});
export const macdStrategyDefinition:IndicatorDefinition={
  type:'macd-strategy',name:{ko:'MACD Strategy · 매수/매도',en:'MACD Strategy'},description:{ko:'EMA 교차 신호 · 다음 봉 시가 체결 · MacdLE / MacdSE',en:'Pine MACD strategy, next-bar open fills'},overlay:true,
  params:[num('fast','빠른 EMA','Fast EMA'),num('slow','느린 EMA','Slow EMA'),num('signal','시그널 EMA','Signal EMA')],defaults:{fast:12,slow:26,signal:9},title:p=>`MACD Strategy (${p.fast}, ${p.slow}, ${p.signal})`,
  compute:(bars,p)=>{
    const trades=macdTrades(bars,Number(p.fast),Number(p.slow),Number(p.signal));
    return {series:[],precision:null,graphics:{shapes:[true,false].map(long=>({when:Uint8Array.from(bars,(_,i)=>trades.some(t=>t.bar===i && (t.quantity>0)===long)?1:0),shape:long?'arrowup':'arrowdown',location:long?'below':'above',color:long?'#3182f6':'#f04452',size:'small'})),labels:trades.map(t=>({bar:t.bar,text:`${t.name}\n${t.quantity>0?'+':''}${t.quantity} @ ${t.price.toFixed(2)}`,location:t.quantity>0?'below':'above',color:t.quantity>0?'#3182f6':'#f04452',style:'text',align:'center',size:'small'}))}};
  }
};
export const fiveMaDefinition:IndicatorDefinition={
  type:'custom-five-ma',name:{ko:'커스텀 5종 이동평균선 + 알림',en:'Custom 5 MA + alerts'},description:{ko:'SMA 5·20·200·240·365, ±1% Ready, Touch, 화면 고저점',en:'Five SMA, Ready zones, Touch and visible extremes'},overlay:true,
  params:[...Array.from({length:5},(_,i)=>num(`p${i+1}`,`${i+1}번 이동평균 기간`,`MA ${i+1} period`)),bool('watch3','3번 장기선 감시 (영역·Ready·알림)','Watch long line 3 (zone · Ready · alert)'),bool('watch4','4번 장기선 감시 (영역·Ready·알림)','Watch long line 4 (zone · Ready · alert)'),bool('watch5','5번 장기선 감시 (영역·Ready·알림)','Watch long line 5 (zone · Ready · alert)'),bool('showExtrema','화면 내 고점·저점 (%)','Visible high/low (%)'),bool('showTouch','Touch 표시','Show Touch'),bool('touchAlert','Touch 시스템 알림','Touch system alert'),num('margin','Touch 허용 오차 (%)','Touch tolerance (%)',0,100,.1)],defaults:FIVE_DEFAULTS,
  title:p=>msg(`커스텀 5종 MA (${[1,2,3,4,5].map(i=>p[`p${i}`]).join(', ')})`,`Custom 5 MA (${[1,2,3,4,5].map(i=>p[`p${i}`]).join(', ')})`),
  compute:(bars,p)=>{
    const r=fiveMa(bars,p),colors=['#ef4444','#f59e0b','#16a34a','#3182f6','#a855f7'];
    const series:IndicatorSeries[]=r.averages.map((values,i)=>({key:`ma${i}`,label:`SMA ${r.periods[i]}`,values,color:colors[i]!,width:2,visible:true,kind:'line'}));
    for(let j=2;j<5;j++)for(const [suffix,factor] of [['up',1.01],['dn',.99]] as const)series.push({key:`${suffix}${j}`,label:`${r.periods[j]} ${suffix}`,values:Float64Array.from(r.averages[j]!,v=>p[`watch${j+1}`]?v*factor:NaN),color:'transparent',width:0,visible:true,kind:'line'});
    return {series,precision:null,fills:[2,3,4].map(j=>({upper:`up${j}`,lower:`dn${j}`,color:`${colors[j]}1a`})),graphics:{labels:bars.flatMap((_,i)=>{
      const labels=r.ready.flatMap((v,j)=>v[i]?[{bar:i,text:`${r.periods[j+2]} Ready`,location:'below' as const,color:colors[j+2]!,textColor:'#ffffff',style:'box' as const,align:'center' as const,size:'tiny' as const}]:[]);
      if(p.showTouch && r.touch[i])labels.push({bar:i,text:'Touch',location:'below',color:'#facc15',textColor:'#17171c',style:'box',align:'center',size:'tiny'});
      return labels;
    })}};
  }
};
