export function positionRisk(input:{side:'long'|'short';entry:number;stop:number;target:number;account:number;riskPercent:number}) {
  const direction=input.side==='long'?1:-1;
  const riskPerUnit=direction*(input.entry-input.stop);
  const rewardPerUnit=direction*(input.target-input.entry);
  if(riskPerUnit<=0||rewardPerUnit<=0)throw new Error('Stop and target must be on the correct sides of the entry.');
  const maxLoss=input.account*input.riskPercent/100;
  const quantity=maxLoss/riskPerUnit;
  return {side:input.side,riskPerUnit,rewardPerUnit,rewardToRisk:rewardPerUnit/riskPerUnit,
    maxLoss,quantity,wholeUnits:Math.floor(quantity),notionalAtEntry:quantity*input.entry,
    assumptions:'Before fees, slippage and gaps. Quantity uses the risk budget only, without buying power or leverage limits.'};
}
