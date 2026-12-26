// What the offline copy keeps of ESPN's team answers: only the fields src/espn/team.ts reads (a team's three answers
// are about a megabyte as ESPN sends them, and under 60 KB like this). test/team.test.ts checks that a slimmed answer
// reads the same as the whole one.
import { LEADER_STATS } from '../src/espn/team';

const pick = (o: any, ...keys: string[]): any => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

export function slimStandings(d: any): any {
  return {
    season: pick(d.season, 'year'),
    children: d.children.map((c: any) => ({
      children: c.children.map((g: any) => ({
        name: g.name,
        standings: {
          entries: g.standings.entries.map((e: any) => ({ team: pick(e.team, 'abbreviation'), stats: e.stats.map((s: any) => pick(s, 'type', 'value', 'displayValue')) })),
        },
      })),
    })),
  };
}

/** `inCopy`: the ids of the games the offline copy holds; the others are marked, so the page doesn't link to them. */
export function slimSchedule(d: any, inCopy: ReadonlySet<string>): any {
  return {
    season: pick(d.season, 'year', 'type'),
    requestedSeason: pick(d.requestedSeason, 'year'),
    byeWeek: d.byeWeek,
    events: d.events.map((e: any) => ({
      ...pick(e, 'id', 'date', 'timeValid'),
      week: e.week,
      seasonType: pick(e.seasonType, 'type'),
      frozen: inCopy.has(e.id),
      competitions: e.competitions.slice(0, 1).map((c: any) => ({
        ...pick(c, 'timeValid', 'neutralSite', 'status'),
        broadcasts: c.broadcasts?.map((b: any) => ({ media: pick(b.media, 'shortName') })),
        competitors: c.competitors.map((x: any) => ({ ...pick(x, 'homeAway', 'score'), team: pick(x.team, 'abbreviation') })),
      })),
    })),
  };
}

const slimCategories = (cats: any[]) => cats.map((c) => ({ name: c.name, stats: c.stats.map((s: any) => pick(s, 'name', 'value')) }));

export function slimStats(d: any): any {
  return { results: { stats: { categories: slimCategories(d.results.stats.categories) }, opponent: slimCategories(d.results.opponent) } };
}

export function slimLeaders(d: any): any {
  return {
    results: d.results.map((c: any) => ({
      name: c.name,
      leaders: c.leaders.map((l: any) => ({
        athlete: { ...pick(l.athlete, 'id', 'displayName'), position: pick(l.athlete.position, 'abbreviation') },
        statistics: l.statistics
          .filter((s: any) => s.name !== 'general')
          .map((s: any) => ({ name: s.name, stats: s.stats.filter((x: any) => LEADER_STATS.has(x.name)).map((x: any) => pick(x, 'name', 'value', 'displayValue')) })),
      })),
    })),
  };
}
