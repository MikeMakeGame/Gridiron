// Moving between the scoreboard, a game and a team's page, against a small stand-in for the browser's history: where
// Back lands, and that a team's link opens on its own.
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Entry {
  hash: string;
  state: Record<string, unknown> | null;
}

/** A tab's history, enough of it for the router: push, replace, back. */
function browser(hash = '') {
  const entries: Entry[] = [{ hash, state: null }];
  let at = 0;
  const on: Record<string, ((e: { state: unknown }) => void)[]> = {};
  const page = { scrollY: 0, tall: 5000 };
  const history = {
    get state() {
      return entries[at].state;
    },
    pushState(state: Entry['state'], _: string, url: string) {
      entries.splice(at + 1, Infinity, { hash: url, state });
      at++;
    },
    replaceState(state: Entry['state'], _: string, url?: string) {
      entries[at] = { hash: url ?? entries[at].hash, state };
    },
    back() {
      if (at === 0) return;
      at--;
      on.popstate?.forEach((f) => f({ state: entries[at].state }));
    },
  };
  vi.stubGlobal('location', {
    get hash() {
      return entries[at].hash;
    },
  });
  vi.stubGlobal('history', history);
  vi.stubGlobal('document', { documentElement: { get scrollHeight() { return page.tall; } } });
  vi.stubGlobal('window', {
    innerHeight: 800,
    get scrollY() {
      return page.scrollY;
    },
    scrollTo: (_: number, y: number) => {
      page.scrollY = y;
    },
    addEventListener: (k: string, f: (e: { state: unknown }) => void) => (on[k] ??= []).push(f),
    removeEventListener: (k: string, f: unknown) => (on[k] = (on[k] ?? []).filter((x) => x !== f)),
    setInterval: (f: () => void, ms: number) => setInterval(f, ms),
    clearInterval: (t: ReturnType<typeof setInterval>) => clearInterval(t),
  });
  return { page, hashes: () => entries.map((e) => e.hash), here: () => entries[at].hash, back: () => history.back() };
}

const router = () => import('../src/route');

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

describe('a team’s page', () => {
  it('goes back to the game’s tab it was opened from', async () => {
    const b = browser('#/g/401873142/stats');
    const r = await router();
    r.goTeam('DEN');
    expect(b.here()).toBe('#/t/den');
    r.leaveTeam();
    expect(b.here()).toBe('#/g/401873142/stats');
  });

  it('goes back to a browsed week, at the tile it was scrolled to, once the week has loaded', async () => {
    const b = browser('#/w/2026-2-12');
    const r = await router();
    b.page.scrollY = 900;
    r.goTeam('PIT');
    expect(b.page.scrollY).toBe(0);
    b.page.tall = 800; // the week is loading again: nothing to scroll yet
    r.leaveTeam();
    vi.advanceTimersByTime(500);
    expect(b.page.scrollY).toBe(0);
    b.page.tall = 3000;
    vi.advanceTimersByTime(500);
    expect([b.here(), b.page.scrollY]).toEqual(['#/w/2026-2-12', 900]);
    expect(r.boardHref()).toBe('#/w/2026-2-12');
  });

  it('steps through a division in place, so one Back leaves', async () => {
    const b = browser('#/');
    const r = await router();
    r.goTeam('DEN');
    r.goTeam('KC', true);
    r.goTeam('LV', true);
    expect(b.hashes()).toEqual(['#/', '#/t/lv']);
    r.leaveTeam();
    expect(b.here()).toBe('#/');
  });

  it('opens a game and comes back to the team', async () => {
    const b = browser('#/');
    const r = await router();
    r.goTeam('DEN');
    r.go('401873041');
    expect(b.here()).toBe('#/g/401873041');
    b.back();
    expect(b.here()).toBe('#/t/den');
    r.leaveTeam();
    expect(b.here()).toBe('#/');
  });

  it('opened from its own link, goes back to the scoreboard', async () => {
    const b = browser('#/t/den');
    const r = await router();
    r.goTeam('KC', true); // still its own link: nothing of ours behind it
    r.leaveTeam();
    expect(b.here()).toBe('#/');
  });
});
