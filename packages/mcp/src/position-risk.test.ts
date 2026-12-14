import {expect,it} from 'vitest';
import {positionRisk} from './position-risk.js';

it('calculates consistent long and short reward:risk and risk-budget quantity',()=>{
  const common={entry:47700,account:10000,riskPercent:1};
  const long=positionRisk({...common,side:'long',stop:46000,target:51100});
  const short=positionRisk({...common,side:'short',stop:49400,target:44300});
  for (const result of [long,short]) {
    expect(result).toMatchObject({rewardToRisk:2,maxLoss:100,wholeUnits:0});
    expect(result.quantity).toBeCloseTo(100/1700);
  }
  expect(()=>positionRisk({...common,side:'long',stop:48000,target:51100})).toThrow();
});
