// A team's season from ESPN: the standings, its schedule, its season stats and its leaders, each checked and read into
// the small shapes the team page draws. Pure, so it is tested without a page. A wrong shape throws a plain sentence,
// which the page shows in that one section (the last good answer stays up).
import type { EspnEvent, EspnStatus } from './types';
import { teamByAbbr } from './teams';

const REGULAR = 2;
const POSTSEASON = 3;

// ---- standings --------------------------------------------------------------------------------------------------

/** Clinched the division, clinched a playoff spot, or can't make it any more. */
export type Clinch = 'division' | 'playoffs' | 'out';

export interface StandRow {
  abbr: string;
  wins: number;
  losses: number;
  ties: number;
  /** "11-4", "8-5-1"; the splits the same way, '' when ESPN leaves one out. */
  overall: string;
  home: string;
  road: string;
  division: string;
  conference: string;
  /** "W3", "L1", or '' (no games yet, or a tie last time out). */
  streak: string;
  pointsFor: number;
  pointsAgainst: number;
  /** Games behind the division leader, "-" for the leader. */
  gamesBehind: string;
  /** Place in the conference, 1-16; null when ESPN has none. */
  seed: number | null;
  clinch: Clinch | null;
}

export interface Division {
  /** "AFC West" */
  name: string;
  /** In order of place. */
  rows: StandRow[];
}

export interface Standings {
  season: number;
  divisions: Division[];
  /** The league's points per team per game this season; null before the first game. */
  leaguePoints: number | null;
}

interface RawStat {
  name?: string;
  type?: string;
  value?: number;
  displayValue?: string;
}
interface RawEntry {
  team?: { abbreviation?: string };
  stats?: RawStat[];
}
interface RawStandings {
  season?: { year?: number };
  children?: { children?: { name?: string; standings?: { entries?: RawEntry[] } }[] }[];
}

// ESPN's clincher letters: z, y and * for a division (the first two with a bye or without), x for a playoff spot, e for
// eliminated. A letter not listed here shows nothing.
const CLINCH: Record<string, Clinch> = { z: 'division', y: 'division', '*': 'division', x: 'playoffs', e: 'out' };

function standRow(e: RawEntry): StandRow {
  const stat = (type: string) => e.stats?.find((s) => s.type === type);
  const num = (type: string) => stat(type)?.value ?? 0;
  const text = (type: string) => stat(type)?.displayValue ?? '';
  const streak = text('streak');
  const seed = stat('playoffseed')?.value;
  return {
    abbr: e.team!.abbreviation!,
    wins: num('wins'),
    losses: num('losses'),
    ties: num('ties'),
    overall: text('total') || `${num('wins')}-${num('losses')}${num('ties') ? `-${num('ties')}` : ''}`,
    home: text('home'),
    road: text('road'),
    division: text('vsdiv'),
    conference: text('vsconf'),
    streak: /^[WLT]\d+$/.test(streak) && num('streak') !== 0 ? streak : '',
    pointsFor: num('pointsfor'),
    pointsAgainst: num('pointsagainst'),
    gamesBehind: text('gamesbehind') || '-',
    seed: seed != null && seed > 0 ? seed : null,
    clinch: CLINCH[text('clincher')] ?? null,
  };
}

export const played = (r: Pick<StandRow, 'wins' | 'losses' | 'ties'>): number => r.wins + r.losses + r.ties;

const winShare = (r: StandRow) => (played(r) ? (r.wins + r.ties / 2) / played(r) : 0);

/** Division order. ESPN lists a division's teams in no order, but its conference seed already has every tie-break in
 *  it, and two teams of one division never sit the other way round there. Without seeds, the better record first. */
function byPlace(a: StandRow, b: StandRow): number {
  if (a.seed != null && b.seed != null && a.seed !== b.seed) return a.seed - b.seed;
  return winShare(b) - winShare(a) || a.abbr.localeCompare(b.abbr);
}

export function readStandings(x: unknown): Standings {
  const raw = x as RawStandings;
  const groups = (raw?.children ?? []).flatMap((c) => c?.children ?? []);
  const divisions = groups.map((g) => ({
    name: g.name ?? '',
    rows: (g.standings?.entries ?? []).filter((e) => e?.team?.abbreviation).map(standRow).sort(byPlace),
  }));
  if (!divisions.length || divisions.some((d) => !d.name || !d.rows.length)) throw new Error("ESPN sent standings we can't read");
  const all = divisions.flatMap((d) => d.rows);
  const games = all.reduce((n, r) => n + played(r), 0);
  return {
    season: raw.season?.year ?? 0,
    divisions,
    leaguePoints: games ? all.reduce((n, r) => n + r.pointsFor, 0) / games : null,
  };
}

const ORDINAL = ['', '1st', '2nd', '3rd', '4th'];

/** A team's division, its row, and its place in words ("1st in AFC West"; just "AFC West" before anyone has played). */
export function placeOf(s: Standings, abbr: string): { division: Division; row: StandRow; text: string } | null {
  for (const division of s.divisions) {
    const i = division.rows.findIndex((r) => r.abbr === abbr);
    if (i < 0) continue;
    const started = division.rows.some((r) => played(r) > 0);
    return { division, row: division.rows[i], text: started ? `${ORDINAL[i + 1] ?? `${i + 1}th`} in ${division.name}` : division.name };
  }
  return null;
}

// ---- schedule ---------------------------------------------------------------------------------------------------

export interface TeamGame {
  id: string;
  /** ISO; a placeholder when `timeSet` is false. */
  date: string;
  timeSet: boolean;
  seasonType: number;
  week: number;
  /** "Week 17", "Wild Card" */
  weekText: string;
  home: boolean;
  neutral: boolean;
  /** The opponent's abbreviation ("TBD" when ESPN hasn't set one). */
  opp: string;
  /** 'off': postponed or canceled. */
  state: 'pre' | 'in' | 'post' | 'off';
  /** A final's result from this team's side; null otherwise. */
  result: 'W' | 'L' | 'T' | null;
  us: number | null;
  them: number | null;
  /** Overtime periods in a final's score line: true when it went past the 4th. */
  overtime: boolean;
  status: EspnStatus;
  tv: string[];
  /** Offline snapshot only: false when this game isn't in the frozen copy, so there's no page to open. */
  frozen?: boolean;
}

export interface TeamSchedule {
  season: number;
  /** Where the season is now: 1 preseason, 2 regular, 3 postseason, 4 offseason. */
  now: number;
  bye: number | null;
  games: TeamGame[];
  /** Games ESPN sent that can't be read, so they aren't in `games`; the page says so. */
  leftOut: number;
}

interface RawScore {
  value?: number;
  displayValue?: string;
}
interface RawSide {
  homeAway?: string;
  winner?: boolean;
  score?: RawScore | string;
  team?: { abbreviation?: string };
}
interface RawEvent {
  id?: string;
  date?: string;
  timeValid?: boolean;
  week?: { number?: number; text?: string };
  seasonType?: { type?: number };
  frozen?: boolean;
  competitions?: {
    timeValid?: boolean;
    neutralSite?: boolean;
    competitors?: RawSide[];
    status?: EspnStatus;
    broadcasts?: { media?: { shortName?: string } }[];
  }[];
}
interface RawSchedule {
  season?: { year?: number; type?: number };
  requestedSeason?: { year?: number };
  byeWeek?: number;
  events?: RawEvent[];
}

const scoreOf = (s: RawSide): number | null => {
  const v = typeof s.score === 'string' ? Number(s.score) : (s.score?.value ?? Number(s.score?.displayValue ?? NaN));
  return Number.isFinite(v) ? v : null;
};

/** Null when the game can't be read; the rest of the season still shows. */
function teamGame(e: RawEvent, abbr: string): TeamGame | null {
  const c = e?.competitions?.[0];
  const sides = Array.isArray(c?.competitors) ? c.competitors : [];
  const us = sides.find((x) => x?.team?.abbreviation === abbr);
  const them = sides.find((x) => x !== us);
  if (!e?.id || !e.date || !c?.status?.type?.state || !us) {
    console.warn(`Gridiron: ESPN sent a game ${abbr}'s schedule can't read (id ${JSON.stringify(e?.id ?? null)}); it is left out and the rest of the season shows`);
    return null;
  }
  const type = c.status.type;
  const state = type.state === 'post' && !type.completed ? 'off' : type.state;
  const a = scoreOf(us);
  const b = them ? scoreOf(them) : null;
  const final = state === 'post' && a != null && b != null;
  return {
    id: e.id,
    date: e.date,
    timeSet: e.timeValid !== false && c.timeValid !== false,
    seasonType: e.seasonType?.type ?? REGULAR,
    week: e.week?.number ?? 0,
    weekText: e.week?.text ?? '',
    home: us.homeAway === 'home',
    neutral: !!c.neutralSite,
    opp: them?.team?.abbreviation ?? 'TBD',
    state,
    result: final ? (a > b ? 'W' : a < b ? 'L' : 'T') : null,
    us: state === 'pre' || state === 'off' ? null : a,
    them: state === 'pre' || state === 'off' ? null : b,
    overtime: final && (c.status.period ?? 0) > 4,
    status: c.status,
    tv: (Array.isArray(c.broadcasts) ? c.broadcasts : []).map((x) => x?.media?.shortName).filter((n): n is string => !!n),
    ...(e.frozen === false ? { frozen: false } : {}),
  };
}

/** The bye. ESPN's own field can name a week the team plays in; then it's the one week with no game, if there is just one. */
function byeWeek(said: number | undefined, games: TeamGame[]): number | null {
  const weeks = new Set(games.filter((g) => g.seasonType === REGULAR).map((g) => g.week));
  if (said == null || !weeks.has(said)) return said ?? null;
  const last = Math.max(...weeks);
  const free: number[] = [];
  for (let w = Math.min(...weeks); w < last; w++) if (!weeks.has(w)) free.push(w);
  return free.length === 1 ? free[0] : null;
}

/** One team's schedule, from ESPN's regular-season answer and (once the playoffs are on) its postseason one. */
export function readSchedule(abbr: string, regular: unknown, post?: unknown): TeamSchedule {
  const r = regular as RawSchedule;
  if (!Array.isArray(r?.events)) throw new Error("ESPN sent a schedule we can't read");
  const p = post as RawSchedule | undefined;
  if (p && !Array.isArray(p.events)) throw new Error("ESPN sent a schedule we can't read");
  const events = [...r.events, ...(p?.events ?? [])];
  const games = events
    .map((e) => teamGame(e, abbr))
    .filter((g): g is TeamGame => g != null)
    .sort((a, b) => a.seasonType - b.seasonType || a.week - b.week || a.date.localeCompare(b.date));
  if (events.length && !games.length) throw new Error("ESPN sent a schedule we can't read");
  return {
    season: r.requestedSeason?.year ?? r.season?.year ?? 0,
    now: r.season?.type ?? REGULAR,
    bye: byeWeek(r.byeWeek, games),
    games,
    leftOut: events.length - games.length,
  };
}

/** Whether the season has reached the playoffs, so the postseason's own list is worth asking for. */
export const inPostseason = (regular: unknown): boolean => ((regular as RawSchedule)?.season?.type ?? 0) >= POSTSEASON;

/** Finals so far this season (regular season and playoffs). */
export const finalsOf = (s: TeamSchedule): number => s.games.filter((g) => g.result).length;

export type StripCell = { type: 'game'; game: TeamGame } | { type: 'bye'; week: number };

/** The season as a strip: every game in order, with the bye in its week. */
export function strip(s: TeamSchedule): StripCell[] {
  const cells: StripCell[] = s.games.map((game) => ({ type: 'game', game }));
  if (s.bye == null || !s.games.length) return cells;
  const at = s.games.findIndex((g) => g.seasonType > REGULAR || g.week > s.bye!);
  cells.splice(at < 0 ? cells.length : at, 0, { type: 'bye', week: s.bye });
  return cells;
}

const WEEK_MS = 7 * 86_400_000;

export type NextUp =
  | { kind: 'live'; game: TeamGame }
  /** `bye`: the team is off this week, and this is the game after it. */
  | { kind: 'next'; game: TeamGame; bye: number | null }
  | { kind: 'none'; text: string };

/** What's next for the team: the game on now, the next one, or why there is none. */
export function nextUp(s: TeamSchedule, now: number, clinch: Clinch | null = null): NextUp {
  const live = s.games.find((g) => g.state === 'in');
  if (live) return { kind: 'live', game: live };
  const game = s.games.find((g) => g.state === 'pre');
  if (game) {
    // On the bye: the game is the week after it, and more than a week off (less, and the bye week is behind them).
    const off = s.bye != null && game.seasonType === REGULAR && game.week === s.bye + 1 && game.timeSet && Date.parse(game.date) - now > WEEK_MS;
    return { kind: 'next', game, bye: off ? s.bye : null };
  }
  if (!s.games.length) return { kind: 'none', text: 'The schedule isn’t out yet.' };
  // The regular season is over for them. ESPN adds a playoff game once its opponent is known.
  const inPlayoffs = clinch === 'division' || clinch === 'playoffs';
  const last = s.games[s.games.length - 1];
  const alive = inPlayoffs && (last.seasonType === REGULAR || last.result === 'W') && s.now <= POSTSEASON;
  const champs = last.seasonType === POSTSEASON && last.result === 'W' && /super bowl/i.test(last.weekText);
  return { kind: 'none', text: alive && !champs ? 'In the playoffs. Their next game isn’t set yet.' : 'No games left this season.' };
}

/** The next game in the shape the scoreboard's tile reads, with both teams' colours and records. */
export function asEvent(g: TeamGame, abbr: string, record: (abbr: string) => string): EspnEvent {
  const side = (a: string, homeAway: 'home' | 'away', score: number | null) => ({
    id: teamByAbbr(a)?.id ?? a,
    homeAway,
    score: score == null ? undefined : String(score),
    team: teamByAbbr(a) ?? { id: a, abbreviation: a, displayName: a },
    records: [{ summary: record(a) }],
  });
  const us = side(abbr, g.home ? 'home' : 'away', g.us);
  const them = side(g.opp, g.home ? 'away' : 'home', g.them);
  const name = g.home ? `${g.opp} @ ${abbr}` : `${abbr} @ ${g.opp}`;
  return {
    id: g.id,
    date: g.date,
    name,
    shortName: name,
    status: g.status,
    competitions: [{ id: g.id, date: g.date, timeValid: g.timeSet, competitors: g.home ? [them, us] : [us, them], status: g.status, broadcasts: [{ names: g.tv }] }],
  };
}

// ---- season stats -----------------------------------------------------------------------------------------------

interface RawCategory {
  name?: string;
  stats?: { name?: string; value?: number }[];
}
interface RawTeamStats {
  results?: { stats?: { categories?: RawCategory[] }; opponent?: RawCategory[] };
}

/** One side of a team's season, per game or as a share; a number ESPN left out is null. */
export interface SeasonSide {
  points: number | null;
  yards: number | null;
  passYards: number | null;
  rushYards: number | null;
  yardsPerPlay: number | null;
  thirdDownRate: number | null;
  redZoneTdRate: number | null;
  giveaways: number | null;
  sacksTaken: number | null;
}

export interface TeamSeasonStats {
  games: number;
  /** What the team does with the ball. */
  offense: SeasonSide;
  /** What its opponents do with the ball against it. */
  defense: SeasonSide;
}

function seasonSide(cats: RawCategory[], games: number): SeasonSide {
  const v = (cat: string, stat: string): number | null => {
    const x = cats.find((c) => c.name === cat)?.stats?.find((s) => s.name === stat)?.value;
    return typeof x === 'number' && Number.isFinite(x) ? x : null;
  };
  const per = (x: number | null) => (x == null ? null : x / games);
  const share = (x: number | null) => (x == null ? null : x / 100);
  // ESPN's season "totalYards" counts passing before sacks; a game's box score (and the league average) after them.
  const pass = v('passing', 'netPassingYards');
  const rush = v('rushing', 'rushingYards');
  const yards = pass == null || rush == null ? null : pass + rush;
  const plays = v('rushing', 'totalOffensivePlays');
  return {
    points: per(v('scoring', 'totalPoints')),
    yards: per(yards),
    passYards: per(pass),
    rushYards: per(rush),
    yardsPerPlay: yards == null || !plays ? null : yards / plays,
    thirdDownRate: share(v('miscellaneous', 'thirdDownConvPct')),
    redZoneTdRate: share(v('miscellaneous', 'redzoneTouchdownPct')),
    giveaways: per(v('miscellaneous', 'totalGiveaways')),
    sacksTaken: per(v('passing', 'sacks')),
  };
}

export function readTeamStats(x: unknown): TeamSeasonStats {
  const r = (x as RawTeamStats)?.results;
  const own = r?.stats?.categories;
  const opp = r?.opponent;
  const games = own?.find((c) => c.name === 'general')?.stats?.find((s) => s.name === 'gamesPlayed')?.value;
  if (!Array.isArray(own) || !Array.isArray(opp) || !games) throw new Error("ESPN sent season stats we can't read");
  return { games, offense: seasonSide(own, games), defense: seasonSide(opp, games) };
}

// ---- leaders ----------------------------------------------------------------------------------------------------

export interface Leader {
  id: string;
  name: string;
  /** "QB", "WR"; '' when ESPN has none. */
  position: string;
  /** "3,333 yds" */
  value: string;
  /** "20 TD · 10 INT · 85.8 rating" */
  line: string;
}

export interface LeaderGroup {
  title: string;
  leaders: Leader[];
}

interface RawLeader {
  athlete?: { id?: string; displayName?: string; position?: { abbreviation?: string } };
  statistics?: { name?: string; stats?: { name?: string; value?: number; displayValue?: string }[] }[];
}
interface RawLeaders {
  results?: { name?: string; leaders?: RawLeader[] }[];
}

interface LeaderDef {
  title: string;
  /** ESPN's category, and the block of a player's numbers to read. */
  from: string;
  block?: string;
  by: string;
  /** After the number; '' where the group's name already says it. */
  unit: string;
  show: number;
  /** [stat, what follows it] */
  line: [string, string][];
}

const LEADERS: LeaderDef[] = [
  { title: 'Passing', from: 'passing', by: 'passingYards', unit: 'yds', show: 1, line: [['passingTouchdowns', 'TD'], ['interceptions', 'INT'], ['QBRating', 'rating']] },
  { title: 'Rushing', from: 'rushing', by: 'rushingYards', unit: 'yds', show: 2, line: [['rushingAttempts', 'car'], ['yardsPerRushAttempt', 'avg'], ['rushingTouchdowns', 'TD']] },
  { title: 'Receiving', from: 'receiving', by: 'receivingYards', unit: 'yds', show: 3, line: [['receptions', 'rec'], ['receivingTargets', 'tgt'], ['receivingTouchdowns', 'TD']] },
  { title: 'Sacks', from: 'defensive', by: 'sacks', unit: '', show: 2, line: [['tacklesForLoss', 'TFL'], ['totalTackles', 'tkl']] },
  { title: 'Interceptions', from: 'defensive', block: 'defensiveInterceptions', by: 'interceptions', unit: '', show: 2, line: [['interceptionYards', 'yds']] },
  { title: 'Tackles', from: 'defensive', by: 'totalTackles', unit: '', show: 1, line: [['soloTackles', 'solo'], ['tacklesForLoss', 'TFL']] },
  { title: 'Kicking', from: 'kicking', by: 'fieldGoalsMade', unit: 'FG', show: 1, line: [['fieldGoalPct', '%'], ['longFieldGoalMade', 'long']] },
  { title: 'Punting', from: 'punting', by: 'punts', unit: '', show: 1, line: [['grossAvgPuntYards', 'avg'], ['puntsInside20', 'inside 20']] },
];

/** Every number the leaders read, for the offline copy (scripts/snapshot-teams.ts keeps only these). */
export const LEADER_STATS: ReadonlySet<string> = new Set(LEADERS.flatMap((d) => [d.by, ...d.line.map(([stat]) => stat)]));

/** The team's leaders by position group, busiest first; a group nobody has a number in is left out. */
export function readLeaders(x: unknown): LeaderGroup[] {
  const cats = (x as RawLeaders)?.results;
  if (!Array.isArray(cats)) throw new Error("ESPN sent team leaders we can't read");
  return LEADERS.map((d) => {
    const rows = (cats.find((c) => c.name === d.from)?.leaders ?? []).flatMap((l) => {
      const stats = l.statistics?.find((s) => s.name === (d.block ?? d.from))?.stats;
      const stat = (n: string) => stats?.find((s) => s.name === n);
      const top = stat(d.by);
      if (!l.athlete?.id || !l.athlete.displayName || !top?.value) return [];
      const line = d.line.flatMap(([n, unit]) => {
        const v = stat(n)?.displayValue;
        return v == null ? [] : [unit === '%' ? `${v}%` : `${v} ${unit}`];
      });
      return [
        {
          sort: top.value,
          leader: { id: l.athlete.id, name: l.athlete.displayName, position: l.athlete.position?.abbreviation ?? '', value: `${top.displayValue ?? top.value} ${d.unit}`.trim(), line: line.join(' · ') },
        },
      ];
    });
    return { title: d.title, leaders: rows.sort((a, b) => b.sort - a.sort).slice(0, d.show).map((r) => r.leader) };
  }).filter((g) => g.leaders.length > 0);
}
