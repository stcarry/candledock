import {expect,it} from 'vitest';
import {drawableIndicator} from '../indicators/manager.js';
import {fiveMaDefinition,macdStrategyDefinition} from './definitions.js';
it('hiding graphical indicators clears every drawable including shapes, labels and multiple fills',()=>{
 for(const def of [fiveMaDefinition,macdStrategyDefinition]){
  const config={id:'x',type:def.type,params:def.defaults,visible:false};
  const out=drawableIndicator(config,def.compute([],def.defaults));
  expect(out).toEqual({series:[],precision:null});
 }
});
