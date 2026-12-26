// A sideways flick of the thumb, anywhere on the page that doesn't use sideways movement itself: on a game page it
// steps to the next or the previous tab.
// Touch only; it listens and never blocks, so the page scrolls as before.
import { useEffect, useRef } from 'preact/hooks';
import { SWIPE_EDGE_PX, SWIPE_MAX_MS, SWIPE_MIN_PX, SWIPE_SLOPE } from '../tuning';

/** Which way a finished touch flicked: 1 for leftward (on to the next thing), -1 for rightward (back), 0 for anything
 *  else: too short, too slow, or too steep to have been meant sideways (a scroll that drifted). */
export function swipeDir(dx: number, dy: number, ms: number): 1 | -1 | 0 {
  if (ms > SWIPE_MAX_MS || Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < SWIPE_SLOPE * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

// Things a finger drags sideways for their own reasons: the chart with its rails and its overview strip (reads plays,
// moves the zoom window), the rows of chips, sliders, the docked reaction player and the bottom bar, a replay's slider
// included.
const OWN_SIDEWAYS = '.wpchart-wrap, .chips, .pos-tabs, input, .react-panel, .dock';

/** True when the touch began on something that moves sideways itself: one of the above, or anything that scrolls
 *  sideways. */
function ownsSideways(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
    if (el.matches(OWN_SIDEWAYS)) return true;
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

export function useSwipe(onSwipe: (dir: 1 | -1) => void): void {
  const ref = useRef(onSwipe);
  ref.current = onSwipe;
  useEffect(() => {
    let start: { x: number; y: number; t: number } | null = null;
    const onStart = (e: TouchEvent) => {
      // A second finger makes it a pinch, which is never a swipe, and on a page zoomed by one a finger moves sideways to
      // read; a touch that starts at the screen's edge belongs to the browser (its own back and forward gesture).
      const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
      const x = e.touches[0]?.clientX ?? 0;
      const atEdge = x < SWIPE_EDGE_PX || x > window.innerWidth - SWIPE_EDGE_PX;
      start = e.touches.length === 1 && !zoomed && !atEdge && !ownsSideways(e.target) ? { x, y: e.touches[0].clientY, t: e.timeStamp } : null;
    };
    const onEnd = (e: TouchEvent) => {
      const s = start;
      start = null;
      const t = e.changedTouches[0];
      if (!s || !t || e.touches.length) return;
      const dir = swipeDir(t.clientX - s.x, t.clientY - s.y, e.timeStamp - s.t);
      if (dir) ref.current(dir);
    };
    const onCancel = () => {
      start = null;
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onCancel);
    };
  }, []);
}
