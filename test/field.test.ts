// The field's perspective (src/field/view): deep, but still exact. And which finished plays it may draw.
import { describe, expect, it } from 'vitest';
import { drawable, howMoved } from '../src/components/Field';
import type { Play } from '../src/espn/model';
import { fieldView, flight, throwHeight } from '../src/field/view';

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe.each([320, 390, 560])('the field at %i px', (w) => {
  const f = fieldView(w);

  it('stays inside its picture, end zones and all', () => {
    for (const x of [-10, 110]) {
      for (const v of [0, 1]) {
        const [px, py] = f.pt(x, v);
        expect(px).toBeGreaterThanOrEqual(0);
        expect(px).toBeLessThanOrEqual(w);
        expect(py).toBeGreaterThanOrEqual(0);
        expect(py).toBeLessThanOrEqual(f.h);
      }
    }
  });

  it('gives every yard the same width at one depth, and less of it farther away', () => {
    for (const v of [0, 0.5, 1]) {
      const yard = f.pt(1, v)[0] - f.pt(0, v)[0];
      for (const x of [17, 41, 63, 99]) close(f.pt(x + 1, v)[0] - f.pt(x, v)[0], yard);
      expect(yard).toBeLessThanOrEqual(f.yard + 1e-9);
    }
    expect(f.pt(100, 1)[0] - f.pt(0, 1)[0]).toBeLessThan(f.pt(100, 0)[0] - f.pt(0, 0)[0]);
  });

  it('keeps a yard line straight from sideline to sideline', () => {
    for (const x of [0, 20, 38, 50, 91]) {
      const [ax, ay] = f.pt(x, 0);
      const [bx, by] = f.pt(x, 1);
      const [mx, my] = f.pt(x, 0.37);
      close((mx - ax) * (by - ay), (bx - ax) * (my - ay));
    }
  });

  it('puts midfield in the middle and mirrors the two halves', () => {
    close(f.pt(50, 0.4)[0], w / 2);
    close(f.pt(20, 0.4)[0] + f.pt(80, 0.4)[0], w);
  });
});

describe('a throw', () => {
  const f = fieldView(390);
  /** Halfway along the curve an SVG "M a Q c b" path draws. */
  const middle = (d: string) => {
    const [ax, ay, cx, cy, bx, by] = d.match(/-?[\d.]+/g)!.map(Number);
    return [(ax + 2 * cx + bx) / 4, (ay + 2 * cy + by) / 4];
  };

  it('starts and ends on its yard lines and peaks at its height in between', () => {
    const d = flight(f, 30, 60, 0.5, 9);
    const n = d.match(/-?[\d.]+/g)!.map(Number);
    expect(Math.abs(n[0] - f.pt(30, 0.5)[0])).toBeLessThan(0.1);
    expect(Math.abs(n[4] - f.pt(60, 0.5)[0])).toBeLessThan(0.1);
    const [mx, my] = middle(d);
    expect(Math.abs(mx - f.pt(45, 0.5)[0])).toBeLessThan(0.1);
    expect(Math.abs(my - f.pt(45, 0.5, 9)[1])).toBeLessThan(0.1);
  });

  it('flies higher the longer it is, up to a limit, and never leaves the picture', () => {
    expect(throwHeight(8)).toBeLessThan(throwHeight(30));
    expect(throwHeight(-30)).toBe(throwHeight(30));
    expect(f.pt(50, 0.5, throwHeight(99))[1]).toBeGreaterThan(0);
  });
});

describe('a finished play', () => {
  const play = (p: Partial<Play>): Play => ({ kind: 'pass', down: 2, yards: 46, noPlay: false, turnover: false, scoring: true, text: '', ...p }) as Play;

  it('draws a completion, a run and a good field goal', () => {
    expect(drawable(play({}))).toBe(true);
    expect(drawable(play({ kind: 'rush', yards: -4, scoring: false }))).toBe(true);
    expect(drawable(play({ kind: 'fg', yards: 0 }))).toBe(true);
  });

  it('keeps a sack and a scramble on the ground, though ESPN files them under passes', () => {
    expect(howMoved(play({ text: 'Q.Testman pass deep middle to W.Wideout for 46 yards, TOUCHDOWN.' }))).toBe('pass');
    expect(howMoved(play({ text: '(Shotgun) Q.Testman sacked at AWY 30 for -6 yards (D.Rusher).', yards: -6 }))).toBe('run');
    expect(howMoved(play({ text: '(Shotgun) Q.Testman scrambles left end to HOM 40 for 12 yards.', yards: 12 }))).toBe('run');
    expect(howMoved(play({ kind: 'rush' }))).toBe('run');
    expect(howMoved(play({ kind: 'fg' }))).toBe('kick');
  });

  it('leaves alone what ESPN gives no single path for', () => {
    expect(drawable(play({ turnover: true }))).toBe(false); // an interception and its return
    expect(drawable(play({ noPlay: true }))).toBe(false);
    expect(drawable(play({ yards: 0 }))).toBe(false); // an incompletion
    expect(drawable(play({ kind: 'fg', scoring: false }))).toBe(false);
    expect(drawable(play({ kind: 'kick' }))).toBe(false); // a return
  });
});
