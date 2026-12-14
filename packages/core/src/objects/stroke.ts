import type { DrawingDefinition, DrawingGeometry } from './drawings.js';
import { distToSegment } from './drawing-geometry.js';

export interface StrokePoint { x: number; y: number }
export interface StrokeShape { type: string; points: StrokePoint[] }
const distance = (a: StrokePoint, b: StrokePoint) => Math.hypot(a.x-b.x, a.y-b.y);

function simplify(points: StrokePoint[], tolerance: number): StrokePoint[] {
  const start = points[0]!, end = points.at(-1)!;
  let split = 0, max = tolerance;
  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i]!;
    const error = distToSegment(point.x, point.y, start.x, start.y, end.x, end.y);
    if (error > max) { max = error; split = i; }
  }
  if (!split) return [start, end];
  return [...simplify(points.slice(0, split+1), tolerance).slice(0,-1), ...simplify(points.slice(split), tolerance)];
}

export function recognizeStroke(points: StrokePoint[]): StrokeShape[] {
  if (points.length < 2) return [];
  const first = points[0]!, last = points.at(-1)!;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  const width = right-left, height = bottom-top, span = Math.hypot(width,height);
  if (span < 14) return [];
  const shape = (type: string, anchors = [first,last]) => ({type, points: anchors});
  const corners = simplify(points, Math.max(4,span*.035));
  if (Math.min(width,height) > 14 && distance(first,last) <= Math.max(10,span*.16)) {
    const bounds = [{x:left,y:top},{x:right,y:bottom}];
    const edges = [{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}];
    const rectangular = edges.every(edge => points.some(p => distance(p,edge) < Math.min(width,height)*.19));
    const primary = rectangular ? 'rectangle' : 'ellipse';
    return [shape(primary,bounds),shape(rectangular?'ellipse':'rectangle',bounds)];
  }
  if (corners.length === 2) {
    if (height <= Math.max(4,width*.12)) return [shape('horizontal',[{x:(left+right)/2,y:(top+bottom)/2}]),shape('trendline'),shape('ray')];
    if (width <= Math.max(4,height*.12)) return [shape('vertical',[{x:(left+right)/2,y:(top+bottom)/2}]),shape('trendline')];
    return [shape('trendline'),shape('ray'),shape('fibonacci')];
  }
  const tip = corners[1]!;
  if (corners.length === 3 && distance(first,tip)>3*distance(tip,last)
      && (tip.x-first.x)*(last.x-tip.x)+(tip.y-first.y)*(last.y-tip.y)<0) {
    return [shape('arrow',[first,tip]),shape('path',corners)];
  }
  return [shape('path',corners),shape('brush',points)];
}

type Pixel = [number, number];
function tool(type: string, ko: string, en: string, segments: (g: DrawingGeometry) => Pixel[], options: Partial<DrawingDefinition> = {}): DrawingDefinition {
  return {
    type, name:{ko,en}, group:'line', clicks:2, ...options,
    distance(g,x,y) {
      const points = segments(g);
      return points.slice(1).reduce((min,p,i) => Math.min(min,distToSegment(x,y,...points[i]!,...p)),Infinity);
    },
    render(_drawing,g) {
      const [first,...points] = segments(g);
      if (!first || !points.length) return;
      const ctx=g.painter.ctx;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(...first);
      for (const point of points) ctx.lineTo(...point);
      ctx.strokeStyle=g.color;
      ctx.lineWidth=g.width(2);
      ctx.setLineDash(g.dash());
      ctx.stroke();
      ctx.restore();
    },
  };
}
const anchors = (g: DrawingGeometry): [Pixel, Pixel] => [g.points[0]!,g.points[1]??g.points[0]!];
export const STROKE_DRAWINGS: readonly DrawingDefinition[] = [
  tool('vertical','수직선','Vertical line',g => {
    const [[x]] = anchors(g);
    return [[x,0],[x,g.coords.height]];
  },{clicks:1,icon:'<path d="M10 2v16"/>'}),
  tool('ray','레이','Ray',g => {
    const [a,b] = anchors(g), dx=b[0]-a[0];
    if (!dx) return [a,b];
    const edge = dx>0 ? g.coords.plotWidth : 0;
    return [a,[edge,a[1]+(edge-a[0])*(b[1]-a[1])/dx]];
  },{icon:'<path d="M3 15L18 5"/><circle cx="3" cy="15" r="1"/>'}),
  tool('rectangle','사각형','Rectangle',g => {
    const [a,b] = anchors(g);
    return [a,[b[0],a[1]],b,[a[0],b[1]],a];
  },{icon:'<rect x="3" y="5" width="14" height="10" rx="1"/>'}),
  tool('ellipse','타원','Ellipse',g => {
    const [a,b] = anchors(g);
    return Array.from({length:49},(_,i) => {
      const angle = i*Math.PI/24;
      return [(a[0]+b[0])/2+(b[0]-a[0])/2*Math.cos(angle),(a[1]+b[1])/2+(b[1]-a[1])/2*Math.sin(angle)];
    });
  },{icon:'<ellipse cx="10" cy="10" rx="7" ry="5"/>'}),
  tool('arrow','화살표','Arrow',g => {
    const [a,b] = anchors(g);
    const angle = Math.atan2(b[1]-a[1],b[0]-a[0]);
    const wing = (offset:number): Pixel => [b[0]-11*Math.cos(angle+offset),b[1]-11*Math.sin(angle+offset)];
    return [a,b,wing(.48),b,wing(-.48)];
  },{icon:'<path d="M3 16L16 4m-7 0h7v7"/>'}),
  tool('path','패스','Path',g => g.points,{open:true,icon:'<path d="m2 15 5-9 5 6 6-8"/>'}),
  tool('brush','자유선','Freehand',g => g.points,{freehand:true,icon:'<path d="M2 14c8-16 8 10 16-7"/>'}),
];
