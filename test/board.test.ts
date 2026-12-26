// The scoreboard's layout rules: upcoming games sit under the day they kick off, and a tile under a day heading says
// only its time.
import { describe, expect, it, vi } from 'vitest';
import { byDay, GameCard } from '../src/components/Scoreboard';
import { dayTitle, kickoffClock, kickoffText } from '../src/format';
import type { EspnCompetition, EspnEvent } from '../src/espn/types';

// The scoreboard's route and look read the page as they load; this is the little of a page they ask for.
vi.hoisted(() => {
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('document', { documentElement: { dataset: {} }, querySelector: () => ({ setAttribute: () => {} }) });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#000' }));
});

// Local times, so the days hold in any time zone the tests run in.
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).toISOString();
const NOW = new Date(2026, 11, 26, 9, 0);

const event = (id: string, date: string, timeValid = true): EspnEvent => {
  const c: EspnCompetition = {
    id,
    date,
    timeValid,
    status: { type: { state: 'pre', name: 'STATUS_SCHEDULED', completed: false } },
    competitors: [
      { id: 'h', homeAway: 'home', team: { id: 'h', abbreviation: 'HOM', displayName: 'Home', color: '112233', alternateColor: 'aabbcc' } },
      { id: 'a', homeAway: 'away', team: { id: 'a', abbreviation: 'AWY', displayName: 'Away', color: '882233', alternateColor: 'ddeeff' } },
    ],
  };
  return { id, date, name: '', shortName: '', status: c.status, competitions: [c] };
};

/** Every string in a tile's markup (GameCard has no hooks, so it runs without a page). */
const texts = (n: unknown): string[] => {
  if (typeof n === 'string') return [n];
  if (Array.isArray(n)) return n.flatMap(texts);
  return texts((n as { props?: { children?: unknown } } | null)?.props?.children ?? []);
};

describe('the week by day', () => {
  it('names today and tomorrow, and every other day by its weekday', () => {
    expect(dayTitle(at(26, 13), NOW)).toMatch(/^Today · /);
    expect(dayTitle(at(27, 1), NOW)).toMatch(/^Tomorrow · /);
    const monday = dayTitle(at(28, 17), NOW);
    expect(monday).not.toMatch(/^(Today|Tomorrow)/);
    expect(monday).toMatch(/28/);
  });

  it('puts each game under its day in kickoff order, games with no time last under their own heading', () => {
    const days = byDay([event('tbd', at(26, 5), false), event('mon', at(28, 17)), event('sun2', at(27, 13)), event('sat', at(26, 13)), event('sun1', at(27, 10))], NOW);
    expect(days.map((d) => d.games.map((e) => e.id))).toEqual([['sat'], ['sun1', 'sun2'], ['mon'], ['tbd']]);
    expect(days[3].title).toBe('Upcoming');
  });

  it('a tile under a day heading gives the time alone; on its own it gives the day too', () => {
    const e = event('sun', at(27, 10));
    expect(texts(GameCard({ e, underDay: true }))).toContain(kickoffClock(e.date));
    expect(texts(GameCard({ e }))).toContain(kickoffText(e.date));
    expect(kickoffClock(e.date, false)).toBe('Time not set');
  });
});
