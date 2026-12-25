// A game whose kickoff time ESPN hasn't set (`timeValid` false, as in week 18 before the league picks its slots): its
// `date` is a placeholder, so no tile, game page or sort order may use it.
import { describe, expect, it, vi } from 'vitest';
import { byKickoff, GameCard } from '../src/components/Scoreboard';
import { buildGame } from '../src/espn/model';
import { kickoffText } from '../src/format';
import type { EspnCompetition, EspnEvent, EspnSummary } from '../src/espn/types';

// The scoreboard's route and look read the page as they load; this is the little of a page they ask for.
vi.hoisted(() => {
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('document', { documentElement: { dataset: {} }, querySelector: () => ({ setAttribute: () => {} }) });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#000' }));
});

const DATE = '2027-01-10T18:00Z';
const NOT_SET = 'Time not set';

const comp = (date: string, timeValid?: boolean): EspnCompetition => ({
  id: '9',
  date,
  timeValid,
  status: { type: { state: 'pre', name: 'STATUS_SCHEDULED', completed: false } },
  competitors: [
    { id: 'h', homeAway: 'home', team: { id: 'h', abbreviation: 'HOM', displayName: 'Home' } },
    { id: 'a', homeAway: 'away', team: { id: 'a', abbreviation: 'AWY', displayName: 'Away' } },
  ],
});

const event = (id: string, date: string, timeValid?: boolean): EspnEvent => {
  const c = comp(date, timeValid);
  return { id, date, name: '', shortName: '', status: c.status, competitions: [c] };
};

const summary = (timeValid?: boolean, headerValid?: boolean): EspnSummary => ({
  header: { id: '9', timeValid: headerValid, competitions: [comp(DATE, timeValid)] },
});

/** The tile's status line, read off its markup (GameCard has no hooks, so it runs without a page). */
function tileStatus(e: EspnEvent): string {
  const find = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(find).find((x) => x != null);
    const p = (n as { props?: { class?: string; children?: unknown } } | null)?.props;
    if (!p) return undefined;
    return p.class === 'sb-status' ? p.children : find(p.children);
  };
  return [find(GameCard({ e }))].flat().filter((x) => typeof x === 'string').join('');
}

describe('a kickoff time ESPN has not set', () => {
  it('reads "Time not set" on the tile, with no day', () => {
    expect(tileStatus(event('1', DATE, false))).toBe(NOT_SET);
  });

  it('reads "Time not set" at the top of the game page, whichever flag ESPN sets', () => {
    expect(buildGame(summary(false)).clockText).toBe(NOT_SET);
    expect(buildGame(summary(undefined, false)).clockText).toBe(NOT_SET);
  });

  it('a set time, or no flag at all, still shows the day and time', () => {
    for (const valid of [true, undefined]) {
      expect(tileStatus(event('1', DATE, valid))).toBe(kickoffText(DATE));
      expect(buildGame(summary(valid, valid)).clockText).toBe(kickoffText(DATE));
    }
    expect(kickoffText(DATE)).toMatch(/\d/);
  });

  it('sorts after every game with a time, in ESPN’s order, in both directions', () => {
    const games = [
      event('tbd1', '2027-01-09T05:00Z', false),
      event('late', '2027-01-11T01:15Z', true),
      event('tbd2', '2027-01-08T05:00Z', false),
      event('early', '2027-01-09T21:30Z'),
    ];
    expect(byKickoff(games).map((e) => e.id)).toEqual(['early', 'late', 'tbd1', 'tbd2']);
    expect(byKickoff(games, true).map((e) => e.id)).toEqual(['late', 'early', 'tbd1', 'tbd2']);
  });
});
