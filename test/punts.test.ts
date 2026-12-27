// The Punts row of the team stats: from the box score live and after the final, from the plays in a replay, on
// hand-written plays in ESPN's format (invented names).
import { describe, expect, it } from 'vitest';
import { buildGame } from '../src/espn/model';
import type { EspnPlay, EspnSummary } from '../src/espn/types';
import { compareRows, edge, tally } from '../src/stats/teamstats';
import { puntAvg, puntsFromPlays } from '../src/stats/punts';

const HOME = '1';
const AWAY = '2';

const play = (i: number, type: string, text: string, off: string, endOff = off): EspnPlay => ({
  id: `p${i}`,
  type: { id: '0', text: type },
  text,
  homeScore: 0,
  awayScore: 0,
  period: { number: 1 },
  clock: { displayValue: `${14 - i}:00` },
  start: { down: 4, distance: 8, yardsToEndzone: 60, team: { id: off } },
  end: { down: 1, distance: 10, yardsToEndzone: 70, team: { id: endOff } },
});

const PLAYS = [
  play(1, 'Punt', 'P.Away punts 48 yards to HOM 20, Center-L.Snap, fair catch by R.Home.', AWAY, HOME),
  play(2, 'Punt', 'P.Home punts 40 yards to AWY 30, Center-S.Long, out of bounds.', HOME, AWAY),
  // A flag wiped it out and they kicked again: one punt.
  play(3, 'Penalty', 'P.Away punts 34 yards to HOM 30.PENALTY on HOM-R.Rough, Running Into the Kicker, 5 yards, enforced at AWY 36 - No Play.', AWAY),
  play(4, 'Punt', 'P.Away punts 1 yard to HOM 49, out of bounds.', AWAY, HOME),
  // The return is fumbled, so ESPN files the play under the fumble. Still a punt.
  play(5, 'Fumble Recovery (Opponent)', 'P.Away punts 52 yards to HOM 21, Center-L.Snap. R.Home to HOM 37 for 16 yards. FUMBLES, RECOVERED by AWY-T.Kle at HOM 35.', AWAY),
  play(6, 'Blocked Punt', 'P.Home punt is BLOCKED by B.Lock, Center-S.Long, recovered by HOM-G.Uard at HOM 3.', HOME),
  play(7, 'Rush', 'P.Home (Punt formation) up the middle to HOM 40 for 12 yards.', HOME),
];

const punting = (id: string, no: string, yds: string) => ({
  team: { id, abbreviation: id, displayName: id },
  statistics: [{ name: 'punting', labels: ['NO', 'YDS', 'AVG', 'TB', 'In 20', 'LONG'], athletes: [{ athlete: { id: 'x', displayName: 'P' }, stats: [no, yds, '0', '0', '0', '0'] }] }],
});
const totals = (id: string) => ({ team: { id, abbreviation: id, displayName: id }, statistics: [{ name: 'totalYards', displayValue: '200' }] });

const summary = (state: 'in' | 'post', players?: ReturnType<typeof punting>[]): EspnSummary => ({
  header: {
    id: 'g',
    competitions: [
      {
        id: 'g',
        date: '2026-10-25T17:00Z',
        status: { period: 4, type: { name: state === 'post' ? 'STATUS_FINAL' : 'STATUS_IN_PROGRESS', state, completed: state === 'post' } },
        competitors: [
          { id: HOME, homeAway: 'home', score: '0', team: { id: HOME, abbreviation: 'HOM', displayName: 'Home' } },
          { id: AWAY, homeAway: 'away', score: '0', team: { id: AWAY, abbreviation: 'AWY', displayName: 'Away' } },
        ],
      },
    ],
  },
  drives: { previous: [{ id: 'd1', team: { id: AWAY, abbreviation: 'AWY' }, start: { period: { number: 1 }, yardLine: 25 }, plays: PLAYS }] },
  boxscore: { teams: [totals(AWAY), totals(HOME)], players },
});

const punts = (s: EspnSummary, upto?: number) => {
  const r = compareRows(buildGame(s, { upto })).find((x) => x.key === 'punts')!;
  return [r.away, r.awaySub, r.home, r.homeSub];
};

describe('punts', () => {
  it('counts the ones that were kicked: not a blocked one, not one a flag wiped out, and one whose return was fumbled', () => {
    const g = buildGame(summary('post'));
    expect(puntsFromPlays(g, AWAY)).toEqual({ n: 3, yards: 101 });
    expect(puntsFromPlays(g, HOME)).toEqual({ n: 1, yards: 40 });
  });

  it('counts from the plays when a box score line is damaged', () => {
    const bare = { ...punting(AWAY, '3', '105'), statistics: undefined };
    const noRows = { ...punting(HOME, '2', '80'), statistics: [{ name: 'punting', labels: ['NO', 'YDS'] }] };
    const s = summary('post', [bare, noRows] as unknown as ReturnType<typeof punting>[]);
    expect(punts(s)).toEqual(['3', '33.7 yd avg', '1', '40.0 yd avg']);
  });

  it('reads the punters’ lines in the box score when the game has them', () => {
    const s = summary('post', [punting(AWAY, '3', '105'), punting(HOME, '2', '80')]);
    expect(punts(s)).toEqual(['3', '35.0 yd avg', '2', '40.0 yd avg']);
  });

  it('live, before a side has punted, its box score has no punting line: 0', () => {
    const s = summary('in', [punting(AWAY, '3', '101')]);
    s.drives!.previous![0].plays = PLAYS.filter((p) => p.start.team?.id === AWAY);
    expect(punts(s)).toEqual(['3', '33.7 yd avg', '0', undefined]);
  });

  it('stops where a replay is, whatever the final box score says', () => {
    const s = summary('post', [punting(AWAY, '3', '105'), punting(HOME, '2', '80')]);
    expect(punts(s, 1)).toEqual(['1', '48.0 yd avg', '0', undefined]);
    expect(punts(s, 3)).toEqual(['1', '48.0 yd avg', '1', '40.0 yd avg']);
  });

  it('is nobody’s win: no better side, and not in the tally', () => {
    const rows = compareRows(buildGame(summary('post')));
    expect(edge(rows.find((r) => r.key === 'punts')!)).toBeNull();
    expect(tally(rows)).toEqual({ a: 0, h: 0 });
    expect(puntAvg({ n: 0, yards: 0 })).toBeUndefined();
  });
});
