// What ESPN's summary says about a game that hasn't started: where to watch it, who its model favours, each team's season
// averages per game (it sends them as the box score until kickoff), its last five results and its injury news.
import type { Game } from '../espn/model';
import type { EspnSummary } from '../espn/types';

/** Where to watch it and where it's played: "NFL Net · Lucas Oil Stadium"; '' when ESPN says neither. */
export function whereText(s: EspnSummary | null): string {
  const channels = (s?.header.competitions[0].broadcasts ?? []).flatMap((b) => b.media?.shortName ?? []);
  return [[...new Set(channels)].join('/'), s?.gameInfo?.venue?.fullName].filter(Boolean).join(' · ');
}

/** The home side's chance to win by ESPN's own model (not a betting line), 0 to 1; null when it sends none. */
export function forecast(s: EspnSummary | null, g: Game): number | null {
  const sides = [s?.predictor?.awayTeam, s?.predictor?.homeTeam];
  const chance = (id: string) => Number(sides.find((t) => t?.id === id)?.gameProjection);
  const home = chance(g.home.id);
  const all = home + chance(g.away.id);
  return all > 0 ? home / all : null;
}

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

export interface Hurt {
  name: string;
  /** Position and what's hurt: "RB ankle". */
  what: string;
}

/** The players a team's newest injury news rules out or puts in doubt. Healthy scratches, and players long gone on
 *  injured reserve, are no news before a kickoff. */
export function hurt(s: EspnSummary | null, teamId: string): { out: Hurt[]; doubt: Hurt[] } {
  const res: { out: Hurt[]; doubt: Hurt[] } = { out: [], doubt: [] };
  for (const i of s?.injuries?.find((t) => t.team.id === teamId)?.injuries ?? []) {
    const list = i.status === 'Out' ? res.out : i.status === 'Doubtful' || i.status === 'Questionable' ? res.doubt : null;
    const type = i.details?.type ?? '';
    if (!list || !i.athlete?.shortName || /^coach/i.test(type)) continue;
    // "J. Walley" as the play text writes it, "J.Walley"; "Knee - MCL" is a knee.
    list.push({ name: i.athlete.shortName.replace('. ', '.'), what: [i.athlete.position?.abbreviation, type.split(' - ')[0].toLowerCase()].filter(Boolean).join(' ') });
  }
  return res;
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
