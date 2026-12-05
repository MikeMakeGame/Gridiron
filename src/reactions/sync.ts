// Where in a streamer's VOD a play's reaction sits. Pure functions, no page: ../../test/reactions.test.ts.
//
// A VOD's clock is the streamer's own clock, so a play at real time W sits near VOD second (W - stream start), plus
// the streamer's TV lag. With no sync that is the rough guess. "Sync here" pins one play to the VOD second where the
// viewer found its reaction (an anchor); every other play is then anchored + (its wallclock - the anchor's). A VOD can
// drop minutes mid-stream (a reconnect: one of DEN @ PIT's VODs is 117 s shorter than its live span), so a later
// "Re-sync here" adds a second anchor, and each play uses the latest anchor at or before it.
import { GUESS_LEAD_SEC, LEAD_SEC } from '../tuning';

/** One "Sync here": the play's wallclock (ESPN's, ISO) and the VOD second the viewer found its reaction at. */
export interface Anchor {
  playWallclock: string;
  vodSeconds: number;
}

export interface Seek {
  /** The VOD second to seek to. */
  sec: number;
  /** Placed from an anchor (true) or the rough guess from the stream's start time (false). */
  synced: boolean;
}

const ms = (iso: string): number => new Date(iso).getTime();

/** The anchor a play at `playMs` uses: the latest at or before it, else the first. Null with no anchors. */
export function pickAnchor(anchors: readonly Anchor[], playMs: number): Anchor | null {
  let best: Anchor | null = null;
  let first: Anchor | null = null;
  for (const a of anchors) {
    const t = ms(a.playWallclock);
    if (!Number.isFinite(t)) continue;
    if (!first || t < ms(first.playWallclock)) first = a;
    if (t <= playMs && (!best || t > ms(best.playWallclock))) best = a;
  }
  return best ?? first;
}

/** Keeps a second between 0 and the VOD's length, when that is known. */
export function clampVod(sec: number, lengthSec: number | null | undefined): number {
  const hi = lengthSec != null && Number.isFinite(lengthSec) && lengthSec > 0 ? lengthSec : Infinity;
  return Math.min(hi, Math.max(0, sec));
}

/**
 * Where a play's ▶ seeks in one VOD. From an anchor when there is one: anchorVod + (play - anchorPlay) - LEAD_SEC.
 * Else the rough guess, play - streamStart - GUESS_LEAD_SEC. Null when neither is known (a pasted VOD not yet synced)
 * or the play has no readable wallclock; the caller says why.
 */
export function seekFor(
  playWallclock: string | null,
  anchors: readonly Anchor[],
  streamStart: string | null,
  lengthSec: number | null,
  lead: number = LEAD_SEC,
): Seek | null {
  if (!playWallclock) return null;
  const p = ms(playWallclock);
  if (!Number.isFinite(p)) return null;
  const a = pickAnchor(anchors, p);
  if (a) return { sec: clampVod(a.vodSeconds + (p - ms(a.playWallclock)) / 1000 - lead, lengthSec), synced: true };
  if (!streamStart) return null;
  const s = ms(streamStart);
  if (!Number.isFinite(s)) return null;
  return { sec: clampVod((p - s) / 1000 - GUESS_LEAD_SEC, lengthSec), synced: false };
}

/** The anchors with one more "Sync here". A second sync on the same play replaces its first; kept in play order. */
export function withAnchor(anchors: readonly Anchor[], next: Anchor): Anchor[] {
  return [...anchors.filter((a) => a.playWallclock !== next.playWallclock), next].sort((x, y) => ms(x.playWallclock) - ms(y.playWallclock));
}

// ---- saved per game + video in this browser --------------------------------------------------------------------

/** The storage key for one VOD's anchors in one game. */
export const anchorKey = (eventId: string, videoId: string) => `gridiron:sync:${eventId}:${videoId}`;

/** Saved anchors, or none when nothing (or nothing readable) is saved. A bad entry is dropped with a console line. */
export function parseAnchors(raw: string | null): Anchor[] {
  if (raw == null) return [];
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch (e) {
    console.warn('Gridiron: a saved reaction sync is unreadable; starting this VOD unsynced', e);
    return [];
  }
  if (!Array.isArray(v)) {
    console.warn('Gridiron: a saved reaction sync is not a list; starting this VOD unsynced');
    return [];
  }
  const out = v.filter(
    (a): a is Anchor =>
      !!a && typeof a === 'object' && typeof a.playWallclock === 'string' && Number.isFinite(ms(a.playWallclock)) && typeof a.vodSeconds === 'number' && Number.isFinite(a.vodSeconds) && a.vodSeconds >= 0,
  );
  if (out.length < v.length) console.warn(`Gridiron: dropped ${v.length - out.length} unreadable reaction sync point(s)`);
  return out.sort((x, y) => ms(x.playWallclock) - ms(y.playWallclock));
}

export const serializeAnchors = (anchors: readonly Anchor[]): string => JSON.stringify(anchors);
