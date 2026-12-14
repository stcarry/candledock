import {it,expect} from 'vitest';
import {saveLiveLayout,isReviewLayout} from './live-layout';
it('keeps the previous live layout while temporary backtest charts change',()=>{
 const values=new Map<string,string>(),storage={setItem:(key:string,value:string)=>{values.set(key,value);}};
 saveLiveLayout(storage,'layout',{symbol:'MSFT',resolution:'60'});
 saveLiveLayout(storage,'layout',{symbol:'BACKTEST:AAPL:123',resolution:'1D'});
 expect(JSON.parse(values.get('layout')!).symbol).toBe('MSFT');
 expect(isReviewLayout({symbol:'BACKTEST:AAPL:123'})).toBe(true);
 expect(isReviewLayout({symbol:'MSFT'})).toBe(false);
});
