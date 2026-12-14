// 앱의 JavaScript 전략 칸에 붙여넣는 onBar(ctx) 함수 본문입니다.
// Pine Script와 별개의 JavaScript입니다. ctx.position은 목표 포지션입니다.
const short = ctx.sma(5);
const long = ctx.sma(20);
if (ctx.crossAbove(short, long, ctx.sma(5, 1), ctx.sma(20, 1))) {
  ctx.state.signalPrice = ctx.bar.close;
  return 'long';
}
if (ctx.crossBelow(short, long, ctx.sma(5, 1), ctx.sma(20, 1))) return 'flat';
return 'hold';
