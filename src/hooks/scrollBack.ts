// Back lands where the page was scrolled to. Every page here loads its data after it opens, so when the browser puts
// the scroll back the page is still one line tall; this waits for it to grow, and gives way the moment the reader
// scrolls or taps.
const TRY_MS = 60;
const GIVE_UP_MS = 4000;
const TAKES_OVER = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

let stop: (() => void) | null = null;

/** Before another page opens over this one: note how far down this one is, in its own history entry. */
export function leaveMark(): void {
  stop?.();
  history.replaceState({ ...(history.state ?? {}), y: Math.round(window.scrollY) }, '');
}

/** After Back (or Forward): scroll to the entry's mark once the page is tall enough. */
export function comeBackTo(state: unknown): void {
  stop?.();
  const y = (state as { y?: unknown } | null)?.y;
  if (typeof y !== 'number' || y <= 0) return;
  const until = Date.now() + GIVE_UP_MS;
  const timer = window.setInterval(() => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    if (room >= y) window.scrollTo(0, y);
    // Past the deadline the page came back shorter than it was (fewer games on it): it stays at its top.
    if (room >= y || Date.now() > until) stop?.();
  }, TRY_MS);
  const halt = () => {
    window.clearInterval(timer);
    for (const e of TAKES_OVER) window.removeEventListener(e, halt);
    stop = null;
  };
  stop = halt;
  for (const e of TAKES_OVER) window.addEventListener(e, halt, { passive: true });
}
