// YouTube links in, video ids out; and the one question the page asks YouTube about a pasted link (oEmbed: its title
// and channel), only when the viewer adds it. Hosts and the URLs themselves: ../espn/hosts.
import { youtubeOembedUrl } from '../espn/hosts';
import { OEMBED_TIMEOUT_MS } from '../tuning';

// A YouTube video id or channel id is YouTube's own key for the thing, read from data or a pasted link, never a key the
// code invents or compares against a list of its own: no gameplay tag or enum can stand in for it. The brand keeps a
// checked id from mixing with any other string.
export type VideoId = string & { readonly __brand: 'VideoId' };

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = /^(?:www\.|m\.|music\.)?youtube\.com$|^youtu\.be$|^(?:www\.)?youtube-nocookie\.com$/;

/** The id when it has YouTube's shape (11 of A-Z a-z 0-9 _ -), else null. */
export function asVideoId(s: unknown): VideoId | null {
  return typeof s === 'string' && VIDEO_ID.test(s) ? (s as VideoId) : null;
}

/** "1553", "1553s", "25m53s", "1h2m3s" as seconds; null when it isn't one. */
export function parseStart(t: string | null | undefined): number | null {
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t);
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

export interface YouTubeLink {
  videoId: VideoId;
  /** The link's own `t=` / `start=`, in seconds, when it has one. */
  startSec: number | null;
}

/** A pasted YouTube link: watch?v=, youtu.be/, /live/, /shorts/, /embed/, with or without https:// and a `t=`. Null
 *  for anything else (another host, no id). */
export function parseYouTubeUrl(input: string): YouTubeLink | null {
  const s = input.trim();
  if (!s) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  if (!HOSTS.test(host)) return null;
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1] ?? null;
  else if (url.pathname === '/watch') id = url.searchParams.get('v');
  else {
    const m = url.pathname.match(/^\/(?:live|shorts|embed|v)\/([^/?#]+)/);
    id = m ? m[1] : null;
  }
  const videoId = asVideoId(id);
  if (!videoId) return null;
  const hashT = url.hash.match(/[#&]t=([^&]+)/)?.[1] ?? null;
  const startSec = parseStart(url.searchParams.get('t')) ?? parseStart(url.searchParams.get('start')) ?? parseStart(hashT);
  return { videoId, startSec };
}

/** The handle ("@TomGrossiComedy") or channel id ("UC...") at the end of a channel URL oEmbed gives; null otherwise. */
export function channelKeyFromUrl(u: string | undefined): string | null {
  if (!u) return null;
  try {
    const p = new URL(u).pathname;
    return p.match(/^\/(@[\w.-]+)/)?.[1] ?? p.match(/^\/channel\/(UC[\w-]{22})/)?.[1] ?? null;
  } catch {
    return null;
  }
}

export interface VideoInfo {
  title: string;
  channelName: string;
  /** "@handle" or "UC..." from the channel's URL, when oEmbed gives one. */
  channelKey: string | null;
}

/** Asks YouTube's oEmbed for a video's title and channel. Throws a sentence for the page (the raw error to the
 *  console): not embeddable, not found or private, offline, or an answer it can't read. */
export async function fetchVideoInfo(videoId: VideoId, fetcher: typeof fetch = fetch): Promise<VideoInfo> {
  const url = youtubeOembedUrl(videoId);
  if (!url) throw new Error('Streamer reactions are switched off');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), OEMBED_TIMEOUT_MS);
  let r: Response;
  try {
    r = await fetcher(url, { signal: ctl.signal, credentials: 'omit' });
  } catch (e) {
    console.warn(`Gridiron: couldn't reach YouTube's oEmbed for ${videoId}`, e);
    throw new Error(ctl.signal.aborted ? 'YouTube took too long to answer' : "Couldn't reach YouTube (offline?)");
  } finally {
    clearTimeout(timer);
  }
  if (r.status === 401 || r.status === 403) throw new Error("YouTube says this video can't be played on other sites");
  if (r.status === 404 || r.status === 400) throw new Error('YouTube has no public video at that link');
  if (!r.ok) throw new Error(`YouTube answered ${r.status}`);
  let j: { title?: unknown; author_name?: unknown; author_url?: unknown };
  try {
    j = await r.json();
  } catch (e) {
    console.warn(`Gridiron: YouTube's oEmbed for ${videoId} isn't JSON`, e);
    throw new Error("YouTube sent an answer Gridiron can't read");
  }
  if (typeof j.title !== 'string' || typeof j.author_name !== 'string') throw new Error("YouTube sent an answer Gridiron can't read");
  return { title: j.title, channelName: j.author_name, channelKey: channelKeyFromUrl(typeof j.author_url === 'string' ? j.author_url : undefined) };
}

/** A plain link to the video at a second, for "Open on YouTube" (a link: nothing loads until it's tapped). */
export function watchHref(videoId: VideoId, sec: number): string {
  return `https://www.youtube.com/watch?v=${videoId}&t=${Math.max(0, Math.floor(sec))}s`;
}
