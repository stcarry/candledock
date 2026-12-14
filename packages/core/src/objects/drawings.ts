// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import { distToSegment } from './drawing-geometry.js';
export { distToSegment } from './drawing-geometry.js';
import { STROKE_DRAWINGS } from './stroke.js';
import type { Bar } from '../types.js';
import type { Locale } from '../model/time-format.js';
import type { Painter } from '../render/painter.js';
import type { Palette } from '../render/renderer.js';
import { newId, type AxisBadge, type ObjectHit, type ObjectRenderContext, type PaneCoords } from './types.js';

/** Built-in drawing tools. */
export type BuiltinDrawingType = 'trendline' | 'horizontal' | 'fibonacci';
/** A built-in tool, or the `type` of a definition passed in `ChartOptions.drawings`. */
export type DrawingType = BuiltinDrawingType | (string & {});

export interface DrawingPoint {
  /** UTC ms — anchored to time, so drawings survive history loads and resolution changes. */
  time: number;
  price: number;
}

/** How a drawing looks beyond its color (all optional; tools read them through the render context). */
export interface DrawingStyle {
  /** Main line width in CSS px (1–4). */
  width?: number;
  /** Main line pattern. */
  dash?: 'solid' | 'dashed' | 'dotted';
  /** Text tools (and notes on others): what it says. */
  text?: string;
  /** Text size in CSS px. */
  fontSize?: number;
  /** Can't be dragged or edited until unlocked (still selectable). */
  locked?: boolean;
  /** Not drawn and can't be hit (a drawings list can show it again). */
  hidden?: boolean;
  /** Colors of the tool's parts (`DrawingDefinition.colors` keys), where set apart from the rest. */
  colors?: Record<string, string>;
}

/**
 * A part of a tool with its own color (a Fibonacci level, a position's target zone…). Its color
 * is `style.colors[key]`, else the drawing's color (picking one recolors every part), else `color`.
 */
export interface DrawingColorSlot {
  key: string;
  name: Record<Locale, string>;
  /** Default color. */
  color: string;
}

export interface Drawing {
  id: string;
  type: DrawingType;
  points: DrawingPoint[];
  color?: string;
  style?: DrawingStyle;
}

const DASHES: Record<NonNullable<DrawingStyle['dash']>, number[]> = { solid: [], dashed: [6, 4], dotted: [1.5, 3] };

/** What a drawing definition gets to measure and paint itself. Pixels are relative to the price pane. */
export interface DrawingGeometry {
  coords: PaneCoords;
  /** `drawing.points` in pane pixels. */
  points: [number, number][];
}

export interface DrawingRenderContext extends DrawingGeometry {
  painter: Painter;
  palette: Palette;
  /** `drawing.color`, or the theme accent. */
  color: string;
  /** `drawing.style` (empty object when none). */
  style: DrawingStyle;
  /** A part's color (see `DrawingDefinition.colors`): its own, else the drawing's, else the default. */
  colorOf(key: string): string;
  /** The main line width: the drawing's style, else the tool's default. */
  width(fallback: number): number;
  /** The main line dash pattern for canvas: the drawing's style, else the tool's default. */
  dash(fallback?: readonly number[]): number[];
  /** The chart's bars (oldest first), for tools that measure them (VWAP, volume profile…). */
  bars: readonly Bar[];
  /** Index of the last bar at or before `time` (-1 before the first). */
  barIndexAt(time: number): number;
  /** Adds a price-axis badge (drawn above the axis labels, clamped to the pane). */
  badge(y: number, text: string, bg: string, fg?: string): void;
}

/**
 * A drawing tool. Built-ins use the same shape; pass your own in `ChartOptions.drawings` to add
 * tools to the chart and the widget's drawing bar.
 */
export interface DrawingDefinition {
  type: string;
  name: Record<Locale, string>;
  /**
   * Drawing bar icon: SVG markup — either a whole `<svg>`, or just the shapes for a 20×20 viewBox
   * drawn with `stroke="currentColor"` (like the built-in icons).
   */
  icon?: string;
  /** Tools with the same group share one drawing-bar button with a menu. Default: the type. */
  group?: string;
  /**
   * A heading in that menu (피보나치, 갠, 엘리어트 파동…): consecutive tools with the same section
   * are listed under it, with a divider between sections. Default: no heading.
   */
  section?: Record<Locale, string>;
  /** Clicks (or drag ends) needed to place it; with `open`, the fewest it takes. */
  clicks: number;
  /**
   * Placed point by point (a path, a polygon): every click adds one, until a double-click (a
   * click on the last point), a click on the first point, Enter or Esc finishes it.
   */
  open?: boolean;
  /**
   * Turns the placed click points into the stored points, e.g. a position tool that creates
   * entry/target/stop from one click. Called for the live preview too. Default: as placed.
   */
  create?(placed: DrawingPoint[], coords: PaneCoords): DrawingPoint[];
  /** Keeps points consistent after point `index` was dragged (e.g. target and stop share a time). */
  constrain?(points: DrawingPoint[], index: number): DrawingPoint[];
  /** Drag handle positions; dragging handle i moves point i. Default: the points. */
  handles?(geometry: DrawingGeometry): [number, number][];
  /**
   * Drawn by dragging: every pointer move adds a point (a brush); releasing (or clicking again)
   * finishes it. `clicks` is ignored.
   */
  freehand?: boolean;
  /** Has text (`style.text`): the widget offers a text field for it when selected. */
  text?: boolean;
  /** Parts with their own colors: the widget lets each be recolored (read them with `rc.colorOf`). */
  colors?: DrawingColorSlot[];
  /** Distance in px from (x, y) to the shape, for hit testing. */
  distance(geometry: DrawingGeometry, x: number, y: number): number;
  render(drawing: Drawing, rc: DrawingRenderContext): void;
}

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const FIB_COLORS = ['#8B95A1', '#F04452', '#FF9F0A', '#12B886', '#3182F6', '#7048E8', '#8B95A1'];

const HANDLE_RADIUS = 5;

type Pts = Pick<DrawingGeometry, 'points'>;
const p0 = (g: Pts) => g.points[0]!;
const p1 = (g: Pts) => g.points[1] ?? g.points[0]!;

export const BUILTIN_DRAWINGS: readonly DrawingDefinition[] = [
  {
    type: 'trendline',
    name: { ko: '추세선', en: 'Trend line' },
    group: 'line',
    clicks: 2,
    distance: (g, x, y) => distToSegment(x, y, ...p0(g), ...p1(g)),
    render: (d, { painter, color, ...g }) => {
      painter.line(...p0(g), ...p1(g), color, g.width(2), g.dash());
      if (d.style?.text) painter.text(d.style.text, p1(g)[0] + 6, p1(g)[1] - 8, color);
    },
  },
  {
    type: 'horizontal',
    name: { ko: '수평선', en: 'Horizontal line' },
    group: 'level',
    clicks: 1,
    // The anchor's time doesn't matter; keep the handle inside the plot.
    handles: (g) => [[Math.min(g.coords.plotWidth - 24, Math.max(24, p0(g)[0])), p0(g)[1]]],
    distance: (g, _x, y) => Math.abs(y - p0(g)[1]),
    render: (d, { painter, color, coords, badge, ...g }) => {
      const y = p0(g)[1];
      const dash = g.dash();
      if (g.width(1) === 1 && !dash.length) painter.hLine(y, 0, coords.plotWidth, color);
      else painter.line(0, y, coords.plotWidth, y, color, g.width(1), dash);
      badge(y, coords.formatPrice(d.points[0]!.price), color);
      if (d.style?.text) painter.text(d.style.text, 8, y - 10, color);
    },
  },
  {
    type: 'fibonacci',
    name: { ko: '피보나치 되돌림', en: 'Fib retracement' },
    group: 'fib',
    section: { ko: '피보나치', en: 'Fibonacci' },
    clicks: 2,
    colors: FIB_LEVELS.map((level, i) => ({ key: String(level), name: { ko: String(level), en: String(level) }, color: FIB_COLORS[i]! })),
    distance: (g, x, y) => {
      // Nearest level line within its horizontal span, or the diagonal.
      const [x1, y1] = p0(g);
      const [x2, y2] = p1(g);
      let best = distToSegment(x, y, x1, y1, x2, y2);
      if (x >= Math.min(x1, x2) && x <= Math.max(x1, x2)) {
        for (const level of FIB_LEVELS) best = Math.min(best, Math.abs(y - (y2 + (y1 - y2) * level)));
      }
      return best;
    },
    render: (d, { painter: p, coords: c, palette, ...g }) => {
      // Level 0 at the second point, 1 at the first.
      const [x1, y1] = p0(g);
      const [x2, y2] = p1(g);
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2, left + 1);
      const a = d.points[0]!.price;
      const b = d.points[1]!.price;
      const { ctx } = p;
      FIB_LEVELS.forEach((level, i) => {
        const price = b + (a - b) * level;
        const y = c.priceToY(price);
        const levelColor = d.style?.colors?.[String(level)] ?? d.color ?? FIB_COLORS[i]!;
        if (i > 0) {
          const prevY = c.priceToY(b + (a - b) * FIB_LEVELS[i - 1]!);
          ctx.save();
          ctx.globalAlpha = 0.07;
          ctx.fillStyle = levelColor;
          ctx.fillRect(left, Math.min(y, prevY), right - left, Math.abs(y - prevY));
          ctx.restore();
        }
        p.hLine(y, left, right, levelColor);
        p.text(`${level} (${c.formatPrice(price)})`, left + 4, y - 7, levelColor, 'left', 'middle');
      });
      p.line(x1, y1, x2, y2, palette.textSecondary, 1, [4, 4]);
    },
  },
  ...STROKE_DRAWINGS,
];

/** Built-ins plus definitions passed to the chart; later ones replace earlier ones of the same type. */
export function drawingRegistry(extra: readonly DrawingDefinition[] = []): Map<string, DrawingDefinition> {
  const registry = new Map<string, DrawingDefinition>(BUILTIN_DRAWINGS.map((d) => [d.type, d]));
  for (const def of extra) registry.set(def.type, def);
  return registry;
}

export type DrawingsChange = 'preview' | 'commit' | 'tool' | 'selection' | 'defaults' | 'hidden' | 'text';

/** The last color and line / text style used per tool type: new drawings of that type start with it. */
export type DrawingDefaults = Record<string, { color?: string; style?: Pick<DrawingStyle, 'width' | 'dash' | 'fontSize'> }>;

/** Within this many px of a placed point, a click on it finishes an `open` tool. */
const CLOSE_PX = 7;

/**
 * Owns drawings: creation (click-click or drag), selection, handle/body dragging,
 * hit testing and rendering. Pure state + canvas; pointer routing lives in Interaction.
 * What each tool looks like comes from its DrawingDefinition.
 */
export class DrawingManager {
  drawings: Drawing[] = [];
  tool: DrawingType | null = null;
  selectedId: string | null = null;
  /** A text drawing that was just placed without text: the widget opens its text field (read once). */
  textEditId: string | null = null;
  /** Every drawing hidden at once (arming a tool shows them again). */
  hiddenAll = false;
  /** The tool stays armed after a drawing is placed (연속 그리기). */
  keepTool = false;
  defaults: DrawingDefaults = {};

  private draft: { drawing: Drawing; placed: DrawingPoint[] } | null = null;
  private freehandLast: [number, number] | null = null;
  private drag: { id: string; part: 'body' | number; x: number; y: number; origin: [number, number][] } | null = null;

  constructor(
    private readonly onChange: (change: DrawingsChange) => void,
    readonly registry: Map<string, DrawingDefinition> = drawingRegistry(),
  ) {}

  get selected(): Drawing | null {
    return this.drawings.find((d) => d.id === this.selectedId) ?? null;
  }

  setTool(tool: DrawingType | null): void {
    if (tool && !this.registry.has(tool)) throw new Error(`funnest-charts: unknown drawing tool "${tool}"`);
    this.tool = tool;
    this.draft = null;
    if (tool) this.selectedId = null;
    // Drawing while everything is hidden would draw blind.
    if (tool && this.hiddenAll) this.setHiddenAll(false);
    this.onChange('tool');
  }

  setHiddenAll(hidden: boolean): void {
    if (hidden === this.hiddenAll) return;
    this.hiddenAll = hidden;
    if (hidden) this.selectedId = null;
    this.onChange('hidden');
  }

  select(id: string | null): void {
    if (id === this.selectedId) return;
    this.selectedId = id;
    this.onChange('selection');
  }

  /** Drawings of unknown types are kept (and saved) but not shown. */
  set(drawings: readonly Drawing[]): void {
    this.drawings = drawings.map((d) => ({ ...d, points: d.points.map((p) => ({ ...p })) }));
    if (!this.selected) this.selectedId = null;
    this.onChange('commit');
  }

  update(id: string, patch: Partial<Omit<Drawing, 'id'>>): void {
    const d = this.drawings.find((x) => x.id === id);
    if (!d) return;
    Object.assign(d, patch);
    // A color or line / text style picked for it: the next drawing of this tool starts with it.
    if ('color' in patch || patch.style) {
      const { width, dash, fontSize } = d.style ?? {};
      const style = Object.fromEntries(Object.entries({ width, dash, fontSize }).filter(([, v]) => v !== undefined));
      this.defaults = { ...this.defaults, [d.type]: { ...(d.color ? { color: d.color } : {}), ...(Object.keys(style).length ? { style } : {}) } };
      this.onChange('defaults');
    }
    this.onChange('commit');
  }

  remove(id: string): void {
    const before = this.drawings.length;
    this.drawings = this.drawings.filter((d) => d.id !== id);
    if (this.selectedId === id) this.selectedId = null;
    if (this.drawings.length !== before) this.onChange('commit');
  }

  clear(): void {
    this.drawings = [];
    this.selectedId = null;
    this.draft = null;
    this.onChange('commit');
  }

  /** Esc: finish a path that has enough points, else abort an in-progress drawing, else drop the tool, else deselect. */
  cancel(): void {
    if (this.finishOpen()) return;
    if (this.draft || this.tool) this.setTool(null);
    else this.select(null);
  }

  /** Finishes an `open` tool's drawing in progress (Enter); false when there is none or too few points. */
  finishOpen(): boolean {
    const draft = this.draft;
    const def = draft && this.registry.get(draft.drawing.type);
    if (!draft || !def?.open || draft.placed.length < Math.max(2, def.clicks)) return false;
    draft.drawing.points = draft.placed.map((p) => ({ ...p }));
    this.finish();
    return true;
  }

  // ── Creation ──────────────────────────────────────────────────────

  private expand(def: DrawingDefinition, placed: DrawingPoint[], c: PaneCoords): DrawingPoint[] {
    // A path: what's placed (and, while drawing, the point under the pointer).
    if (def.open) return placed.map((p) => ({ ...p }));
    // Not-yet-placed clicks follow the last placed one, so the preview has every point.
    const full = Array.from({ length: def.clicks }, (_, i) => ({ ...(placed[i] ?? placed[placed.length - 1]!) }));
    return def.create ? def.create(full, c) : full;
  }

  createAt(c: PaneCoords, x: number, y: number): void {
    const def = this.tool ? this.registry.get(this.tool) : undefined;
    if (!def) return;
    const point = c.pointAt(x, y);
    if (def.freehand) {
      // A brush: the first press starts it, a second click (or the release after a drag) ends it.
      if (this.draft) return this.finish();
      this.draft = { drawing: { id: newId('d'), type: def.type, points: [point] }, placed: [point] };
      this.freehandLast = [x, y];
      this.onChange('preview');
      return;
    }
    if (!this.draft) {
      const placed = [point];
      const last = this.defaults[def.type];
      this.draft = {
        drawing: { id: newId('d'), type: def.type, points: this.expand(def, placed, c), ...(last?.color ? { color: last.color } : {}), ...(last?.style ? { style: { ...last.style } } : {}) },
        placed,
      };
      if (def.clicks <= 1 && !def.open) this.finish();
      else this.onChange('preview');
      return;
    }
    if (def.open) {
      // A click on the last point (a double-click) or the first one finishes the path.
      const near = (p: DrawingPoint) => Math.hypot(c.timeToX(p.time) - x, c.priceToY(p.price) - y) <= CLOSE_PX;
      const placed = this.draft.placed;
      if (placed.length >= Math.max(2, def.clicks) && (near(placed[placed.length - 1]!) || near(placed[0]!))) {
        this.finishOpen();
        return;
      }
      if (near(placed[placed.length - 1]!)) return;
      placed.push(point);
      this.draft.drawing.points = [...placed.map((p) => ({ ...p })), { ...point }];
      this.onChange('preview');
      return;
    }
    this.draft.placed.push(point);
    this.draft.drawing.points = this.expand(def, this.draft.placed, c);
    if (this.draft.placed.length >= def.clicks) this.finish();
  }

  /** Moves the not-yet-placed points (live preview while hovering or dragging). */
  previewAt(c: PaneCoords, x: number, y: number): void {
    const draft = this.draft;
    const def = draft && this.registry.get(draft.drawing.type);
    if (!draft || !def) return;
    if (def.freehand) {
      // A point every few px, up to a few thousand.
      const last = this.freehandLast;
      if (last && Math.hypot(x - last[0], y - last[1]) < 3) return;
      if (draft.drawing.points.length >= 4000) return;
      this.freehandLast = [x, y];
      draft.drawing.points.push(c.pointAt(x, y));
      this.onChange('preview');
      return;
    }
    draft.drawing.points = def.open ? [...draft.placed.map((p) => ({ ...p })), c.pointAt(x, y)] : this.expand(def, [...draft.placed, c.pointAt(x, y)], c);
    this.onChange('preview');
  }

  /** Pointer released: a drag since the first point places the next one (drag-to-draw). */
  releaseAt(c: PaneCoords, x: number, y: number, moved: boolean): void {
    const def = this.draft && this.registry.get(this.draft.drawing.type);
    if (def?.freehand) {
      if (moved && this.draft!.drawing.points.length > 1) this.finish();
      return;
    }
    if (this.draft && moved) this.createAt(c, x, y);
  }

  private finish(): void {
    const drawing = this.draft!.drawing;
    this.draft = null;
    this.drawings.push(drawing);
    if (this.keepTool) {
      // 연속 그리기: the tool stays armed for the next one.
      this.onChange('commit');
    } else {
      this.selectedId = drawing.id;
      this.tool = null;
      this.onChange('tool');
      this.onChange('commit');
    }
    // A text tool placed without text: typing comes next.
    if (this.registry.get(drawing.type)?.text && !drawing.style?.text) {
      this.textEditId = drawing.id;
      this.onChange('text');
    }
  }

  /** Whether a drawing's text can be typed in place (a text tool, not locked). */
  textEditable(id: string): boolean {
    const d = this.drawings.find((x) => x.id === id);
    return !!d && !d.style?.locked && !!this.registry.get(d.type)?.text;
  }

  // ── Editing ───────────────────────────────────────────────────────

  private geometry(c: PaneCoords, d: Drawing): DrawingGeometry {
    return { coords: c, points: d.points.map((p) => [c.timeToX(p.time), c.priceToY(p.price)]) };
  }

  private handles(c: PaneCoords, d: Drawing): [number, number][] {
    const def = this.registry.get(d.type);
    const g = this.geometry(c, d);
    // A brush has thousands of points: it moves as a whole, without handles.
    return def?.handles ? def.handles(g) : def?.freehand ? [] : g.points;
  }

  hitTest(c: PaneCoords, x: number, y: number, tolerance: number): ObjectHit | null {
    const selected = this.selected;
    if (selected && this.registry.has(selected.type)) {
      const handle = this.handles(c, selected).findIndex(([px, py]) => Math.hypot(px - x, py - y) <= HANDLE_RADIUS + tolerance);
      if (handle >= 0) return { kind: 'drawing', id: selected.id, part: handle };
    }
    if (this.hiddenAll) return null;
    for (let i = this.drawings.length - 1; i >= 0; i--) {
      const d = this.drawings[i]!;
      if (d.style?.hidden) continue;
      const def = this.registry.get(d.type);
      if (def && def.distance(this.geometry(c, d), x, y) <= tolerance) return { kind: 'drawing', id: d.id, part: 'body' };
    }
    return null;
  }

  beginDrag(c: PaneCoords, id: string, part: 'body' | number, x: number, y: number): void {
    const d = this.drawings.find((x) => x.id === id);
    if (!d) return;
    this.select(id);
    if (d.style?.locked) return;
    this.drag = { id, part, x, y, origin: this.geometry(c, d).points };
  }

  dragTo(c: PaneCoords, x: number, y: number): void {
    const drag = this.drag;
    const d = drag && this.drawings.find((x) => x.id === drag.id);
    if (!drag || !d) return;
    if (typeof drag.part === 'number') {
      d.points[drag.part] = c.pointAt(x, y);
      const def = this.registry.get(d.type);
      if (def?.constrain) d.points = def.constrain(d.points, drag.part);
    } else {
      const dx = x - drag.x;
      const dy = y - drag.y;
      d.points = drag.origin.map(([ox, oy]) => c.pointAt(ox + dx, oy + dy));
    }
    this.onChange('preview');
  }

  endDrag(moved: boolean): void {
    if (this.drag && moved) this.onChange('commit');
    this.drag = null;
  }

  // ── Rendering ─────────────────────────────────────────────────────

  render(rc: ObjectRenderContext, badges: AxisBadge[], bars: readonly Bar[] = [], barIndexAt: (time: number) => number = () => -1): void {
    const shown = this.hiddenAll ? [] : this.drawings.filter((d) => !d.style?.hidden);
    const all = this.draft ? [...shown, this.draft.drawing] : shown;
    const c = rc.coords;
    for (const d of all) {
      const def = this.registry.get(d.type);
      if (!def) continue;
      const color = d.color ?? rc.palette.accent;
      const style = d.style ?? {};
      rc.painter.ctx.save();
      try {
        def.render(d, {
          ...this.geometry(c, d),
          painter: rc.painter,
          palette: rc.palette,
          color,
          style,
          colorOf: (key) => style.colors?.[key] ?? d.color ?? def.colors?.find((c) => c.key === key)?.color ?? color,
          width: (fallback) => Math.min(8, Math.max(0.5, style.width ?? fallback)),
          dash: (fallback = []) => (style.dash ? DASHES[style.dash] : [...fallback]),
          bars,
          barIndexAt,
          badge: (y, text, bg, fg = '#FFFFFF') => badges.push({ y, text, bg, fg }),
        });
      } finally {
        rc.painter.ctx.restore();
      }
      if ((d.id === this.selectedId && !style.locked) || d === this.draft?.drawing) {
        for (const [px, py] of this.handles(c, d)) rc.painter.circle(px, py, HANDLE_RADIUS, rc.palette.background, color);
      }
    }
  }
}
