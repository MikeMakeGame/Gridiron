// The privacy promise in one place: only ESPN's own pages and image hosts reach a link or an image on the page, so the
// page talks to this site and to ESPN and nothing else (README, "Privacy"). Every URL that comes out of ESPN's JSON
// and lands in an href or a src passes `espnUrl`: clip links and thumbnails (./clips) and team logos (./model).
//
// One exception: streamer reactions (../reactions) may reach YouTube, on two URLs only, and only
// after the viewer taps. The player is YouTube's no-cookie embed (`youtubeEmbedSrc`), loaded when a ▶ is tapped; the
// title of a pasted link comes from YouTube's oEmbed (`youtubeOembedUrl`), asked when the viewer adds it. Nothing on
// the page loads from YouTube before a tap: no thumbnails, no script. Once the player's frame is up, YouTube's player
// inside it loads its own scripts, images and video from Google's servers, as any embed does; the page itself asks
// for nothing more. (The player also carries a plain "Open on YouTube" link, ../reactions/youtube `watchHref`, which
// like any link loads nothing until it's tapped.) `REACTIONS_ON` in ../tuning takes it all off.
import { REACTIONS_ON } from '../tuning';

/** YouTube's no-cookie player: the only YouTube host the page puts in a frame. */
export const YT_PLAYER_ORIGIN = 'https://www.youtube-nocookie.com';
const YT_OEMBED = 'https://www.youtube.com/oembed';

/** The player's frame for one video, or null with reactions off. `start` in whole seconds; `muted` starts it silent.
 *  `origin` is this page's, so the player's messages (current time, length) come back to it (../components/YtPlayer). */
export function youtubeEmbedSrc(videoId: string, opts: { start: number; muted: boolean; origin: string }): string | null {
  if (!REACTIONS_ON) return null;
  const q = new URLSearchParams({
    enablejsapi: '1',
    origin: opts.origin,
    start: String(Math.max(0, Math.floor(opts.start))),
    autoplay: '1',
    mute: opts.muted ? '1' : '0',
    playsinline: '1',
    rel: '0',
  });
  return `${YT_PLAYER_ORIGIN}/embed/${encodeURIComponent(videoId)}?${q}`;
}

/** YouTube's oEmbed ask for a pasted video's title and channel (CORS open), or null with reactions off. */
export function youtubeOembedUrl(videoId: string): string | null {
  if (!REACTIONS_ON) return null;
  return `${YT_OEMBED}?${new URLSearchParams({ url: `https://www.youtube.com/watch?v=${videoId}`, format: 'json' })}`;
}

const ESPN_HOST = /(^|\.)(espn\.com|espncdn\.com)$|^espnmedia-cdn\.akamaized\.net$/;

const warned = new Set<string>();

/** As `espnUrl`, and a URL that was there but is dropped (another host, not https) logs once per kind and host, so a
 *  vanished logo or clip says why. `what` names it in the log ("the logo for SEA", "a clip link"). */
export function espnUrlOrWarn(u: string | undefined, what: string, kind: string): string | null {
  const ok = espnUrl(u);
  if (u && !ok) {
    let host = u;
    try {
      host = new URL(u).host;
    } catch {
      // Not a URL at all: the whole string stands in for the host.
    }
    const k = `${kind}:${host}`;
    if (!warned.has(k)) {
      warned.add(k);
      console.warn(`Gridiron: ESPN sent ${what} on a host other than ESPN's (${u}); it is left out`);
    }
  }
  return ok;
}

/** The URL when it is https on an ESPN host, else null. */
export function espnUrl(u: string | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && ESPN_HOST.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}
