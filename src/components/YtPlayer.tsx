// One YouTube player, in YouTube's no-cookie frame, driven by window messages: the same messages YouTube's own IFrame
// API script sends, so the page loads no script from YouTube (../espn/hosts). The frame mounts
// only when the viewer taps a ▶. It reports the player's current time and length back (`onInfo`), and seeks when
// `seek.n` changes.
import { useEffect, useRef } from 'preact/hooks';
import { YT_PLAYER_ORIGIN, youtubeEmbedSrc } from '../espn/hosts';
import type { VideoId } from '../reactions/youtube';
import { PLAYER_HELLO_MS, PLAYER_HELLO_TRIES } from '../tuning';

export interface PlayerInfo {
  /** The player's position, seconds; null until it reports. */
  currentTime: number | null;
  duration: number | null;
  muted: boolean | null;
}

/** A seek request: `n` changes on every tap, so tapping the same moment twice seeks twice. */
export interface SeekReq {
  sec: number;
  n: number;
}

/** A tester's switch, never set by the page: localStorage `gridiron:reactions-muted` = "1" starts every player muted
 *  (automated browser checks run with it, so no sound plays). */
export const MUTED_KEY = 'gridiron:reactions-muted';
export function startMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

let warnedSilent = false;

export function YtPlayer({ videoId, seek, title, muted, onInfo }: { videoId: VideoId; seek: SeekReq; title: string; muted: boolean; onInfo: (i: PlayerInfo) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const heard = useRef(false);
  const lastSeekN = useRef(seek.n);
  const pendingSeek = useRef<number | null>(null);
  const info = useRef<PlayerInfo>({ currentTime: null, duration: null, muted: null });
  const onInfoRef = useRef(onInfo);
  onInfoRef.current = onInfo;
  // The frame's own start= does the first seek; later taps on the same video post a seekTo.
  const src = useRef(youtubeEmbedSrc(videoId, { start: seek.sec, muted, origin: location.origin }));

  const post = (func: string, args: unknown[] = []) => {
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), YT_PLAYER_ORIGIN);
  };

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== YT_PLAYER_ORIGIN || e.source !== frame.current?.contentWindow) return;
      let d: { event?: string; info?: Record<string, unknown> };
      try {
        d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      } catch {
        return; // not one of the player's JSON messages
      }
      if (!heard.current) {
        heard.current = true;
        // Belt and braces for a muted start: mute= in the URL, and a mute command once it answers.
        if (muted) post('mute');
        // A seek asked for before the player could hear it goes now.
        if (pendingSeek.current != null) {
          post('seekTo', [pendingSeek.current, true]);
          post('playVideo');
          pendingSeek.current = null;
        }
      }
      const i = d.info;
      if (i && typeof i === 'object') {
        const next = { ...info.current };
        if (typeof i.currentTime === 'number') next.currentTime = i.currentTime;
        if (typeof i.duration === 'number' && i.duration > 0) next.duration = i.duration;
        if (typeof i.muted === 'boolean') next.muted = i.muted;
        info.current = next;
        onInfoRef.current(next);
      }
    };
    window.addEventListener('message', onMsg);
    // Say "listening" until the player answers; it then streams its time and length back.
    let tries = 0;
    const hello = window.setInterval(() => {
      if (heard.current || ++tries > PLAYER_HELLO_TRIES) {
        window.clearInterval(hello);
        if (!heard.current && !warnedSilent) {
          warnedSilent = true;
          console.warn("Gridiron: YouTube's player never answered; Sync here can't read its position (the video still plays)");
        }
        return;
      }
      frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT_PLAYER_ORIGIN);
    }, PLAYER_HELLO_MS);
    return () => {
      window.removeEventListener('message', onMsg);
      window.clearInterval(hello);
    };
  }, []);

  useEffect(() => {
    if (seek.n === lastSeekN.current) return;
    lastSeekN.current = seek.n;
    if (!heard.current) {
      // The player hasn't answered yet: keep the latest ask and send it when it does.
      pendingSeek.current = seek.sec;
      return;
    }
    post('seekTo', [seek.sec, true]);
    post('playVideo');
  }, [seek.n]);

  if (!src.current) return null;
  return (
    <iframe
      ref={frame}
      class="react-frame"
      src={src.current}
      title={title}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      referrerpolicy="strict-origin-when-cross-origin"
    />
  );
}
