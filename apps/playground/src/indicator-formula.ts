import {ema,rsi,sma,type Bar,type IndicatorDefinition} from '@funnest/charts';
import {createT} from './i18n';

const t=createT({
  ko:{tooLong:'수식은 512자 이하로 입력해주세요.',checkPos:'‘{expected}’ 위치를 확인해주세요.',needValue:'수식에서 숫자나 가격이 필요합니다.',
    constFinite:'상수는 유한한 숫자여야 합니다.',unknownName:'‘{token}’은 사용할 수 없는 이름입니다.',badPeriod:'기간은 1~10,000 사이의 정수여야 합니다.',
    checkAround:'‘{token}’ 앞뒤를 확인해주세요.'},
  en:{tooLong:'Formulas must be 512 characters or fewer.',checkPos:'Check the position of ‘{expected}’.',needValue:'The formula needs a number or a price here.',
    constFinite:'Constants must be finite numbers.',unknownName:'‘{token}’ is not an available name.',badPeriod:'The period must be an integer between 1 and 10,000.',
    checkAround:'Check the formula around ‘{token}’.'},
});

type Series=(bars:readonly Bar[])=>Float64Array;
const fields=['open','high','low','close','volume'] as const;
const number=/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const operations={
  '+':{binding:1,evaluate:(a:number,b:number)=>a+b},
  '-':{binding:1,evaluate:(a:number,b:number)=>a-b},
  '*':{binding:2,evaluate:(a:number,b:number)=>a*b},
  '/':{binding:2,evaluate:(a:number,b:number)=>a/b},
};
const studies={
  sma,ema,rsi,
  lag:(series:Float64Array,period:number)=>Float64Array.from(series,(_,i)=>series[i-period]??NaN),
};
const source=(field:typeof fields[number]):Series=>bars=>Float64Array.from(bars,bar=>bar[field]??NaN);
const finite=(value:number)=>Number.isFinite(value)?value:NaN;

/** Compile a candle expression into an aligned series. Only the declared operations can run. */
export function compileIndicatorFormula(formula:string):Series {
  if(formula.length>512)throw Error(t('tooLong'));
  const tokens=formula.match(/\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z][a-z0-9]*|./gi)?.filter(token=>token.trim())??[];
  let index=0;
  function expectToken(expected:string) {
    if(tokens[index++]!==expected)throw Error(t('checkPos',{expected}));
  }
  function expression(minBinding=1):Series {
    let left=primary();
    while(Object.hasOwn(operations,tokens[index]??'')){
      const operation=operations[tokens[index] as keyof typeof operations];
      if(operation.binding<minBinding)break;
      index++;
      const right=expression(operation.binding+1),previous=left;
      left=bars=>{
        const lhs=previous(bars),rhs=right(bars);
        return lhs.map((value,i)=>finite(operation.evaluate(value,rhs[i]!)));
      };
    }
    return left;
  }
  function primary():Series {
    const token=tokens[index++];
    if(token==='('){
      const group=expression();
      expectToken(')');
      return group;
    }
    if(token==='-'||token==='+'){
      const operand=primary();
      return token==='-'?bars=>operand(bars).map(value=>-value):operand;
    }
    if(!token)throw Error(t('needValue'));
    if(number.test(token)){
      const value=Number(token);
      if(!Number.isFinite(value))throw Error(t('constFinite'));
      return bars=>new Float64Array(bars.length).fill(value);
    }
    const field=fields.find(field=>field===token);
    if(field)return source(field);
    if(!Object.hasOwn(studies,token))throw Error(t('unknownName',{token}));
    expectToken('(');
    const start=index,first=expression();
    const explicitSource=tokens[index]===',';
    let periodToken=index===start+1?tokens[start]:undefined;
    if(explicitSource){
      index++;
      periodToken=tokens[index++];
    }
    const period=Number(periodToken);
    if(!Number.isSafeInteger(period)||period<1||period>10000)throw Error(t('badPeriod'));
    expectToken(')');
    const calculate=studies[token as keyof typeof studies];
    const input=explicitSource?first:source('close');
    return bars=>calculate(input(bars),period).map(finite);
  }
  const compiled=expression();
  if(index!==tokens.length)throw Error(t('checkAround',{token:String(tokens[index])}));
  return compiled;
}

export const formulaIndicators:IndicatorDefinition[]=[true,false].map(overlay=>({
  type:overlay?'custom-formula-overlay':'custom-formula-pane',
  name:{ko:'수식 지표',en:'Formula indicator'},
  description:{ko:'직접 입력한 수식을 차트에 표시',en:'Plot an indicator formula'},
  overlay,hidden:true,params:[],defaults:{name:'내 지표',formula:'sma(20)'},
  title:params=>String(params.name),
  compute(bars,params){
    try{
      const calculate=compileIndicatorFormula(String(params.formula));
      return {precision:overlay?null:4,series:[{key:'value',label:String(params.name),values:calculate(bars),
        color:'#15aabf',width:1.5,visible:true,kind:'line'}]};
    }catch{
      return {precision:null,series:[]};
    }
  },
}));
