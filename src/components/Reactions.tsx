// Streamer reactions on a finished game's Story tab: a ▶ per streamer on each big moment, a player docked above the
// bottom bar with a streamer switcher and "Sync here", and a fold that lists the game's VODs and takes a pasted link.
// The sync arithmetic: ../reactions/sync. Nothing loads from YouTube until a ▶ is tapped or a link is added.
import { useEffect, useState } from 'preact/hooks';
import type { Game, Play } from '../espn/model';
import { periodLabel } from '../espn/model';
import type { Reactions } from '../hooks/useReactions';
import { useHeight } from '../hooks/usePoll';
import { seekFor, type Anchor } from '../reactions/sync';
import type { Vod } from '../reactions/vods';
import { watchHref, type VideoId } from '../reactions/youtube';
import { LEAD_SEC } from '../tuning';
import { startMuted, YtPlayer, type PlayerInfo, type SeekReq } from './YtPlayer';

/** How a ▶ places its seek: from a sync, the rough guess from the stream's start, or neither yet (a pasted link). */
export type SeekKind = 'synced' | 'guess' | 'unset';

export interface Target {
  sec: number;
  kind: SeekKind;
}

const warnedNoClock = new Set<string>();
const warnedGone = new Set<string>();

/** Where a play's ▶ for one VOD seeks, and how it got there. A pasted VOD with no sync opens at its start. */
export function targetFor(play: Play, vod: Vod, anchors: readonly Anchor[]): Target {
  const s = seekFor(play.wallclock, anchors, vod.streamStart, vod.lengthSec);
  if (s) return { sec: s.sec, kind: s.synced ? 'synced' : 'guess' };
  const readable = !!play.wallclock && Number.isFinite(new Date(play.wallclock).getTime());
  if (!readable && !warnedNoClock.has(play.id)) {
    warnedNoClock.add(play.id);
    console.warn(`Gridiron: play ${play.id} has ${play.wallclock ? `an unreadable wallclock (${play.wallclock})` : 'no wallclock'} from ESPN; its reaction ▶ opens the VOD at its start`);
  }
  return { sec: 0, kind: 'unset' };
}

export interface ReactOpen {
  playId: string;
  videoId: VideoId;
  seek: SeekReq;
}

const KIND_NOTE: Record<SeekKind, string> = {
  synced: `Synced: lands ${LEAD_SEC} s before the reaction.`,
  guess: "Rough guess from the stream's start time. Find the reaction, then tap Sync here.",
  unset: "Not synced yet. Scrub to this play's reaction, then tap Sync here.",
};

const KIND_TITLE: Record<SeekKind, string> = {
  synced: 'synced',
  guess: 'rough guess, not synced yet',
  unset: 'not synced yet; opens at the start of the VOD',
};

export const fmtVod = (s: number): string => {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** One ▶ per streamer for a big moment's row. */
export function ReactButtons({ play, r, onGo }: { play: Play; r: Reactions; onGo: (videoId: VideoId) => void }) {
  if (!r.vods.length) return null;
  return (
    <div class="kp-react" role="group" aria-label="Streamer reactions">
      {r.vods.map((v) => {
        const t = targetFor(play, v, r.anchors[v.videoId] ?? []);
        return (
          <button
            key={v.videoId}
            type="button"
            class={`react-go is-${t.kind}`}
            onClick={(e) => {
              e.stopPropagation();
              onGo(v.videoId);
            }}
            title={`${v.name}'s reaction at ${fmtVod(t.sec)} (${KIND_TITLE[t.kind]})`}
            aria-label={`${v.name}'s reaction, ${KIND_TITLE[t.kind]}`}
          >
            <span class="react-tri" aria-hidden="true" />
            {t.kind !== 'synced' && <span class="react-approx" aria-hidden="true">~</span>}
            {v.short}
          </button>
        );
      })}
    </div>
  );
}

/** The player, docked above the bottom bar: the moment, the streamers to switch between, Sync here. */
export function ReactPanel({
  g,
  r,
  open,
  onOpen,
  onClose,
  onHeight,
}: {
  g: Game;
  r: Reactions;
  open: ReactOpen;
  onOpen: (o: ReactOpen) => void;
  onClose: () => void;
  /** The panel's height, so the page leaves that much room under the list. */
  onHeight: (px: number) => void;
}) {
  const [info, setInfo] = useState<PlayerInfo>({ currentTime: null, duration: null, muted: null });
  const [muted] = useState(startMuted);
  const [boxRef, h] = useHeight<HTMLElement>();
  useEffect(() => onHeight(h), [h]);
  // A new seek (another play, or the same play again) forgets the old position until the player reports the new one,
  // so Sync here can't pin this play to where the last one was.
  useEffect(() => setInfo((i) => ({ ...i, currentTime: null })), [open.seek.n]);
  const play = g.plays.find((p) => p.id === open.playId);
  const vod = r.vods.find((v) => v.videoId === open.videoId);
  if (!play || !vod) {
    // GamePage closes the player when its VOD goes; a replay cut that no longer reaches the play lands here too.
    if (!warnedGone.has(`${open.playId}:${open.videoId}`)) {
      warnedGone.add(`${open.playId}:${open.videoId}`);
      console.warn(`Gridiron: the reaction player's ${!play ? `play ${open.playId} isn't in the game as shown` : `video ${open.videoId} is no longer listed`}; the player is hidden`);
    }
    return null;
  }
  const anchors = r.anchors[vod.videoId] ?? [];
  const t = targetFor(play, vod, anchors);
  const go = (v: Vod) => {
    if (v.videoId === vod.videoId) return;
    setInfo({ currentTime: null, duration: null, muted: null });
    onOpen({ playId: play.id, videoId: v.videoId, seek: { sec: targetFor(play, v, r.anchors[v.videoId] ?? []).sec, n: open.seek.n + 1 } });
  };
  const canSync = info.currentTime != null && !!play.wallclock;
  const synced = anchors.length > 0;
  return (
    <aside class="react-panel" aria-label="Streamer reaction" ref={boxRef}>
      <div class="react-video">
        {/* A new video is a new frame; the same video seeks in place. */}
        <YtPlayer key={vod.videoId} videoId={vod.videoId} seek={open.seek} title={`${vod.name}: ${vod.title ?? 'stream VOD'}`} muted={muted} onInfo={setInfo} />
      </div>
      <div class="react-side">
        <div class="react-head">
          <b>
            {periodLabel(play.period)} {play.clock}
          </b>
          <span class="react-who">{vod.name}</span>
          <button type="button" class="react-close" onClick={onClose} aria-label="Close the player" title="Close the player">
            ×
          </button>
        </div>
        <p class={`react-note is-${t.kind}`}>{KIND_NOTE[t.kind]}</p>
        <div class="react-actions">
          <button
            type="button"
            class="react-sync"
            disabled={!canSync}
            title={canSync ? `Pin this play to ${fmtVod(info.currentTime!)} in ${vod.name}'s VOD` : !play.wallclock ? 'ESPN gave this play no time of day, so it cannot anchor a sync' : 'Waiting for the player to report its position'}
            onClick={() => canSync && r.sync(vod.videoId, { playWallclock: play.wallclock!, vodSeconds: info.currentTime! })}
          >
            {synced ? 'Re-sync here' : 'Sync here'}
            {info.currentTime != null && <span class="react-at"> {fmtVod(info.currentTime)}</span>}
          </button>
          <a class="react-yt" href={watchHref(vod.videoId, info.currentTime ?? t.sec)} target="_blank" rel="noopener noreferrer">
            YouTube
          </a>
        </div>
      </div>
      {r.vods.length > 1 && (
        <div class="react-tabs" role="group" aria-label="Watch it on">
          {r.vods.map((v) => (
            <button key={v.videoId} type="button" class={`react-tab${v.videoId === vod.videoId ? ' is-on' : ''}`} aria-pressed={v.videoId === vod.videoId} onClick={() => go(v)}>
              {v.short}
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}

/** The game's VODs, each with its sync state, and a box to paste another. */
export function ReactionsList({ r }: { r: Reactions }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy || !link.trim()) return;
    setBusy(true);
    setProblem(null);
    const why = await r.add(link);
    setBusy(false);
    if (why) setProblem(why);
    else setLink('');
  };
  return (
    <div class="reactions">
      {r.loading ? (
        <p class="empty">Loading the streamers…</p>
      ) : r.vods.length ? (
        <ul class="react-list">
          {r.vods.map((v) => {
            const n = (r.anchors[v.videoId] ?? []).length;
            return (
              <li key={v.videoId} class="react-vod">
                <div class="react-vod-head">
                  <b>{v.name}</b>
                  {v.team && <span class="react-team">{v.team} fan</span>}
                  <span class={`react-state${n ? ' is-synced' : ''}`}>{n ? `Synced · ${n} point${n === 1 ? '' : 's'}` : v.streamStart ? 'Rough guess' : 'Not synced'}</span>
                </div>
                {v.title && <div class="react-title">{v.title}</div>}
                {(n > 0 || v.source === 'pasted') && (
                  <div class="react-vod-actions">
                    {n > 0 && (
                      <button type="button" class="react-link" onClick={() => r.clearSync(v.videoId)}>
                        Clear sync
                      </button>
                    )}
                    {v.source === 'pasted' && (
                      <button type="button" class="react-link" onClick={() => r.remove(v.videoId)}>
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p class="sec-note">No streamer VODs for this game yet. Paste one below.</p>
      )}
      <form class="react-add" onSubmit={submit}>
        <input
          class="react-input"
          type="url"
          inputMode="url"
          placeholder="Paste a YouTube VOD link"
          value={link}
          onInput={(e) => setLink((e.target as HTMLInputElement).value)}
          aria-label="YouTube VOD link"
        />
        <button type="submit" class="react-add-btn" disabled={busy || !link.trim()}>
          {busy ? 'Checking…' : 'Add'}
        </button>
      </form>
      {problem && (
        <p class="react-problem" role="alert">
          {problem}
        </p>
      )}
      <p class="sec-note">
        Tap a ▶ on a big moment to watch that streamer react. A ▶ marked ~ is a rough guess: find the reaction in the player and tap Sync here, and every other
        play lines up. If a stream dropped out partway, tap Re-sync here on a later play. Videos play from YouTube; nothing loads from it until you tap.
      </p>
    </div>
  );
}
