// Which streamers' VODs a finished game has. Two data files, both content, not code:
//   public/data/streamers.json        the streamers: name, short label, YouTube channel id and handle, team
//   public/data/vods/<event id>.json  one game's VODs: video id, channel id, stream start, length
// plus the links a viewer pasted on this device (localStorage, per game). The readers refuse a file in the wrong shape
// as a whole, and drop a bad entry with a console line, so a typo never silently becomes a wrong ▶.
import { asVideoId, type VideoId } from './youtube';

export const DATA_VERSION = 1;

export interface Streamer {
  /** YouTube's channel id ("UC" and 22 more): YouTube's own key (see the note on VideoId in ./youtube). */
  channelId: string;
  name: string;
  /** A few letters for the ▶ buttons ("Grossi"). */
  short: string;
  /** "@TomGrossiComedy": how a pasted link's channel is matched to the list. */
  handle: string;
  /** The team they root for, as ESPN abbreviates it ("PIT"); shown beside their name. */
  team: string | null;
}

/** Where a VOD on the page came from: the game's data file, or a link the viewer pasted on this device. */
export type VodSource = 'seeded' | 'pasted';

export interface Vod {
  videoId: VideoId;
  name: string;
  short: string;
  team: string | null;
  title: string | null;
  /** When the stream went live (ISO), for the rough guess; null for a pasted link. */
  streamStart: string | null;
  lengthSec: number | null;
  source: VodSource;
}

const CHANNEL_ID = /^UC[\w-]{22}$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const goodIso = (s: unknown): s is string => typeof s === 'string' && Number.isFinite(new Date(s).getTime()) && /T.*(Z|[+-]\d\d:?\d\d)$/.test(s);

export type Read<T> = { ok: true; value: T; dropped: string[] } | { ok: false; problem: string };

/** streamers.json, read. Refused whole when it isn't `{version: 1, streamers: [...]}`; an entry without a channel id,
 *  name, short label or handle is dropped and named in `dropped`. */
export function readStreamers(raw: unknown): Read<Streamer[]> {
  if (!isObj(raw)) return { ok: false, problem: 'not an object' };
  if (raw.version !== DATA_VERSION) return { ok: false, problem: `version ${String(raw.version)}, expected ${DATA_VERSION}` };
  if (!Array.isArray(raw.streamers)) return { ok: false, problem: 'no streamers list' };
  const out: Streamer[] = [];
  const dropped: string[] = [];
  raw.streamers.forEach((s, i) => {
    if (!isObj(s) || typeof s.channelId !== 'string' || !CHANNEL_ID.test(s.channelId)) return dropped.push(`entry ${i}: no valid channelId`);
    if (typeof s.name !== 'string' || !s.name || typeof s.short !== 'string' || !s.short) return dropped.push(`${s.channelId}: no name or short`);
    if (typeof s.handle !== 'string' || !/^@[\w.-]+$/.test(s.handle)) return dropped.push(`${s.channelId}: no valid handle`);
    if (out.some((o) => o.channelId === s.channelId)) return dropped.push(`${s.channelId}: listed twice`);
    out.push({ channelId: s.channelId, name: s.name, short: s.short, handle: s.handle, team: typeof s.team === 'string' && s.team ? s.team : null });
  });
  return { ok: true, value: out, dropped };
}

/** One game's VOD file, read against the streamer list. Refused whole when it isn't `{version: 1, event, vods: [...]}`
 *  or names another game; a VOD with a bad video id, an unknown channel, an unreadable start time or length, or listed
 *  twice is dropped and named in `dropped`. */
export function readVodFile(raw: unknown, eventId: string, streamers: readonly Streamer[]): Read<Vod[]> {
  if (!isObj(raw)) return { ok: false, problem: 'not an object' };
  if (raw.version !== DATA_VERSION) return { ok: false, problem: `version ${String(raw.version)}, expected ${DATA_VERSION}` };
  if (raw.event !== eventId) return { ok: false, problem: `it is for event ${String(raw.event)}, not ${eventId}` };
  if (!Array.isArray(raw.vods)) return { ok: false, problem: 'no vods list' };
  const out: Vod[] = [];
  const dropped: string[] = [];
  raw.vods.forEach((v, i) => {
    if (!isObj(v)) return dropped.push(`entry ${i}: not an object`);
    const videoId = asVideoId(v.videoId);
    if (!videoId) return dropped.push(`entry ${i}: no valid videoId`);
    const s = streamers.find((x) => x.channelId === v.channelId);
    if (!s) return dropped.push(`${videoId}: channel ${String(v.channelId)} is not in streamers.json`);
    if (v.streamStart != null && !goodIso(v.streamStart)) return dropped.push(`${videoId}: streamStart is not an ISO time with a zone`);
    if (v.lengthSec != null && !(typeof v.lengthSec === 'number' && Number.isFinite(v.lengthSec) && v.lengthSec > 0)) return dropped.push(`${videoId}: lengthSec is not a positive number`);
    if (out.some((o) => o.videoId === videoId)) return dropped.push(`${videoId}: listed twice`);
    out.push({
      videoId,
      name: s.name,
      short: s.short,
      team: s.team,
      title: typeof v.title === 'string' ? v.title : null,
      streamStart: (v.streamStart as string | undefined) ?? null,
      lengthSec: (v.lengthSec as number | undefined) ?? null,
      source: 'seeded',
    });
  });
  return { ok: true, value: out, dropped };
}

// ---- links pasted on this device --------------------------------------------------------------------------------

export interface Pasted {
  videoId: VideoId;
  title: string;
  channelName: string;
  /** "@handle" or "UC..." from oEmbed, to match the streamer list. */
  channelKey: string | null;
}

export const pastedKey = (eventId: string) => `gridiron:vods:${eventId}`;

/** Saved pasted links, or none. Unreadable entries are dropped with a console line. */
export function parsePasted(raw: string | null): Pasted[] {
  if (raw == null) return [];
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch (e) {
    console.warn('Gridiron: the saved reaction links are unreadable; starting without them', e);
    return [];
  }
  if (!Array.isArray(v)) {
    console.warn('Gridiron: the saved reaction links are not a list; starting without them');
    return [];
  }
  const out = v.filter((p): p is Pasted => isObj(p) && !!asVideoId(p.videoId) && typeof p.title === 'string' && typeof p.channelName === 'string');
  if (out.length < v.length) console.warn(`Gridiron: dropped ${v.length - out.length} unreadable saved reaction link(s)`);
  return out.map((p) => ({ ...p, channelKey: typeof p.channelKey === 'string' ? p.channelKey : null }));
}

/** A pasted link as a VOD on the page: named after the streamer list's entry when its channel is on it. */
export function pastedVod(p: Pasted, streamers: readonly Streamer[]): Vod {
  const k = p.channelKey?.toLowerCase();
  const s = k ? streamers.find((x) => x.handle.toLowerCase() === k || x.channelId.toLowerCase() === k) : undefined;
  return {
    videoId: p.videoId,
    name: s?.name ?? p.channelName,
    short: s?.short ?? shortName(p.channelName),
    team: s?.team ?? null,
    title: p.title,
    streamStart: null,
    lengthSec: null,
    source: 'pasted',
  };
}

/** A channel's name cut to a button's width: its first word, at most 10 letters. */
export function shortName(name: string): string {
  const w = name.trim().split(/\s+/)[0] ?? name;
  return w.length > 10 ? `${w.slice(0, 9)}…` : w || '?';
}

/** The game's VODs: the data file's, then the pasted ones it doesn't already have. */
export function mergeVods(seeded: readonly Vod[], pasted: readonly Pasted[], streamers: readonly Streamer[]): Vod[] {
  return [...seeded, ...pasted.filter((p) => !seeded.some((s) => s.videoId === p.videoId)).map((p) => pastedVod(p, streamers))];
}

// ---- loading the files ------------------------------------------------------------------------------------------

const said = new Set<string>();
function sayOnce(level: 'info' | 'warn' | 'error', key: string, msg: string) {
  if (said.has(key)) return;
  said.add(key);
  console[level](msg);
}

async function getData(path: string): Promise<{ status: 'ok'; json: unknown } | { status: 'missing' } | { status: 'failed'; why: string }> {
  try {
    const r = await fetch(path);
    if (r.status === 404) return { status: 'missing' };
    if (!r.ok) return { status: 'failed', why: `answered ${r.status}` };
    return { status: 'ok', json: await r.json() };
  } catch (e) {
    return { status: 'failed', why: e instanceof Error ? e.message : String(e) };
  }
}

let streamersPromise: Promise<Streamer[]> | null = null;

/** The streamer list; empty (with a console line) when the file is missing or refused. Retried on the next call after a miss. */
export function getStreamers(): Promise<Streamer[]> {
  streamersPromise ??= getData('./data/streamers.json').then((r) => {
    if (r.status !== 'ok') {
      sayOnce('warn', 'streamers', `Gridiron: no streamer list (data/streamers.json ${r.status === 'missing' ? 'is missing' : r.why}); pasted reaction links show under their channel's name`);
      streamersPromise = null;
      return [];
    }
    const read = readStreamers(r.json);
    if (!read.ok) {
      sayOnce('warn', 'streamers', `Gridiron: data/streamers.json is refused (${read.problem}); pasted reaction links show under their channel's name`);
      return [];
    }
    for (const d of read.dropped) sayOnce('warn', `streamers:${d}`, `Gridiron: data/streamers.json: ${d}; that entry is left out`);
    return read.value;
  });
  return streamersPromise;
}

/** One game's VODs from its data file; empty when it has none (a quiet console line) or the file is refused (a loud one). */
export async function getGameVods(eventId: string, streamers: readonly Streamer[]): Promise<Vod[]> {
  const path = `./data/vods/${encodeURIComponent(eventId)}.json`;
  const r = await getData(path);
  if (r.status === 'missing') {
    sayOnce('info', `vods:${eventId}`, `Gridiron: no streamer VODs on file for game ${eventId}; a pasted link adds one`);
    return [];
  }
  if (r.status === 'failed') {
    sayOnce('warn', `vods:${eventId}`, `Gridiron: couldn't load ${path} (${r.why}); only pasted reaction links show`);
    return [];
  }
  const read = readVodFile(r.json, eventId, streamers);
  if (!read.ok) {
    sayOnce('error', `vods:${eventId}`, `Gridiron: ${path} is refused (${read.problem}); only pasted reaction links show`);
    return [];
  }
  for (const d of read.dropped) sayOnce('warn', `vods:${eventId}:${d}`, `Gridiron: ${path}: ${d}; that VOD is left out`);
  return read.value;
}
