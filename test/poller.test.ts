// The polling engine under fake timers: every path that could leave a live game page stuck or hammering ESPN.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Poller, RetryAfterError, STALE_MS, type PollerDeps } from '../src/hooks/poller';
import { checkSummary } from '../src/espn/api';

let hidden = false;
const deps: PollerDeps = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  hidden: () => hidden,
  saveData: () => false,
};

interface Rec {
  data: unknown[];
  errors: string[];
  calls: number[]; // fake-clock time of each fetch
}

function setup<T>(answers: (() => Promise<T>)[], nextIn: (d: T) => number | null) {
  const rec: Rec = { data: [], errors: [], calls: [] };
  let i = 0;
  const p = new Poller<T>(
    {
      fetcher: () => {
        rec.calls.push(Date.now());
        const a = answers[Math.min(i++, answers.length - 1)];
        return a();
      },
      nextIn,
      onData: (d) => rec.data.push(d),
      onError: (m) => rec.errors.push(m),
      onPolling: () => {},
      timeoutMs: 10_000,
    },
    deps,
  );
  return { p, rec };
}

const never = () => new Promise<never>(() => {});
const ok = <T,>(v: T) => () => Promise.resolve(v);
const fail = (e: Error) => () => Promise.reject(e);

beforeEach(() => {
  hidden = false;
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Poller', () => {
  it('recovers from a request that never answers', async () => {
    const { p, rec } = setup([never, ok('live')], () => 15_000);
    p.start();
    await vi.advanceTimersByTimeAsync(10_000); // the timeout fires
    expect(rec.errors[0]).toMatch(/too long/);
    await vi.advanceTimersByTimeAsync(15_000); // first backoff step
    expect(rec.calls).toEqual([0, 25_000]);
    expect(rec.data).toEqual(['live']);
    p.stop();
  });

  it('refresh abandons a hung request instead of waiting on it', async () => {
    const { p, rec } = setup([never, ok('fresh')], () => 15_000);
    p.start();
    await vi.advanceTimersByTimeAsync(2_000);
    p.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.calls).toEqual([0, 2_000]);
    expect(rec.data).toEqual(['fresh']);
    // The abandoned request's timeout must not report an error later.
    await vi.advanceTimersByTimeAsync(20_000);
    expect(rec.errors).toEqual([]);
    p.stop();
  });

  it('never retries an error faster than the normal schedule', async () => {
    // Idle cadence is 5 minutes; a failure must not turn that into 15-second retries.
    const { p, rec } = setup([ok('pre'), fail(new Error('500')), ok('pre')], () => 300_000);
    p.start();
    await vi.advanceTimersByTimeAsync(300_000); // second call fails
    await vi.advanceTimersByTimeAsync(299_000);
    expect(rec.calls).toEqual([0, 300_000]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(rec.calls).toEqual([0, 300_000, 600_000]);
    p.stop();
  });

  it('backs off further on repeated errors', async () => {
    const { p, rec } = setup([fail(new Error('bad')), fail(new Error('bad')), fail(new Error('bad')), ok('x')], () => 15_000);
    p.start();
    await vi.advanceTimersByTimeAsync(15_000 + 30_000 + 60_000);
    expect(rec.calls).toEqual([0, 15_000, 45_000, 105_000]);
    p.stop();
  });

  it("waits as long as the server's Retry-After asks", async () => {
    const { p, rec } = setup([fail(new RetryAfterError('slow down', 120_000)), ok('x')], () => 15_000);
    p.start();
    await vi.advanceTimersByTimeAsync(119_000);
    expect(rec.calls).toEqual([0]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(rec.calls).toEqual([0, 120_000]);
    p.stop();
  });

  it("a manual refresh doesn't jump the server's Retry-After", async () => {
    const { p, rec } = setup([fail(new RetryAfterError('slow down', 120_000)), ok('x')], () => 15_000);
    p.start();
    await vi.advanceTimersByTimeAsync(30_000);
    p.refresh(); // tapped during the cooldown
    await vi.advanceTimersByTimeAsync(89_000);
    expect(rec.calls).toEqual([0]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(rec.calls).toEqual([0, 120_000]);
    p.stop();
  });

  it('a returning tab resumes from when the wait started, not from when the request started', async () => {
    // The request hangs 9 s before ESPN says "wait 120 s", so the earliest next try is 129 s.
    const slow429 = () =>
      new Promise<never>((_, reject) => setTimeout(() => reject(new RetryAfterError('slow down', 120_000)), 9_000));
    const { p, rec } = setup([slow429, ok('x')], () => 15_000);
    p.start();
    await vi.advanceTimersByTimeAsync(10_000);
    hidden = true;
    p.visibilityChanged();
    await vi.advanceTimersByTimeAsync(115_000); // 125 s: past 120 s from the request's start
    hidden = false;
    p.visibilityChanged();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(rec.calls).toEqual([0]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(rec.calls).toEqual([0, 129_000]);
    p.stop();
  });

  it('caps a Retry-After at an hour and says when it will try again', async () => {
    const at: (number | null)[] = [];
    const p = new Poller<string>(
      {
        fetcher: () => Promise.reject(new RetryAfterError('slow down', 30 * 86_400_000)),
        nextIn: () => 15_000,
        onData: () => {},
        onError: (_, retryAt) => at.push(retryAt),
        onPolling: () => {},
      },
      deps,
    );
    p.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(at).toEqual([3_600_000]);
    p.stop();
  });

  it('follows whatever schedule the data asks for, and stops when it says so', async () => {
    const states = ['pre', 'pre', 'in', 'in', 'post'];
    const { p, rec } = setup(
      states.map((s) => ok(s)),
      (s) => (s === 'pre' ? 60_000 : s === 'in' ? 15_000 : null),
    );
    p.start();
    await vi.advanceTimersByTimeAsync(60_000 + 60_000 + 15_000 + 15_000 + 600_000);
    expect(rec.data).toEqual(states);
    expect(rec.calls).toEqual([0, 60_000, 120_000, 135_000, 150_000]); // nothing after the final
    p.stop();
  });

  it('keeps the last good data when an answer comes back malformed', async () => {
    const good = {
      header: {
        id: '1',
        competitions: [
          {
            id: '1',
            date: '2026-10-20T00:15Z',
            status: { type: { name: 'STATUS_IN_PROGRESS', state: 'in', completed: false } },
            competitors: [
              { id: 'h', homeAway: 'home', team: { id: 'h', abbreviation: 'HOM', displayName: 'Home' } },
              { id: 'a', homeAway: 'away', team: { id: 'a', abbreviation: 'AWY', displayName: 'Away' } },
            ],
          },
        ],
      },
    };
    const bad = { header: { competitions: [] } };
    const { p, rec } = setup([async () => checkSummary(good), async () => checkSummary(bad)], () => 15_000);
    p.start();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(rec.data).toHaveLength(1); // the malformed answer never reached onData
    expect(rec.errors[0]).toMatch(/can't read/);
    p.stop();
  });

  it('a stopped poller asks once when the tab comes back to an old answer, and not to a new one', async () => {
    const { p, rec } = setup([ok('finals')], () => null); // a week of finals: one fetch, then nothing
    const awayFor = async (ms: number) => {
      hidden = true;
      p.visibilityChanged();
      await vi.advanceTimersByTimeAsync(ms);
      hidden = false;
      p.visibilityChanged();
      await vi.advanceTimersByTimeAsync(0);
    };
    p.start();
    await vi.advanceTimersByTimeAsync(0);
    await awayFor(STALE_MS - 1);
    expect(rec.calls).toEqual([0]);
    await awayFor(4 * 86_400_000);
    expect(rec.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(STALE_MS);
    expect(rec.calls).toHaveLength(2); // and still doesn't poll
    p.stop();
  });

  it("ESPN's wait holds for that fetch too", async () => {
    const { p, rec } = setup<string>([ok('finals'), fail(new RetryAfterError('slow down', 600_000)), ok('x')], () => null);
    p.start();
    await vi.advanceTimersByTimeAsync(STALE_MS);
    p.visibilityChanged();
    await vi.advanceTimersByTimeAsync(1_000);
    p.visibilityChanged();
    await vi.advanceTimersByTimeAsync(598_000);
    expect(rec.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(rec.calls).toEqual([0, STALE_MS, STALE_MS + 600_000]);
    p.stop();
  });

  describe('the network coming back', () => {
    const lost = fail(new Error("Couldn't reach ESPN (offline?)"));
    const gone = [ok('a'), lost, lost, lost, lost, lost];

    it('tries at once after failures, however long the wait had grown, and a failure then starts the waits over', async () => {
      const { p, rec } = setup<string>([...gone, lost, ok('b')], () => 15_000);
      p.start();
      await vi.advanceTimersByTimeAsync(300_000); // tries at 15, 30, 60, 120 and 240 s; the next is due at 540 s
      expect(rec.calls).toEqual([0, 15_000, 30_000, 60_000, 120_000, 240_000]);
      p.online(); // the radio isn't quite ready
      await vi.advanceTimersByTimeAsync(15_000);
      expect(rec.calls.slice(6)).toEqual([300_000, 315_000]);
      expect(rec.data).toEqual(['a', 'b']);
      p.stop();
    });

    it('leaves a poller that was doing fine on its schedule', async () => {
      const { p, rec } = setup([ok('a')], () => 15_000);
      p.start();
      await vi.advanceTimersByTimeAsync(5_000);
      p.online();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(rec.calls).toEqual([0, 15_000]);
      p.stop();
    });

    it("doesn't jump ESPN's wait, and a hidden tab waits for its reader", async () => {
      const { p, rec } = setup<string>([fail(new RetryAfterError('slow down', 120_000)), lost, ok('x')], () => 15_000);
      p.start();
      await vi.advanceTimersByTimeAsync(10_000);
      p.online();
      await vi.advanceTimersByTimeAsync(110_000);
      expect(rec.calls).toEqual([0, 120_000]);
      hidden = true;
      p.visibilityChanged();
      p.online();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(rec.calls).toHaveLength(2);
      hidden = false;
      p.visibilityChanged();
      await vi.advanceTimersByTimeAsync(0);
      expect(rec.calls).toEqual([0, 120_000, 123_000]);
      p.stop();
    });
  });

  it("doesn't poll while the tab is hidden, and catches up when it's back", async () => {
    const { p, rec } = setup([ok('a'), ok('b')], () => 15_000);
    p.start();
    await vi.advanceTimersByTimeAsync(1_000);
    hidden = true;
    p.visibilityChanged();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(rec.calls).toEqual([0]);
    hidden = false;
    p.visibilityChanged(); // overdue, so it fetches right away
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.calls).toEqual([0, 61_000]);
    p.stop();
  });
});
