// Freezes this week's games, and every team's page, into snapshot-public/ so `vite build --mode snapshot` makes a self-contained copy
// for hosts that block network access. Usage: npx tsx scripts/snapshot.ts [--week N]
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { politeBytes, politeFetch, scoreboard, summary } from './espn-cache';
import { slimLeaders, slimSchedule, slimStandings, slimStats } from './snapshot-teams';
import TEAMS from '../src/espn/teams.json';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'snapshot-public');
const weekArg = process.argv.indexOf('--week');
const query = weekArg > 0 ? `?week=${process.argv[weekArg + 1]}&seasontype=2` : '';

// Keys the app never reads; dropping them takes a summary from ~640 KB to a fraction of that.
const DROP_TOP = ['news', 'article', 'videos', 'standings', 'againstTheSpread', 'leaders', 'broadcasts', 'odds', 'meta', 'format'];
const DROP_PLAY = ['teamParticipants', 'participants', 'modified', 'mediaId', 'probability'];

function slimSummary(s: any): any {
  for (const k of DROP_TOP) delete s[k];
  const slimPlays = (ps: any[]) => ps?.forEach((p) => DROP_PLAY.forEach((k) => delete p[k]));
  s.drives?.previous?.forEach((d: any) => slimPlays(d.plays));
  if (s.drives?.current) slimPlays(s.drives.current.plays);
  slimPlays(s.scoringPlays ?? []);
  s.winprobability = s.winprobability?.map((w: any) => ({ playId: w.playId, homeWinPercentage: w.homeWinPercentage }));
  s.pickcenter = s.pickcenter?.slice(0, 1).map((p: any) => ({ details: p.details }));
  s.gameInfo = { venue: { fullName: s.gameInfo?.venue?.fullName } };
  s.injuries = s.injuries?.map((t: any) => ({
    team: { id: t.team.id },
    injuries: t.injuries?.map((i: any) => ({ status: i.status, athlete: { shortName: i.athlete?.shortName, position: { abbreviation: i.athlete?.position?.abbreviation } }, details: { type: i.details?.type } })),
  }));
  for (const c of s.header?.competitions ?? []) c.broadcasts = c.broadcasts?.map((b: any) => ({ media: { shortName: b.media?.shortName } }));
  return s;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'snap'), { recursive: true });
mkdirSync(join(OUT, 'logos'), { recursive: true });
mkdirSync(join(OUT, 'data', 'games'), { recursive: true });

const sb: any = await scoreboard(query);
const logos = new Map<string, string>();
for (const e of sb.events) {
  for (const c of e.competitions[0].competitors) {
    const url: string = c.team.logo ?? '';
    const name = url.split('/').pop();
    if (name) logos.set(name, url.replace('https://a.espncdn.com', ''));
  }
}
writeFileSync(join(OUT, 'snap', 'scoreboard.json'), JSON.stringify(sb));

let bytes = 0;
for (const e of sb.events) {
  const s = slimSummary(structuredClone(await summary(e.id, 2)));
  for (const c of s.header.competitions[0].competitors) {
    const url: string = c.team.logos?.[0]?.href ?? '';
    const name = url.split('/').pop();
    if (name) logos.set(name, url.replace('https://a.espncdn.com', ''));
  }
  const json = JSON.stringify(s);
  bytes += json.length;
  writeFileSync(join(OUT, 'snap', `summary-${e.id}.json`), json);
  const adv = join(ROOT, 'public', 'data', 'games', `${e.id}.json`);
  if (existsSync(adv)) cpSync(adv, join(OUT, 'data', 'games', `${e.id}.json`));
}
for (const f of ['ep_table.json', 'calibration.json', 'baselines.json', 'teams.json']) {
  const p = join(ROOT, 'public', 'data', f);
  if (existsSync(p)) cpSync(p, join(OUT, 'data', f));
}

// Every team's page: the standings, then each team's schedule, season stats and leaders. A team whose read fails is
// left out and named; its page then says it couldn't load that part.
const V2 = 'https://site.api.espn.com/apis/v2/sports/football/nfl';
const SITE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
const save = (name: string, d: unknown) => {
  const json = JSON.stringify(d);
  teamBytes += json.length;
  writeFileSync(join(OUT, 'snap', name), json);
};
let teamBytes = 0;
const inCopy = new Set<string>(sb.events.map((e: any) => e.id));
save('standings.json', slimStandings(await politeFetch(`${V2}/standings?level=3&seasontype=2`)));
for (const t of TEAMS) {
  const a = t.abbreviation.toLowerCase();
  logos.set(t.logo.split('/').pop()!, t.logo.replace('https://a.espncdn.com', ''));
  const parts: [string, string, (d: any) => unknown][] = [
    ['schedule', 'schedule', (d) => slimSchedule(d, inCopy)],
    ['statistics', 'statistics', slimStats],
    ['athletes-statistics', 'athletes/statistics', slimLeaders],
  ];
  for (const [name, path, slim] of parts) {
    try {
      save(`team-${a}-${name}.json`, slim(await politeFetch(`${SITE}/teams/${a}/${path}?seasontype=2`)));
    } catch (e) {
      console.error(`snapshot: no ${name} for ${t.abbreviation}: ${e}`);
    }
  }
}

// Small dark-background logos (as the live app uses), so the snapshot never reaches for ESPN's CDN.
// Same polite queue as the JSON reads; a missing logo falls back to the page's abbreviation placeholder.
for (const name of logos.keys()) {
  try {
    const png = await politeBytes(`https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/500-dark/${name}&w=80&h=80`);
    writeFileSync(join(OUT, 'logos', name), png);
  } catch (e) {
    console.error(`snapshot: no logo ${name}: ${e}`);
  }
}

console.log(`snapshot: ${sb.events.length} games, ${(bytes / 1024).toFixed(0)} KB of summaries, ${(teamBytes / 1024).toFixed(0)} KB of team pages, ${logos.size} logos`);
