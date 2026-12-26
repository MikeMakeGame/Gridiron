// The tab swipe's one decision (src/hooks/useSwipe `swipeDir`): which touches count as a sideways flick.
import { describe, expect, it } from 'vitest';
import { swipeDir } from '../src/hooks/useSwipe';
import { SWIPE_MAX_MS, SWIPE_MIN_PX, SWIPE_SLOPE } from '../src/tuning';

describe('a sideways flick', () => {
  it('leftward goes on to the next tab, rightward back to the one before', () => {
    expect(swipeDir(-120, 6, 180)).toBe(1);
    expect(swipeDir(120, -6, 180)).toBe(-1);
  });

  it('a short one is a tap that slipped', () => {
    expect(swipeDir(-(SWIPE_MIN_PX - 1), 0, 100)).toBe(0);
    expect(swipeDir(-SWIPE_MIN_PX, 0, 100)).toBe(1);
  });

  it('a slow one is a thumb resting on the page', () => {
    expect(swipeDir(-200, 0, SWIPE_MAX_MS + 1)).toBe(0);
    expect(swipeDir(-200, 0, SWIPE_MAX_MS)).toBe(1);
  });

  it('a scroll that drifts sideways stays a scroll', () => {
    expect(swipeDir(-100, 300, 200)).toBe(0);
    expect(swipeDir(-100, 100 / SWIPE_SLOPE + 1, 200)).toBe(0);
    expect(swipeDir(-100, 100 / SWIPE_SLOPE - 1, 200)).toBe(1);
  });
});
