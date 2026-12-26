// How a team plays, as rows: what it does with the ball beside what its opponents do against it, each number against
// the league average. Box-score numbers come from ESPN's season stats (current as of the last final); success rate,
// EPA and the drive numbers from nflverse, summed by this page's own definitions (scripts/nflverse_build.py), the same
// ones the average is made with.
import type { SeasonSide, TeamSeasonStats } from '../espn/team';
import { fmtUnit, STATS, vsAverage, type AvgMark, type BaselineBlock, type BaselineId, type Baselines, type StatKey, type StatUnit } from './baselines';

/** One team's regular season in public/data/teams.json. */
export interface TeamSeason {
  games: number;
  off: BaselineBlock;
  def: BaselineBlock;
}

export interface TeamSeasons {
  version: number;
  built: string;
  season: number;
  /** By ESPN's abbreviation. */
  teams: Record<string, TeamSeason>;
}

/** The teams.json version this page reads. */
export const TEAM_SEASONS_VERSION = 1;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isBlock = (x: unknown) => isObj(x) && isObj(x.rates) && isObj(x.totals);

/** What's wrong with a loaded teams.json, or null when the page can read it. A partial file is refused whole. */
export function teamSeasonsProblem(x: unknown): string | null {
  if (!isObj(x)) return 'not an object';
  if (x.version !== TEAM_SEASONS_VERSION) return `version ${String(x.version)}, this page reads ${TEAM_SEASONS_VERSION}`;
  if (typeof x.season !== 'number') return 'no season';
  if (!isObj(x.teams)) return 'no teams';
  for (const [abbr, t] of Object.entries(x.teams)) if (!isObj(t) || typeof t.games !== 'number' || !isBlock(t.off) || !isBlock(t.def)) return `team ${abbr} is incomplete`;
  return null;
}

export interface SeasonRow {
  key: string;
  label: string;
  off: number | null;
  def: number | null;
  offText: string;
  defText: string;
  offMark: AvgMark | null;
  defMark: AvgMark | null;
  /** False for a number that runs below zero (EPA): a bar would mislead. */
  bar: boolean;
}

type Def = { key: string; label: string; unit: StatUnit; stat: StatKey | null } & ({ espn: keyof SeasonSide } | { nflverse: StatKey });

// In the order they answer "how good are they, and why"; the page shows the first ROWS_SHOWN.
const DEFS: Def[] = [
  { key: 'points', label: 'Points / game', unit: 'n1', stat: null, espn: 'points' },
  { key: 'yardsPerPlay', label: 'Yards / play', unit: 'n1', stat: 'yardsPerPlay', espn: 'yardsPerPlay' },
  { key: 'successRate', label: 'Success rate', unit: 'pct', stat: 'successRate', nflverse: 'successRate' },
  { key: 'epaPerPlay', label: 'EPA / play', unit: 'n2', stat: 'epaPerPlay', nflverse: 'epaPerPlay' },
  { key: 'thirdDownRate', label: '3rd downs', unit: 'pct', stat: 'thirdDownRate', espn: 'thirdDownRate' },
  { key: 'redZoneTdRate', label: 'Red zone TDs', unit: 'pct', stat: 'redZoneTdRate', espn: 'redZoneTdRate' },
  { key: 'giveaways', label: 'Turnovers / game', unit: 'n1', stat: 'turnovers', espn: 'giveaways' },
  { key: 'sacksTaken', label: 'Sacks / game', unit: 'n1', stat: 'sacksTaken', espn: 'sacksTaken' },
  { key: 'yards', label: 'Yards / game', unit: 'n0', stat: 'totalYards', espn: 'yards' },
  { key: 'passYards', label: 'Passing yards', unit: 'n0', stat: 'netPassingYards', espn: 'passYards' },
  { key: 'rushYards', label: 'Rushing yards', unit: 'n0', stat: 'rushingYards', espn: 'rushYards' },
  { key: 'pointsPerDrive', label: 'Points / drive', unit: 'n2', stat: 'pointsPerDrive', nflverse: 'pointsPerDrive' },
  { key: 'explosives', label: 'Explosive plays', unit: 'n1', stat: 'explosives', nflverse: 'explosives' },
  { key: 'earlyDownPassRate', label: 'Early-down pass rate', unit: 'pct', stat: 'earlyDownPassRate', nflverse: 'earlyDownPassRate' },
];

export const ROWS_SHOWN = 8;

/** An opponent's number seen from the defense: more of a good thing for them is bad for this team. */
export function flip(m: AvgMark | null): AvgMark | null {
  if (!m || (m.verdict !== 'good' && m.verdict !== 'bad')) return m;
  return m.verdict === 'good'
    ? { ...m, verdict: 'bad', title: m.title.replace(/, better\.$/, ', worse for the defense.') }
    : { ...m, verdict: 'good', title: m.title.replace(/, worse\.$/, ', better for the defense.') };
}

/** Points per game against the league's, which the standings carry (baselines.json has no points per game). */
export function pointsMark(value: number | null, league: number | null): AvgMark | null {
  if (value == null || league == null) return null;
  const delta = value - league;
  const even = Math.abs(delta) < 0.05;
  const gap = `${delta > 0 ? '+' : '−'}${Math.abs(delta).toFixed(1)}`;
  return {
    avg: league,
    delta,
    verdict: even ? 'even' : delta > 0 ? 'good' : 'bad',
    text: even ? 'avg' : gap,
    title: `${value.toFixed(1)}: ${even ? 'about the same as' : `${gap} against`} the league average of ${league.toFixed(1)} (this season)${even ? '' : delta > 0 ? ', better' : ', worse'}.`,
  };
}

/** A real minus sign, and never "−0.00". */
function show(x: number | null, unit: StatUnit): string {
  if (x == null) return '–';
  const size = fmtUnit(Math.abs(x), unit);
  return x < 0 && Number.parseFloat(size) > 0 ? `−${size}` : size;
}

/** The rows for one team, whatever has arrived so far: a row with no number on either side is left out. */
export function seasonRows(
  espn: TeamSeasonStats | null,
  nfl: TeamSeason | null,
  avg: { base: Baselines | null; id: BaselineId; leaguePoints: number | null },
): SeasonRow[] {
  const model = (b: BaselineBlock | undefined, k: StatKey) => (STATS[k].kind === 'rate' ? b?.rates : b?.totals)?.[k] ?? null;
  return DEFS.flatMap((d) => {
    const off = 'espn' in d ? (espn?.offense[d.espn] ?? null) : model(nfl?.off, d.nflverse);
    const def = 'espn' in d ? (espn?.defense[d.espn] ?? null) : model(nfl?.def, d.nflverse);
    if (off == null && def == null) return [];
    // A season is made of finished games, so totals per game are whole and compare like rates.
    const mark = (v: number | null) =>
      d.stat ? vsAverage(avg.base, avg.id, 'team', d.stat, v, true) : avg.id === 'season' ? pointsMark(v, avg.leaguePoints) : null;
    return [
      { key: d.key, label: d.label, off, def, offText: show(off, d.unit), defText: show(def, d.unit), offMark: mark(off), defMark: flip(mark(def)), bar: d.key !== 'epaPerPlay' },
    ];
  });
}
