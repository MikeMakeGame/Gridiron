// What ESPN's summary says about a game that hasn't started: each team's season averages per game (it sends them as
// the box score until kickoff) and its last five results.
import type { Game } from '../espn/model';
import type { EspnSummary } from '../espn/types';

export interface SeasonRow {
  key: string;
  label: string;
  away: string;
  home: string;
  av: number;
  hv: number;
  /** Which side does better on this row; null for a tie. */
  win: 'a' | 'h' | null;
}

// MMG-CONTENT-IN-CODE: KEEP presentation (which of ESPN's averages show, in what order), like the box score's columns.
const ROWS: [name: string, label: string, better: 'high' | 'low'][] = [
  ['totalPointsPerGame', 'Points', 'high'],
  ['yardsPerGame', 'Total yards', 'high'],
  ['passingYardsPerGame', 'Passing yards', 'high'],
  ['rushingYardsPerGame', 'Rushing yards', 'high'],
  ['totalPointsPerGameAllowed', 'Points allowed', 'low'],
  ['yardsPerGameAllowed', 'Yards allowed', 'low'],
];

/** The two teams' season averages side by side; a row either team lacks is left out. */
export function seasonRows(g: Game): SeasonRow[] {
  const stat = (teamId: string, name: string) => g.box?.teams?.find((t) => t.team.id === teamId)?.statistics.find((s) => s.name === name)?.displayValue;
  const out: SeasonRow[] = [];
  for (const [key, label, better] of ROWS) {
    const away = stat(g.away.id, key);
    const home = stat(g.home.id, key);
    const av = Number(away);
    const hv = Number(home);
    if (away == null || home == null || !Number.isFinite(av) || !Number.isFinite(hv)) continue;
    out.push({ key, label, away, home, av, hv, win: av === hv ? null : (better === 'high') === av > hv ? 'a' : 'h' });
  }
  return out;
}

export interface PastGame {
  result: 'W' | 'L' | 'T';
  /** "@ HOU" away, "NO" at home. */
  opponent: string;
  /** The winner's points first, as ESPN writes it: "26-3". */
  score: string;
}

/** A team's last results, oldest first; games ESPN sends without a result or an opponent are left out. */
export function lastFive(s: EspnSummary | null, teamId: string): PastGame[] {
  const events = s?.lastFiveGames?.find((t) => t.team.id === teamId)?.events ?? [];
  return events.flatMap((e) => {
    const r = e.gameResult;
    const opp = e.opponent?.abbreviation;
    if ((r !== 'W' && r !== 'L' && r !== 'T') || !opp) return [];
    return [{ result: r, opponent: e.atVs === '@' ? `@ ${opp}` : opp, score: (e.score ?? '').replace('-', '–') }];
  });
}
