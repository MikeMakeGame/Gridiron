// Every network read in one place. Live mode reads ESPN directly (CORS is open);
// snapshot mode (the offline build) reads JSON bundled next to the page.
import type { EspnEvent, EspnScoreboard, EspnSummary } from './types';
import type { EpTable } from '../stats/ep';
import { baselinesProblem, type Baselines } from '../stats/baselines';
import { RetryAfterError, retryAfterMs, SLOW_DOWN_MS } from '../hooks/poller';

export const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
export const SNAPSHOT = import.meta.env.MODE === 'snapshot';

// One cooldown for the whole tab: when ESPN pushes back on any request, every poller waits it out, new ones too.
let espnNotBefore = 0;
const slowDown = (ms: number) =>
  `ESPN asked us to slow down; trying again ${ms < 60_000 ? 'shortly' : `in ${Math.round(ms / 60_000)} min`}`;

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const early = espnNotBefore - Date.now();
  if (early > 0) throw new RetryAfterError(slowDown(early), early); // no request goes out
  // The pill and the page show these messages, so a browser's own wording ("Failed to fetch", "Unexpected token <")
  // becomes a sentence; the raw error goes to the console.
  let r: Response;
  try {
    r = await fetch(url, { signal });
  } catch (e) {
    if (signal?.aborted) throw e; // abandoned on purpose (a refresh, a timeout, leaving the page): not an error to show
    console.warn(`Gridiron: couldn't reach ${url}`, e);
    throw new Error("Couldn't reach ESPN (offline?)");
  }
  // The hard, tab-wide cooldown is for a 429 (always "slow down": its Retry-After, else five minutes) and for any
  // explicit Retry-After; never over an hour, and "Retry-After: 0" is no wait at all. A 503 without one is a busy
  // server, not a request to back off for minutes: it takes the normal error backoff (15, 30, 60 s and up).
  const asked = retryAfterMs(r.headers.get('Retry-After'), Date.now());
  if (r.status === 429 || (r.status === 503 && asked != null)) {
    const wait = asked ?? SLOW_DOWN_MS; // only a 429 can arrive here without one
    espnNotBefore = Math.max(espnNotBefore, Date.now() + wait);
    throw new RetryAfterError(slowDown(wait), wait);
  }
  if (r.status === 503) throw new Error('ESPN is busy right now (503)');
  if (!r.ok) throw new Error(`ESPN answered ${r.status}`);
  try {
    return (await r.json()) as T;
  } catch (e) {
    if (signal?.aborted) throw e;
    console.warn(`Gridiron: ${url} answered with something that isn't JSON`, e);
    throw new Error("ESPN sent a page we can't read");
  }
}

/** A 200 with the wrong shape is an error, so it never replaces good data on screen. */
export function checkSummary(s: unknown): EspnSummary {
  const c = (s as EspnSummary)?.header?.competitions?.[0];
  if (!c || !Array.isArray(c.competitors) || c.competitors.length !== 2 || !c.status?.type?.state)
    throw new Error("ESPN sent a game page we can't read");
  if (!c.competitors.some((x) => x.homeAway === 'home') || !c.competitors.some((x) => x.homeAway === 'away'))
    throw new Error("ESPN sent a game page we can't read");
  return s as EspnSummary;
}

const loggedEvents = new Set<string>();

/** What a tile needs: an id, a state, and a home and an away side that each name a team. */
function readableEvent(e: EspnEvent | null | undefined): boolean {
  const c = e?.competitions?.[0];
  if (!e?.id || !e.status?.type?.state || !Array.isArray(c?.competitors) || c.competitors.length !== 2) return false;
  return ['home', 'away'].every((side) => c.competitors.some((x) => x?.homeAway === side && x.team?.abbreviation));
}

/** One game that can't be read is left out (logged once) and the week stays; a week where none reads is an error. */
export function checkScoreboard(s: unknown): EspnScoreboard {
  const ev = (s as EspnScoreboard)?.events;
  if (!Array.isArray(ev)) throw new Error("ESPN sent a scoreboard we can't read");
  const events = ev.filter((e) => {
    if (readableEvent(e)) return true;
    const id = String(e?.id);
    if (!loggedEvents.has(id)) console.warn(`Gridiron: ESPN sent a game the scoreboard can't read (id ${id}); it is left out and the rest of the week shows`);
    loggedEvents.add(id);
    return false;
  });
  if (ev.length && !events.length) throw new Error("ESPN sent a scoreboard we can't read");
  return { ...(s as EspnScoreboard), events };
}

export async function getOptional<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) {
      if (r.status !== 404) console.warn(`Gridiron: ${url} answered ${r.status}`);
      return null;
    }
    return (await r.json()) as T;
  } catch (e) {
    console.warn(`Gridiron: couldn't load ${url}`, e);
    return null;
  }
}

export interface WeekRef {
  season: number;
  seasonType: number;
  week: number;
}

export function scoreboardUrl(ref?: WeekRef): string {
  if (SNAPSHOT) return './snap/scoreboard.json';
  if (!ref) return `${ESPN}/scoreboard`;
  return `${ESPN}/scoreboard?dates=${ref.season}&seasontype=${ref.seasonType}&week=${ref.week}`;
}

export async function getScoreboard(ref: WeekRef | undefined, signal?: AbortSignal): Promise<EspnScoreboard> {
  return checkScoreboard(await getJson<unknown>(scoreboardUrl(ref), signal));
}

/** The scoreboard for one calendar day (US Eastern, as ESPN files games), e.g. the day of the game being viewed. */
export async function getScoreboardForDay(isoDate: string, signal?: AbortSignal): Promise<EspnScoreboard> {
  if (SNAPSHOT) return getScoreboard(undefined, signal);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(isoDate))
    .replace(/-/g, '');
  return checkScoreboard(await getJson<unknown>(`${ESPN}/scoreboard?dates=${day}`, signal));
}

export async function getSummary(id: string, signal?: AbortSignal): Promise<EspnSummary> {
  const url = SNAPSHOT ? `./snap/summary-${id}.json` : `${ESPN}/summary?event=${encodeURIComponent(id)}`;
  return checkSummary(await getJson<unknown>(url, signal));
}

// Cached once it loads; a miss is retried on the next call, so a late-arriving table still gets picked up.
let epPromise: Promise<EpTable | null> | null = null;
export function getEpTable(): Promise<EpTable | null> {
  epPromise ??= getOptional<EpTable>('./data/ep_table.json').then((t) => {
    if (!t) epPromise = null;
    return t;
  });
  return epPromise;
}

export interface AdvancedTeam {
  abbr: string;
  plays: number;
  dropbacks: number;
  rushes: number;
  epa_play: number;
  pass_epa: number;
  rush_epa: number;
  success: number;
  pass_success: number;
  rush_success: number;
  early_epa: number;
  proe: number | null;
  explosive_rate: number;
}

export interface AdvancedQb {
  side: 'home' | 'away';
  name: string;
  dropbacks: number;
  epa_db: number;
  cpoe: number | null;
  adot: number | null;
  yac_share: number | null;
}

export interface AdvancedPlay {
  side: 'home' | 'away';
  qtr: number;
  clock: string;
  down: number | null;
  ydstogo: number | null;
  desc: string;
  epa: number;
  wpa: number | null;
}

export interface AdvancedGame {
  game_id: string;
  espn: string;
  built: string;
  source: string;
  home: AdvancedTeam;
  away: AdvancedTeam;
  qbs: AdvancedQb[];
  top_epa: AdvancedPlay[];
  top_wpa: AdvancedPlay[];
}

export interface Calibration {
  built: string;
  games: number;
  teamGames: number;
  mae: number;
  bias: number;
  p90: number;
  max: number;
  byCut?: { cut: string; teamGames: number; mae: number; p90: number; bias: number; baselineMae: number }[];
}

let calPromise: Promise<Calibration | null> | null = null;
export function getCalibration(): Promise<Calibration | null> {
  calPromise ??= getOptional<Calibration>('./data/calibration.json').then((c) => {
    if (!c) calPromise = null;
    return c;
  });
  return calPromise;
}

// League averages (scripts/nflverse_build.py). Optional like the EP table: without it there are no average markers,
// and the standouts score uses its built-in weights. A miss is retried on the next call.
let basePromise: Promise<Baselines | null> | null = null;
export function getBaselines(): Promise<Baselines | null> {
  basePromise ??= getOptional<unknown>('./data/baselines.json').then((b) => {
    const problem = b == null ? 'no file' : baselinesProblem(b);
    if (problem) {
      console.warn(`Gridiron: no league averages (data/baselines.json: ${problem}); stats show without average markers`);
      basePromise = null;
      return null;
    }
    return b as Baselines;
  });
  return basePromise;
}

const advanced = new Map<string, Promise<AdvancedGame | null>>();

/** A game's nflverse numbers, or null until the nightly file lands. One request serves every tab that asks (also
 *  while it is in flight); a miss isn't kept, so the next ask looks again. */
export function getAdvanced(espnId: string): Promise<AdvancedGame | null> {
  let p = advanced.get(espnId);
  if (!p) {
    p = getOptional<AdvancedGame>(`./data/games/${encodeURIComponent(espnId)}.json`).then((a) => {
      if (!a) advanced.delete(espnId);
      return a;
    });
    advanced.set(espnId, p);
  }
  return p;
}
