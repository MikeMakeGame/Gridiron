// The team page's reading of ESPN's answers, on small made-up ones in ESPN's format (real team codes, invented
// results): the standings, the schedule and what's next, the season stats beside the league average, the leaders.
import { describe, expect, it, vi } from 'vitest';
import { asEvent, finalsOf, nextUp, placeOf, readLeaders, readSchedule, readStandings, readTeamStats, strip } from '../src/espn/team';
import { soloTeam, teamByAbbr, teamFromHash, teamHash, TEAMS } from '../src/espn/teams';
import { espnUrl } from '../src/espn/hosts';
import { flip, seasonRows, teamSeasonsProblem, type TeamSeasons } from '../src/stats/teamseason';
import type { Baselines } from '../src/stats/baselines';
import { slimLeaders, slimSchedule, slimStandings, slimStats } from '../scripts/snapshot-teams';

// ---- standings --------------------------------------------------------------------------------------------------

interface Rec { w: number; l: number; t?: number; pf?: number; pa?: number; seed?: number; streak?: [number, string]; clinch?: string; gb?: string }
const entry = (abbr: string, r: Rec) => ({
  team: { abbreviation: abbr, displayName: 'dropped by the slim copy' },
  stats: [
    { type: 'wins', value: r.w, displayValue: String(r.w) },
    { type: 'losses', value: r.l, displayValue: String(r.l) },
    { type: 'ties', value: r.t ?? 0, displayValue: String(r.t ?? 0) },
    { type: 'pointsfor', value: r.pf ?? 0, displayValue: String(r.pf ?? 0) },
    { type: 'pointsagainst', value: r.pa ?? 0, displayValue: String(r.pa ?? 0) },
    { type: 'playoffseed', value: r.seed ?? 0, displayValue: String(r.seed ?? 0) },
    { type: 'streak', value: r.streak?.[0] ?? 0, displayValue: r.streak?.[1] ?? '-' },
    { type: 'gamesbehind', value: 0, displayValue: r.gb ?? '-' },
    ...(r.clinch ? [{ type: 'clincher', value: 0, displayValue: r.clinch }] : []),
    { type: 'total', displayValue: `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}` },
    { type: 'home', displayValue: '3-1' },
    { type: 'road', displayValue: '2-2' },
    { type: 'vsdiv', displayValue: '1-1' },
    { type: 'vsconf', displayValue: '4-2' },
  ],
});
const table = (entries: unknown[]) => ({ season: { year: 2026 }, children: [{ children: [{ name: 'AFC West', standings: { entries } }] }] });

describe('the standings', () => {
  // ESPN lists a division in no order; KC and LV have the same record, and only the seed knows the tie-break.
  const raw = table([
    entry('LV', { w: 5, l: 3, seed: 7, pf: 160, pa: 150, gb: '1' }),
    entry('LAC', { w: 1, l: 6, t: 1, seed: 15, pf: 120, pa: 200, streak: [-3, 'L3'], clinch: 'e', gb: '4.5' }),
    entry('DEN', { w: 6, l: 2, seed: 2, pf: 200, pa: 140, streak: [2, 'W2'], clinch: 'z' }),
    entry('KC', { w: 5, l: 3, seed: 5, pf: 160, pa: 150, gb: '1' }),
  ]);
  const s = readStandings(raw);

  it('puts a division in order of place, ties broken by ESPN’s seed', () => {
    expect(s.divisions[0].rows.map((r) => r.abbr)).toEqual(['DEN', 'KC', 'LV', 'LAC']);
    expect(placeOf(s, 'KC')?.text).toBe('2nd in AFC West');
    expect(placeOf(s, 'SEA')).toBeNull();
  });

  it('reads the splits, a tie, the streak and who has clinched', () => {
    const den = placeOf(s, 'DEN')!.row;
    expect(den).toMatchObject({ overall: '6-2', division: '1-1', conference: '4-2', home: '3-1', road: '2-2', streak: 'W2', pointsFor: 200, pointsAgainst: 140, clinch: 'division' });
    expect(placeOf(s, 'LAC')!.row).toMatchObject({ overall: '1-6-1', ties: 1, streak: 'L3', clinch: 'out', gamesBehind: '4.5' });
    // A tie last time out: ESPN's streak is "-", which is no streak.
    expect(placeOf(s, 'KC')!.row).toMatchObject({ streak: '', clinch: null });
  });

  it('makes the league’s points per game from every team’s total', () => {
    expect(s.leaguePoints).toBeCloseTo((160 + 120 + 200 + 160) / 32, 6);
  });

  it('before week 1: no place, no average, no streak, and the table still reads', () => {
    const none = readStandings(table(['LV', 'LAC', 'DEN', 'KC'].map((a) => entry(a, { w: 0, l: 0 }))));
    expect(none.leaguePoints).toBeNull();
    expect(placeOf(none, 'DEN')).toMatchObject({ text: 'AFC West', row: { overall: '0-0', streak: '' } });
    expect(none.divisions[0].rows).toHaveLength(4);
  });

  it('refuses an answer of another shape, in words', () => {
    for (const bad of [null, {}, { children: [] }, { children: [{ children: [{ name: 'AFC West' }] }] }]) {
      expect(() => readStandings(bad)).toThrow("ESPN sent standings we can't read");
    }
  });
});

// ---- schedule ---------------------------------------------------------------------------------------------------

const NOW = Date.parse('2026-11-10T18:00Z');
interface G { week: number; date: string; opp: string; home?: boolean; score?: [number, number]; state?: 'in' | 'off'; tbd?: boolean; type?: number; text?: string; period?: number }
/** `score`: this team's, then the opponent's. */
const gameRow = (g: G) => {
  const state = g.state === 'in' ? 'in' : g.score || g.state === 'off' ? 'post' : 'pre';
  const side = (abbr: string, homeAway: string, n?: number) => ({ homeAway, team: { abbreviation: abbr, displayName: abbr }, ...(n == null ? {} : { score: { value: n, displayValue: String(n) } }) });
  return {
    id: `g${g.type ?? 2}-${g.week}`,
    date: g.date,
    timeValid: !g.tbd,
    week: { number: g.week, text: g.text ?? `Week ${g.week}` },
    seasonType: { type: g.type ?? 2 },
    competitions: [
      {
        timeValid: !g.tbd,
        status: { period: g.period ?? 4, displayClock: '0:00', type: { name: g.state === 'off' ? 'STATUS_POSTPONED' : `STATUS_${state}`, state, completed: state === 'post' && g.state !== 'off' } },
        broadcasts: [{ media: { shortName: 'CBS' } }],
        competitors: [side('DEN', g.home ? 'home' : 'away', g.score?.[0]), side(g.opp, g.home ? 'away' : 'home', g.score?.[1])],
      },
    ],
  };
};
const answer = (events: G[], over: object = {}) => ({ season: { year: 2026, type: 2 }, requestedSeason: { year: 2026 }, byeWeek: 10, events: events.map(gameRow), ...over });

const PLAYED: G[] = [
  { week: 9, date: '2026-11-08T18:00Z', opp: 'CAR', score: [26, 21] },
  { week: 7, date: '2026-10-25T20:05Z', opp: 'ARI', score: [16, 30] },
  { week: 8, date: '2026-11-01T21:25Z', opp: 'KC', home: true, score: [24, 24], period: 5 },
];
const AHEAD: G[] = [
  { week: 11, date: '2026-11-22T21:25Z', opp: 'LV', home: true },
  { week: 18, date: '2027-01-10T05:00Z', opp: 'LAC', home: true, tbd: true },
];

describe('the schedule', () => {
  const s = readSchedule('DEN', answer([...PLAYED, ...AHEAD]));

  it('reads each result from this team’s side, home or away', () => {
    expect(s.games.map((g) => [g.week, g.opp, g.home, g.result, g.us, g.them])).toEqual([
      [7, 'ARI', false, 'L', 16, 30],
      [8, 'KC', true, 'T', 24, 24],
      [9, 'CAR', false, 'W', 26, 21],
      [11, 'LV', true, null, null, null],
      [18, 'LAC', true, null, null, null],
    ]);
    expect(s.games[1].overtime).toBe(true);
    expect(finalsOf(s)).toBe(3);
  });

  it('puts the bye in its week', () => {
    expect(strip(s).map((c) => (c.type === 'bye' ? `bye ${c.week}` : c.game.week))).toEqual([7, 8, 9, 'bye 10', 11, 18]);
    expect(strip(readSchedule('DEN', answer(PLAYED))).at(-1)).toEqual({ type: 'bye', week: 10 });
    expect(strip(readSchedule('DEN', answer([])))).toEqual([]);
  });

  it('finds the bye itself when ESPN names a week with a game in it', () => {
    // Weeks 7, 8, 9, 11, 18 are on the schedule. One gap is the bye; several can't say which.
    expect(readSchedule('DEN', answer([...PLAYED, ...AHEAD], { byeWeek: 8 })).bye).toBeNull();
    const oneGap = [7, 8, 9, 11].map((week) => ({ ...PLAYED[0], week }));
    expect(readSchedule('DEN', answer(oneGap, { byeWeek: 8 })).bye).toBe(10);
    expect(readSchedule('DEN', answer(oneGap, { byeWeek: 10 })).bye).toBe(10);
  });

  it('knows a bye week from the week after it', () => {
    // Tuesday of the bye: the next game is 12 days off.
    expect(nextUp(s, NOW)).toMatchObject({ kind: 'next', bye: 10, game: { week: 11 } });
    // The Tuesday after: same next game, no longer on the bye.
    expect(nextUp(s, NOW + 7 * 86_400_000)).toMatchObject({ kind: 'next', bye: null, game: { week: 11 } });
  });

  it('shows a game that’s on now, and passes over a postponed one', () => {
    const on = readSchedule('DEN', answer([...PLAYED, { week: 11, date: '2026-11-22T21:25Z', opp: 'LV', score: [7, 3], state: 'in' }]));
    expect(nextUp(on, NOW)).toMatchObject({ kind: 'live', game: { us: 7, them: 3, result: null } });
    const off = readSchedule('DEN', answer([{ week: 10, date: '2026-11-15T21:25Z', opp: 'NYJ', state: 'off' }, ...AHEAD]));
    expect(off.games[0]).toMatchObject({ state: 'off', result: null, us: null });
    expect(nextUp(off, NOW)).toMatchObject({ kind: 'next', game: { week: 11 } });
  });

  it('before week 1: every game ahead, the first one next', () => {
    const fresh = readSchedule('DEN', answer([{ week: 1, date: '2026-09-15T00:15Z', opp: 'KC' }, ...AHEAD], { season: { year: 2026, type: 1 } }));
    expect(finalsOf(fresh)).toBe(0);
    expect(nextUp(fresh, Date.parse('2026-08-20T00:00Z'))).toMatchObject({ kind: 'next', bye: null, game: { week: 1, opp: 'KC' } });
    expect(nextUp(readSchedule('DEN', answer([])), NOW)).toEqual({ kind: 'none', text: 'The schedule isn’t out yet.' });
  });

  it('with no games left: says so, or that a playoff game is still to be set', () => {
    const over = 'No games left this season.';
    const done = readSchedule('DEN', answer(PLAYED));
    expect(nextUp(done, NOW, 'out')).toEqual({ kind: 'none', text: over });
    expect(nextUp(done, NOW, null)).toEqual({ kind: 'none', text: over });
    expect(nextUp(done, NOW, 'division')).toMatchObject({ kind: 'none', text: expect.stringContaining('playoffs') });
    // The playoffs come as a second answer, whose weeks start again at 1.
    const post = (score: [number, number], text: string) => readSchedule('DEN', answer(PLAYED, { season: { year: 2026, type: 3 } }), answer([{ week: 1, type: 3, text, date: '2027-01-16T21:30Z', opp: 'BUF', score }]));
    const lost = post([10, 20], 'Wild Card');
    expect(lost.games.map((g) => g.weekText)).toEqual(['Week 7', 'Week 8', 'Week 9', 'Wild Card']);
    expect(nextUp(lost, NOW, 'division')).toEqual({ kind: 'none', text: over });
    expect(nextUp(post([20, 10], 'Wild Card'), NOW, 'division')).toMatchObject({ text: expect.stringContaining('playoffs') });
    expect(nextUp(post([20, 10], 'Super Bowl'), NOW, 'division')).toEqual({ kind: 'none', text: over });
  });

  it('hands the next game to the scoreboard’s tile, with a date that isn’t set marked so', () => {
    const e = asEvent(s.games[4], 'DEN', (a) => (a === 'DEN' ? '6-2' : '1-6-1'));
    const c = e.competitions[0];
    expect(c.timeValid).toBe(false);
    expect(c.competitors.map((x) => [x.homeAway, x.team.abbreviation, x.records?.[0].summary])).toEqual([
      ['away', 'LAC', '1-6-1'],
      ['home', 'DEN', '6-2'],
    ]);
    expect(c.competitors[1].team.alternateColor).toBe(teamByAbbr('DEN')!.alternateColor);
  });

  it('leaves out one game it can’t read and keeps the rest of the season', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const whole = answer([...PLAYED, ...AHEAD]);
    const odd = { ...whole, events: [...whole.events, null, { id: '9' }] };
    expect(readSchedule('DEN', odd)).toMatchObject({ games: { length: whole.events.length }, leftOut: 2 });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(readSchedule('DEN', whole).leftOut).toBe(0);
    const [first, ...rest] = whole.events;
    const holes = { ...first, competitions: [{ ...first.competitions[0], broadcasts: [null] }] };
    const noSides = { ...first, id: '8', competitions: [{ ...first.competitions[0], competitors: {} }] };
    expect(readSchedule('DEN', { ...whole, events: [holes, noSides, ...rest] })).toMatchObject({ games: { length: whole.events.length }, leftOut: 1 });
    warn.mockRestore();
  });

  it('refuses a schedule of another shape, or another team’s', () => {
    const msg = "ESPN sent a schedule we can't read";
    expect(() => readSchedule('DEN', {})).toThrow(msg);
    expect(() => readSchedule('DEN', { events: [{ id: '1' }] })).toThrow(msg);
    expect(() => readSchedule('SEA', answer(PLAYED))).toThrow(msg);
  });
});

// ---- season stats and leaders -----------------------------------------------------------------------------------

const cats = (o: Record<string, Record<string, number>>) => Object.entries(o).map(([name, stats]) => ({ name, stats: Object.entries(stats).map(([n, value]) => ({ name: n, value, displayValue: String(value) })) }));
const side = (pass: number, rush: number, sacks: number, giveaways: number) => ({
  passing: { netPassingYards: pass, sacks },
  // "totalYards" counts passing before sacks, so it must not be the one read.
  rushing: { rushingYards: rush, totalOffensivePlays: 240, totalYards: 9999 },
  miscellaneous: { thirdDownConvPct: 40, redzoneTouchdownPct: 62.5, totalGiveaways: giveaways },
  scoring: { totalPoints: 100 },
});
const STATS_RAW = { results: { stats: { categories: cats({ ...side(900, 420, 8, 4), general: { gamesPlayed: 4 } }) }, opponent: cats(side(840, 360, 12, 8)) } };

const BASE = {
  windows: {
    season: {
      label: 'This season', seasons: [2026], weeks: 8, games: 100, excluded: {}, players: {},
      team: { rates: { yardsPerPlay: 5.25, successRate: 0.45, epaPerPlay: 0 }, totals: { turnovers: 1.5, sacksTaken: 2.5, totalYards: 320 } },
    },
    last3: { label: 'Last 3 seasons', seasons: [2023, 2024, 2025], weeks: 18, games: 800, excluded: {}, players: {}, team: { rates: { yardsPerPlay: 5.4 }, totals: {} } },
  },
} as unknown as Baselines;
const NFL: TeamSeasons = {
  version: 1, built: 'test', season: 2026,
  teams: { DEN: { games: 4, off: { rates: { successRate: 0.5, epaPerPlay: -0.0004 }, totals: { explosives: 5 } }, def: { rates: { successRate: 0.4, epaPerPlay: -0.12 }, totals: { explosives: 4 } } } },
};

describe('how a team plays', () => {
  const stats = readTeamStats(STATS_RAW);
  const rows = (espn = stats as typeof stats | null, nfl = NFL.teams.DEN as (typeof NFL.teams)['DEN'] | null, base = BASE as Baselines | null, id: 'season' | 'last3' = 'season') =>
    seasonRows(espn, nfl, { base, id, leaguePoints: 22 });
  const row = (k: string, from = rows()) => from.find((r) => r.key === k)!;

  it('reads ESPN’s season totals as numbers per game, yards after sacks as a box score has them', () => {
    expect(stats.games).toBe(4);
    expect(stats.offense).toMatchObject({ points: 25, yards: 330, passYards: 225, rushYards: 105, yardsPerPlay: 5.5, thirdDownRate: 0.4, redZoneTdRate: 0.625, giveaways: 1, sacksTaken: 2 });
    expect(() => readTeamStats({ results: {} })).toThrow("ESPN sent season stats we can't read");
  });

  it('turns the average round for the defense: what opponents do less of is good', () => {
    expect(row('yardsPerPlay')).toMatchObject({ offMark: { verdict: 'good' }, defMark: { verdict: 'good', delta: -0.25 } });
    // Turnovers: few of their own is good, many by opponents is good; sacks the same.
    expect(row('giveaways')).toMatchObject({ offText: '1.0', defText: '2.0', offMark: { verdict: 'good' }, defMark: { verdict: 'good' } });
    expect(row('sacksTaken')).toMatchObject({ offMark: { verdict: 'good' }, defMark: { verdict: 'good' } });
    expect(row('successRate').defMark?.title).toMatch(/better for the defense\.$/);
    expect(flip(null)).toBeNull();
    expect(flip({ avg: 1, delta: 0, verdict: 'even', text: 'avg', title: 'x' })?.verdict).toBe('even');
  });

  it('compares points with the standings’ average, this season only', () => {
    expect(row('points')).toMatchObject({ offMark: { text: '+3.0', verdict: 'good' }, defMark: { verdict: 'bad' } });
    expect(row('points', rows(stats, null, BASE, 'last3')).offMark).toBeNull();
  });

  it('writes a real minus sign, never "−0.00"', () => {
    expect(row('epaPerPlay')).toMatchObject({ offText: '0.00', defText: '−0.12', bar: false });
  });

  it('shows whatever has arrived: no nflverse file, no averages, no ESPN stats', () => {
    expect(rows(stats, null).some((r) => r.key === 'successRate')).toBe(false);
    expect(rows(stats, null, null).filter((r) => r.key !== 'points').every((r) => r.offMark == null && r.defMark == null)).toBe(true);
    expect(rows(null).map((r) => r.key)).toEqual(['successRate', 'epaPerPlay', 'explosives']);
    expect(rows(null, null)).toEqual([]);
  });

  it('refuses a teams.json of another version or with a team missing a side', () => {
    expect(teamSeasonsProblem(NFL)).toBeNull();
    expect(teamSeasonsProblem({ ...NFL, version: 2 })).toMatch(/version 2/);
    expect(teamSeasonsProblem({ ...NFL, teams: { DEN: { games: 4, off: { rates: {}, totals: {} } } } })).toMatch(/DEN/);
  });
});

const man = (name: string, position: string, category: string, stats: Record<string, number>) => ({
  athlete: { id: name, displayName: name, position: { abbreviation: position } },
  statistics: [...cats({ [category]: stats }), ...cats({ general: { gamesPlayed: 4 } })],
});
const LEADERS_RAW = {
  results: [
    { name: 'passing', leaders: [man('A. Passer', 'QB', 'passing', { passingYards: 1100, passingTouchdowns: 8, interceptions: 2, QBRating: 98.4 })] },
    {
      name: 'defensive', // ESPN sorts these by tackles
      leaders: [man('B. Tackler', 'LB', 'defensive', { totalTackles: 40, sacks: 0, soloTackles: 25, tacklesForLoss: 3 }), man('C. Rusher', 'DE', 'defensive', { totalTackles: 12, sacks: 5, soloTackles: 9, tacklesForLoss: 6 })],
    },
  ],
};

describe('the leaders', () => {
  it('ranks each group by its own number, and leaves out a group with nobody in it', () => {
    const g = readLeaders(LEADERS_RAW);
    expect(g.map((x) => [x.title, x.leaders.map((l) => l.name)])).toEqual([
      ['Passing', ['A. Passer']],
      ['Sacks', ['C. Rusher']],
      ['Tackles', ['B. Tackler']],
    ]);
    expect(g[0].leaders[0]).toMatchObject({ position: 'QB', value: '1100 yds', line: '8 TD · 2 INT · 98.4 rating' });
    expect(readLeaders({ results: [] })).toEqual([]);
    expect(() => readLeaders({})).toThrow("ESPN sent team leaders we can't read");
  });
});

// ---- the teams, their links, and the offline copy -----------------------------------------------------------------

describe('the 32 teams', () => {
  it('each have a code, two colours and a logo on ESPN’s host', () => {
    expect(TEAMS).toHaveLength(32);
    expect(new Set(TEAMS.map((t) => t.abbreviation)).size).toBe(32);
    for (const t of TEAMS) {
      expect(t.color, t.abbreviation).toMatch(/^[0-9a-f]{6}$/);
      expect(t.alternateColor, t.abbreviation).toMatch(/^[0-9a-f]{6}$/);
      expect(espnUrl(t.logo), t.abbreviation).toBe(t.logo);
      expect(soloTeam(t).fill, t.abbreviation).not.toBeNull();
      expect(teamFromHash(teamHash(t.abbreviation))).toBe(t.abbreviation);
    }
  });

  it('are linked by code, in either case; anything else is no team link', () => {
    expect(teamFromHash('#/t/den')).toBe('DEN');
    expect(teamFromHash('#/t/LAR/')).toBe('LAR');
    expect(teamFromHash('#/t/zzz')).toBe('ZZZ'); // the page says there's no such team
    expect(teamByAbbr('zzz')).toBeUndefined();
    for (const h of ['', '#/', '#/t/', '#/t/d', '#/t/denver', '#/g/401873142', '#/w/2026-2-5']) expect(teamFromHash(h), h).toBeNull();
  });
});

describe('the offline copy', () => {
  it('reads the same as ESPN’s whole answers, and marks the games it has no page for', () => {
    const st = table([entry('DEN', { w: 6, l: 2, seed: 2, pf: 200, pa: 140 })]);
    expect(readStandings(slimStandings(st))).toEqual(readStandings(st));
    expect(readTeamStats(slimStats(STATS_RAW))).toEqual(readTeamStats(STATS_RAW));
    expect(readLeaders(slimLeaders(LEADERS_RAW))).toEqual(readLeaders(LEADERS_RAW));
    const raw = answer([...PLAYED, ...AHEAD]);
    const slim = readSchedule('DEN', slimSchedule(raw, new Set(['g2-9'])));
    expect(slim.games.filter((g) => g.frozen !== false).map((g) => g.id)).toEqual(['g2-9']);
    expect(slim.games.map(({ frozen: _, ...g }) => g)).toEqual(readSchedule('DEN', raw).games);
  });
});
