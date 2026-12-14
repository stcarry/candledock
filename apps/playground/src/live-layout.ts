export function isReviewLayout(state:unknown):boolean{return typeof state==='object'&&state!==null&&'symbol' in state&&typeof state.symbol==='string'&&state.symbol.startsWith('BACKTEST:');}
export function saveLiveLayout(storage:Pick<Storage,'setItem'>,key:string,state:unknown){if(!isReviewLayout(state))storage.setItem(key,JSON.stringify(state));}
