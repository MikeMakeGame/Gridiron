// Writes src/espn/teams.json: the 32 teams' ids, names, colours and logos, in ESPN's own field names. The page can't
// ask for these itself: ESPN's team list sends no CORS header, and the endpoints that do (standings, schedules) carry
// no alternate colour. Run it when a team changes its name or colours: npx tsx scripts/teams.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { politeFetch } from './espn-cache';

const d: any = await politeFetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=40');
const teams = d.sports[0].leagues[0].teams
  .map(({ team: t }: any) => ({
    id: t.id,
    abbreviation: t.abbreviation,
    displayName: t.displayName,
    shortDisplayName: t.shortDisplayName,
    color: t.color,
    alternateColor: t.alternateColor,
    logo: t.logos[0].href,
  }))
  .sort((a: any, b: any) => a.abbreviation.localeCompare(b.abbreviation));
if (teams.length !== 32) throw new Error(`expected 32 teams, ESPN sent ${teams.length}; teams.json is left as it was`);
const out = join(import.meta.dirname, '..', 'src', 'espn', 'teams.json');
writeFileSync(out, `[\n${teams.map((t: unknown) => `  ${JSON.stringify(t)}`).join(',\n')}\n]\n`);
console.log(`teams: wrote ${teams.length} to ${out}`);
