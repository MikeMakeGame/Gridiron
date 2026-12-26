// Where a spot on the football field lands on the screen: the field seen from the stands at midfield. A true
// perspective of flat ground, so a yard line stays straight, every yard is as wide as its neighbour at the same depth,
// and what is drawn at the 38 is at the 38. components/Field draws with it.
//   x: yards from the away goal line (0) to the home one (100); the end zones run to -10 and 110
//   v: across the field, 0 at the sideline nearest the reader, 1 at the far one
//   z: yards off the ground

/** The far sideline's length on screen beside the near one's: how steep the perspective is. */
const FAR = 0.82;
/** Above the far sideline: room for the offense's tag, and for a high throw. */
const SKY = 25;
/** Below the near sideline: the turf's thickness and its shadow. */
const LIP = 11;
/** The ground's height for a width, and its bounds on a narrow phone and a wide screen. */
const DEPTH = 0.3;
const DEPTH_MIN = 92;
const DEPTH_MAX = 150;
/** Heights are seen at an angle, so a yard up is drawn a little shorter than a yard along. */
const RISE = 0.9;

export type Pt = [x: number, y: number];

export interface FieldView {
  w: number;
  h: number;
  /** The screen heights of the far and near sidelines. */
  far: number;
  near: number;
  /** A yard's width on the near sideline, px. */
  yard: number;
  pt(x: number, v: number, z?: number): Pt;
  /** How big things look at a depth, 1 at the near sideline. */
  scale(v: number): number;
  /** The unit direction a yard line runs at (x, v), pointing away from the reader: paint on the grass leans with it. */
  away(x: number, v: number): Pt;
}

export function fieldView(w: number): FieldView {
  const far = SKY;
  const near = far + Math.round(Math.min(DEPTH_MAX, Math.max(DEPTH_MIN, w * DEPTH)));
  // Every yard line meets at one point above the middle of the picture.
  const horizon = (far - FAR * near) / (1 - FAR);
  const yard = (w / 2 - 4) / 61.2; // half the field, its end zone, and the painted border
  const scale = (v: number) => 1 / (1 + v * (1 / FAR - 1));
  const pt = (x: number, v: number, z = 0): Pt => {
    const s = scale(v);
    return [w / 2 + (x - 50) * yard * s, horizon + (near - horizon) * s - z * yard * s * RISE];
  };
  const away = (x: number, v: number): Pt => {
    const [px, py] = pt(x, v);
    const d = Math.hypot(w / 2 - px, horizon - py);
    return [(w / 2 - px) / d, (horizon - py) / d];
  };
  return { w, h: near + LIP, far, near, yard, pt, scale, away };
}

const n = (x: number) => x.toFixed(1);
const at = ([x, y]: Pt) => `${n(x)},${n(y)}`;

/** The patch of ground between two yard lines and two depths, as an SVG path. */
export function patch(f: FieldView, x0: number, x1: number, v0 = 0, v1 = 1): string {
  return `M${at(f.pt(x0, v0))}L${at(f.pt(x1, v0))}L${at(f.pt(x1, v1))}L${at(f.pt(x0, v1))}Z`;
}

/** A yard line, or the part of one between two depths. */
export function yardLine(f: FieldView, x: number, v0 = 0, v1 = 1): string {
  return `M${at(f.pt(x, v0))}L${at(f.pt(x, v1))}`;
}

/** A straight run along the ground from one yard line to another at depth `v`. */
export function run(f: FieldView, x0: number, x1: number, v: number): string {
  return `M${at(f.pt(x0, v))}L${at(f.pt(x1, v))}`;
}

/** How high a throw flies at its top, in yards: longer throws higher, within what the picture has room for. */
export const throwHeight = (yards: number): number => Math.min(15, Math.max(4, Math.abs(yards) * 0.3));

/** A ball's flight from one yard line to another at depth `v`: `top` yards up halfway, `end` yards up as it arrives. */
export function flight(f: FieldView, x0: number, x1: number, v: number, top: number, end = 0): string {
  const a = f.pt(x0, v);
  const b = f.pt(x1, v, end);
  const m = f.pt((x0 + x1) / 2, v, top);
  // The curve's middle is half its control point and a quarter of each end, so this is the one that passes through m.
  return `M${at(a)}Q${at([2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2])} ${at(b)}`;
}

/** The matrix that lays text on the grass at (x, v), read from the near sideline and leaning with its yard line. */
export function paint(f: FieldView, x: number, v: number, turned = false): string {
  const [px, py] = f.pt(x, v);
  const [ux, uy] = f.away(x, v);
  const s = f.scale(v) * (turned ? -1 : 1);
  return `matrix(${s.toFixed(3)} 0 ${((s * ux) / uy).toFixed(3)} ${s.toFixed(3)} ${n(px)} ${n(py)})`;
}

/** The matrix for a word painted along an end zone: up the left one, down the right one. */
export function paintAlong(f: FieldView, x: number, up: boolean): string {
  const [px, py] = f.pt(x, 0.5);
  const [ux, uy] = f.away(x, 0.5);
  const k = up ? 1 : -1;
  return `matrix(${(k * ux).toFixed(3)} ${(k * uy).toFixed(3)} ${k} 0 ${n(px)} ${n(py)})`;
}
