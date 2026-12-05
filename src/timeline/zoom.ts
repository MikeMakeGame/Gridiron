// The zoomable win-probability chart's arithmetic: a window of game seconds [s0, s1] drawn across the chart's width.
// Pure functions (../../test/zoom.test.ts); ../components/WpChart turns pointers into calls.
//   pinch on the chart   the game second under the fingers' midpoint stays under it while the window scales
//   the overview strip   a brush: drag its window to move it, drag an edge to resize it, tap outside to centre it
import { ZOOM_MIN_SPAN_SEC } from '../tuning';

export interface Win {
  s0: number;
  s1: number;
}

/** What a drag on the overview strip does, picked where it starts. */
export type BrushMode = 'move' | 'start' | 'end' | 'jump';

export const fullWin = (span: number): Win => ({ s0: 0, s1: span });

/** The window kept inside the game: at least `minSpan` wide (or the whole game, if shorter), at most the whole game. */
export function clampWin(w: Win, span: number, minSpan = ZOOM_MIN_SPAN_SEC): Win {
  const lo = Math.min(minSpan, span);
  const width = Math.min(span, Math.max(lo, w.s1 - w.s0));
  let s0 = Number.isFinite(w.s0) ? w.s0 : 0;
  if (s0 < 0) s0 = 0;
  if (s0 + width > span) s0 = span - width;
  return { s0, s1: s0 + width };
}

/** True when the window is the whole game (to half a second). */
export const isFullWin = (w: Win, span: number): boolean => w.s0 <= 0.5 && w.s1 >= span - 0.5;

/** A game second's x on a chart `px` wide showing window `w`. */
export const toX = (s: number, w: Win, px: number): number => ((s - w.s0) / (w.s1 - w.s0)) * px;

/** The game second at x on a chart `px` wide showing window `w`. */
export const toSec = (x: number, w: Win, px: number): number => w.s0 + (x / px) * (w.s1 - w.s0);

/** Zooms by `factor` (above 1 zooms in) keeping the game second `at` where it is on the chart. */
export function zoomAround(w: Win, at: number, factor: number, span: number, minSpan = ZOOM_MIN_SPAN_SEC): Win {
  const width = w.s1 - w.s0;
  const r = width > 0 ? (at - w.s0) / width : 0.5;
  const next = width / factor;
  return clampWin({ s0: at - r * next, s1: at - r * next + next }, span, minSpan);
}

/**
 * Two fingers: `start` is the window when they touched down at x positions a0 and b0; they are now at a1 and b1. The
 * window scales by how far apart they moved, and the game second under their first midpoint follows their midpoint.
 */
export function pinchWin(start: Win, a0: number, b0: number, a1: number, b1: number, px: number, span: number, minSpan = ZOOM_MIN_SPAN_SEC): Win {
  const d0 = Math.max(1, Math.abs(b0 - a0));
  const d1 = Math.max(1, Math.abs(b1 - a1));
  const anchor = toSec((a0 + b0) / 2, start, px);
  const width = ((start.s1 - start.s0) * d0) / d1;
  const s0 = anchor - (((a1 + b1) / 2) / px) * width;
  return clampWin({ s0, s1: s0 + width }, span, minSpan);
}

/** Where on the overview strip (`px` wide, the whole game) a drag starting at x picks up the window. */
export function brushMode(x: number, w: Win, px: number, span: number, edgePx: number): BrushMode {
  const x0 = (w.s0 / span) * px;
  const x1 = (w.s1 / span) * px;
  // A narrow window: its middle third still moves it, so it never becomes all edge.
  const edge = Math.min(edgePx, (x1 - x0) / 3);
  if (Math.abs(x - x0) <= edge) return 'start';
  if (Math.abs(x - x1) <= edge) return 'end';
  if (x > x0 && x < x1) return 'move';
  return 'jump';
}

/** The window after dragging the strip by `dx` px from where the drag started (`start` was the window then). A
 *  'jump' centres the window on the drag's x and then moves with it. */
export function brushDrag(start: Win, mode: BrushMode, x0: number, dx: number, px: number, span: number, minSpan = ZOOM_MIN_SPAN_SEC): Win {
  const ds = (dx / px) * span;
  const width = start.s1 - start.s0;
  if (mode === 'move') return clampWin({ s0: start.s0 + ds, s1: start.s1 + ds }, span, minSpan);
  if (mode === 'jump') {
    const c = ((x0 + dx) / px) * span;
    return clampWin({ s0: c - width / 2, s1: c + width / 2 }, span, minSpan);
  }
  const lo = Math.min(minSpan, span);
  if (mode === 'start') {
    const s0 = Math.max(0, Math.min(start.s0 + ds, start.s1 - lo));
    return { s0, s1: start.s1 };
  }
  const s1 = Math.min(span, Math.max(start.s1 + ds, start.s0 + lo));
  return { s0: start.s0, s1 };
}
