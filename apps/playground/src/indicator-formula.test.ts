import {describe,expect,it} from 'vitest';
import {compileIndicatorFormula} from './indicator-formula';

const bars=[10,20,30].map(close=>({time:close,open:close,high:close+2,low:close-2,close,volume:5}));
describe('custom indicator formulas',()=>{
  it('evaluates vector arithmetic and moving averages aligned with the candles',()=>{
    expect([...compileIndicatorFormula('sma((high + low)/2, 2) + -2 * 3')(bars)]).toEqual([NaN,9,19]);
    expect([...compileIndicatorFormula('sma(2)')(bars)]).toEqual([NaN,15,25]);
  });
  it('leaves invalid arithmetic and unavailable history as gaps',()=>{
    expect([...compileIndicatorFormula('close / 0')(bars)]).toEqual([NaN,NaN,NaN]);
    expect([...compileIndicatorFormula('close - lag(close, 1)')(bars)]).toEqual([NaN,10,10]);
  });
  it.each(['sma(0)', 'window.fetch(1)', 'close; 2', 'close 2', 'ema(close, 2.5)', 'close + 1e999'])('rejects %s',input=>{
    expect(()=>compileIndicatorFormula(input)).toThrow();
  });
});
