// The zoomable timeline's arithmetic (src/timeline/zoom): the window's scale, pinch, the overview strip's brush, and an
// overtime game's last play staying on the chart.
import { describe, expect, it } from 'vitest';
import { buildGame } from '../src/espn/model';
import type { EspnSummary } from '../src/espn/types';
import { brushDrag, brushMode, clampWin, fullWin, isFullWin, pinchWin, toSec, toX, zoomAround } from '../src/timeline/zoom';
import { ZOOM_MIN_SPAN_SEC } from '../src/tuning';

const SPAN = 3600;
const PX = 360;

describe('the window’s scale', () => {
  it('the whole game maps 0..span onto 0..width, and back', () => {
    const w = fullWin(SPAN);
    expect(toX(0, w, PX)).toBe(0);
    expect(toX(SPAN, w, PX)).toBe(PX);
    expect(toX(900, w, PX)).toBe(90);
    expect(toSec(90, w, PX)).toBe(900);
    expect(isFullWin(w, SPAN)).toBe(true);
  });

  it('a window maps its own seconds onto the width; plays outside it fall off either side', () => {
    const w = { s0: 900, s1: 1800 };
    expect(toX(900, w, PX)).toBe(0);
    expect(toX(1800, w, PX)).toBe(PX);
    expect(toX(1350, w, PX)).toBe(180);
    expect(toX(0, w, PX)).toBeLessThan(0);
    expect(toSec(PX / 4, w, PX)).toBe(1125);
    expect(isFullWin(w, SPAN)).toBe(false);
  });

  it('a window stays inside the game, no narrower than the minimum and no wider than the game', () => {
    expect(clampWin({ s0: -300, s1: 600 }, SPAN)).toEqual({ s0: 0, s1: 900 });
    expect(clampWin({ s0: 3300, s1: 3900 }, SPAN)).toEqual({ s0: 3000, s1: 3600 });
    expect(clampWin({ s0: 1000, s1: 1010 }, SPAN)).toEqual({ s0: 1000, s1: 1000 + ZOOM_MIN_SPAN_SEC });
    expect(clampWin({ s0: -10, s1: 9999 }, SPAN)).toEqual({ s0: 0, s1: SPAN });
    expect(clampWin({ s0: 50, s1: 60 }, 90)).toEqual({ s0: 0, s1: 90 }); // a game shorter than the minimum: the whole game
  });
});

describe('zooming', () => {
  it('zooming keeps the second under the pointer where it was', () => {
    const w = zoomAround(fullWin(SPAN), 900, 4, SPAN);
    expect(w.s1 - w.s0).toBe(900);
    expect(toX(900, w, PX)).toBeCloseTo(toX(900, fullWin(SPAN), PX));
    // and back out to the whole game, never past it
    expect(zoomAround(w, 900, 1 / 100, SPAN)).toEqual(fullWin(SPAN));
    expect(zoomAround(fullWin(SPAN), 1800, 1000, SPAN).s1 - zoomAround(fullWin(SPAN), 1800, 1000, SPAN).s0).toBe(ZOOM_MIN_SPAN_SEC);
  });

  it('pinch: fingers twice as far apart halve the window, and the second under their midpoint follows it', () => {
    const start = fullWin(SPAN);
    const w = pinchWin(start, 140, 220, 100, 260, PX, SPAN);
    expect(w.s1 - w.s0).toBeCloseTo(1800);
    expect(toSec(180, w, PX)).toBeCloseTo(toSec(180, start, PX)); // the midpoint didn't move
    // the midpoint moving right drags the game along with it (a two-finger pan)
    const panned = pinchWin({ s0: 900, s1: 1800 }, 100, 200, 160, 260, PX, SPAN);
    expect(panned.s1 - panned.s0).toBeCloseTo(900);
    expect(toSec(210, panned, PX)).toBeCloseTo(toSec(150, { s0: 900, s1: 1800 }, PX));
    // fingers that touch never divide by zero
    expect(Number.isFinite(pinchWin(start, 100, 100, 100, 100, PX, SPAN).s0)).toBe(true);
  });
});

describe('the overview strip', () => {
  const w = { s0: 900, s1: 1800 }; // x 90..180 on a 360 px strip of the whole game

  it('a drag picks up an edge, the window, or jumps there', () => {
    expect(brushMode(91, w, PX, SPAN, 12)).toBe('start');
    expect(brushMode(178, w, PX, SPAN, 12)).toBe('end');
    expect(brushMode(135, w, PX, SPAN, 12)).toBe('move');
    expect(brushMode(300, w, PX, SPAN, 12)).toBe('jump');
    // a narrow window keeps a middle to move it by
    // (the narrowest window, two minutes, is 12 px here: 4 px edges and a 4 px middle)
    expect(brushMode(106, { s0: 1000, s1: 1000 + ZOOM_MIN_SPAN_SEC }, PX, SPAN, 12)).toBe('move');
    expect(brushMode(101, { s0: 1000, s1: 1000 + ZOOM_MIN_SPAN_SEC }, PX, SPAN, 12)).toBe('start');
  });

  it('moving, resizing and jumping, each kept inside the game', () => {
    expect(brushDrag(w, 'move', 135, 36, PX, SPAN)).toEqual({ s0: 1260, s1: 2160 });
    expect(brushDrag(w, 'move', 135, 1000, PX, SPAN)).toEqual({ s0: 2700, s1: 3600 });
    expect(brushDrag(w, 'start', 90, -45, PX, SPAN)).toEqual({ s0: 450, s1: 1800 });
    expect(brushDrag(w, 'start', 90, 500, PX, SPAN)).toEqual({ s0: 1800 - ZOOM_MIN_SPAN_SEC, s1: 1800 }); // never past the other edge
    expect(brushDrag(w, 'end', 180, 9999, PX, SPAN)).toEqual({ s0: 900, s1: SPAN });
    expect(brushDrag(w, 'jump', 300, 0, PX, SPAN)).toEqual({ s0: 2550, s1: 3450 }); // centred on the press
    expect(brushDrag(w, 'jump', 350, 0, PX, SPAN)).toEqual({ s0: 2700, s1: 3600 });
  });
});

describe('overtime stays on the chart', () => {
  it('a made-up overtime span: the last OT second lands on the right edge, not past it', () => {
    const span = 3600 + 600;
    expect(toX(span, fullWin(span), PX)).toBe(PX);
    expect(toX(4100, fullWin(span), PX)).toBeLessThan(PX);
  });

  // With the local ESPN cache: every cached game's plays sit inside its chart span, overtime games included.
  const CACHE = import.meta.glob('../.cache/espn/summary-*.json', { eager: true, import: 'default' }) as Record<string, EspnSummary>;
  const files = Object.keys(CACHE);
  it.skipIf(!files.length)('every cached game’s last play is inside its span (overtime games included)', () => {
    let ot = 0;
    for (const f of files) {
      const s = CACHE[f];
      let g;
      try {
        g = buildGame(s, {});
      } catch {
        continue; // not a summary this test can build (the other suites cover those)
      }
      if (g.period > 4) ot++;
      for (const p of g.plays) expect(toX(p.gameSec, fullWin(g.regulationSec), PX), `${f} play ${p.id}`).toBeLessThanOrEqual(PX);
    }
    console.info(`zoom: ${files.length} cached games checked, ${ot} with overtime`);
  });
});
