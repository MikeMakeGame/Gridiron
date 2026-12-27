// The team page's reads. Each is asked for once when the page opens (again on a tap of the pill, and once an hour while
// it stays open), through the same door as every other ESPN read (./api getJson: the shared cooldown, the plain-English
// errors).
import { ESPN, getJson, getOptional, SNAPSHOT } from './api';
import { inPostseason, readLeaders, readSchedule, readStandings, readTeamStats, type LeaderGroup, type Standings, type TeamSchedule, type TeamSeasonStats } from './team';
import { teamSeasonsProblem, type TeamSeasons } from '../stats/teamseason';

const STANDINGS = 'https://site.api.espn.com/apis/v2/sports/football/nfl/standings?level=3&seasontype=2';

const teamUrl = (abbr: string, what: string, query = '') => {
  const a = encodeURIComponent(abbr.toLowerCase());
  return SNAPSHOT ? `./snap/team-${a}-${what.replace('/', '-')}.json` : `${ESPN}/teams/${a}/${what}${query}`;
};

/** Every division (one answer covers all 32 teams, so stepping through a division asks once). */
export async function getStandings(signal?: AbortSignal): Promise<Standings> {
  return readStandings(await getJson<unknown>(SNAPSHOT ? './snap/standings.json' : STANDINGS, signal));
}

/** A team's games: the regular season, and its playoff games once the season is that far. */
export async function getSchedule(abbr: string, signal?: AbortSignal): Promise<TeamSchedule> {
  const regular = await getJson<unknown>(teamUrl(abbr, 'schedule', '?seasontype=2'), signal);
  const post = !SNAPSHOT && inPostseason(regular) ? await getJson<unknown>(teamUrl(abbr, 'schedule', '?seasontype=3'), signal) : undefined;
  return readSchedule(abbr, regular, post);
}

/** The team's regular-season numbers, and its opponents' against it. ESPN answers 404 before the first game, so ask
 *  only once one is final. */
export async function getTeamStats(abbr: string, signal?: AbortSignal): Promise<TeamSeasonStats> {
  return readTeamStats(await getJson<unknown>(teamUrl(abbr, 'statistics', '?seasontype=2'), signal));
}

/** The team's players by category, best first. As `getTeamStats`, nothing to ask for before the first game. */
export async function getLeaders(abbr: string, signal?: AbortSignal): Promise<LeaderGroup[]> {
  return readLeaders(await getJson<unknown>(teamUrl(abbr, 'athletes/statistics', '?seasontype=2'), signal));
}

// Every team's season by the page's own definitions (scripts/nflverse_build.py). Optional like the league averages:
// without it the page shows ESPN's numbers only. A miss is retried on the next call.
let seasons: Promise<TeamSeasons | null> | null = null;
export function getTeamSeasons(): Promise<TeamSeasons | null> {
  seasons ??= getOptional<unknown>('./data/teams.json').then((d) => {
    const problem = d == null ? 'no file' : teamSeasonsProblem(d);
    if (problem) {
      console.warn(`Gridiron: no nflverse team seasons (data/teams.json: ${problem}); the team page shows ESPN's numbers only`);
      seasons = null;
      return null;
    }
    return d as TeamSeasons;
  });
  return seasons;
}
