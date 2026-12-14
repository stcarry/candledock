import { expect, it } from 'vitest';
import { recognizeStroke } from './stroke.js';

it('recognizes oriented lines, and offers ray and Fibonacci as alternatives', () => {
  expect(recognizeStroke([{x:10,y:20},{x:110,y:21}]).map(s=>s.type)).toEqual(['horizontal','trendline','ray']);
  expect(recognizeStroke([{x:10,y:20},{x:11,y:110}])[0]?.type).toBe('vertical');
  expect(recognizeStroke([{x:10,y:20},{x:110,y:80}]).map(s=>s.type)).toEqual(['trendline','ray','fibonacci']);
  expect(recognizeStroke([{x:10,y:20},{x:12,y:22}])).toEqual([]);
});
it('distinguishes closed corners, a curved loop, and open turns', () => {
  const rectangle=[{x:0,y:0},{x:80,y:0},{x:80,y:50},{x:0,y:50},{x:0,y:0}];
  const ellipse=Array.from({length:33},(_,i)=>({x:60+50*Math.cos(i*Math.PI/16),y:40+25*Math.sin(i*Math.PI/16)}));
  expect(recognizeStroke(rectangle)[0]?.type).toBe('rectangle');
  expect(recognizeStroke(ellipse)[0]?.type).toBe('ellipse');
  expect(recognizeStroke([{x:0,y:50},{x:30,y:10},{x:60,y:50},{x:90,y:15}])[0]?.type).toBe('path');
});
it('uses the arrow tip instead of the last point of its hook', () => {
  const shape=recognizeStroke([{x:0,y:70},{x:35,y:50},{x:80,y:20},{x:72,y:40}])[0];
  expect(shape).toEqual({type:'arrow',points:[{x:0,y:70},{x:80,y:20}]});
});
