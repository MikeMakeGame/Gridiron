// The 32 teams (./teams.json, written by scripts/teams.ts) and the link to a team's page: "#/t/den".
import type { EspnTeam } from './types';
import { teamInfo, type TeamInfo } from './model';
import TEAMS_JSON from './teams.json';

export const TEAMS: readonly EspnTeam[] = TEAMS_JSON;

const byAbbr = new Map(TEAMS.map((t) => [t.abbreviation, t]));

/** A team by ESPN's abbreviation, in either case; undefined for anything else. */
export const teamByAbbr = (abbr: string): EspnTeam | undefined => byAbbr.get(abbr.toUpperCase());

/** The link to a team's page. */
export const teamHash = (abbr: string): string => `#/t/${abbr.toLowerCase()}`;

/** The team a link names, upper case ("DEN"), or null when it isn't a team link. A code no team has still reads as a
 *  team link: the page then says there's no such team. */
export function teamFromHash(hash: string): string | null {
  const m = hash.match(/^#\/t\/([a-z]{2,4})\/?$/i);
  return m ? m[1].toUpperCase() : null;
}

/** A team on its own (no game, no opponent), in the shape every tile reads. */
export function soloTeam(t: EspnTeam, side: 'home' | 'away' = 'home'): TeamInfo {
  return teamInfo({ id: t.id, homeAway: side, team: t });
}
