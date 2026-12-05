// A finished game's streamer VODs and each one's sync points: the game's data file, the links pasted on this device,
// and the "Sync here" anchors, saved per game + video in this browser. Without storage (a private window, blocked
// site data) everything still works for this visit.
import { useEffect, useState } from 'preact/hooks';
import { anchorKey, parseAnchors, serializeAnchors, withAnchor, type Anchor } from '../reactions/sync';
import { getGameVods, getStreamers, mergeVods, parsePasted, pastedKey, type Pasted, type Streamer, type Vod } from '../reactions/vods';
import { fetchVideoInfo, parseYouTubeUrl, type VideoId } from '../reactions/youtube';

const warnedStore = new Set<string>();
function storeWarn(what: string, e: unknown) {
  if (warnedStore.has(what)) return;
  warnedStore.add(what);
  console.warn(`Gridiron: reaction ${what} can't be saved on this device; it lasts for this visit only`, e);
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    storeWarn('settings', e);
    return null;
  }
}

function write(key: string, value: string | null, what: string) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (e) {
    storeWarn(what, e);
  }
}

export interface Reactions {
  vods: Vod[];
  anchors: Record<string, Anchor[]>;
  /** Still reading the data files. */
  loading: boolean;
  /** Adds a pasted YouTube link (asks oEmbed for its title); resolves to a sentence when it can't. */
  add: (link: string) => Promise<string | null>;
  remove: (videoId: VideoId) => void;
  sync: (videoId: VideoId, a: Anchor) => void;
  clearSync: (videoId: VideoId) => void;
}

export function useReactions(eventId: string, enabled: boolean): Reactions {
  const [streamers, setStreamers] = useState<Streamer[]>([]);
  const [seeded, setSeeded] = useState<Vod[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [pasted, setPasted] = useState<Pasted[]>([]);
  const [anchors, setAnchors] = useState<Record<string, Anchor[]>>({});

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setLoading(true);
    // Read when the game turns out to be final (the page knows only after the first summary arrives), not at mount.
    setPasted(parsePasted(read(pastedKey(eventId))));
    setAnchors({});
    getStreamers()
      .then(async (s) => {
        const v = await getGameVods(eventId, s);
        if (!live) return;
        setStreamers(s);
        setSeeded(v);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [eventId, enabled]);

  const vods = enabled ? mergeVods(seeded, pasted, streamers) : [];

  // Each VOD's saved anchors, read once when it first shows up.
  useEffect(() => {
    const missing = vods.filter((v) => !(v.videoId in anchors));
    if (!missing.length) return;
    setAnchors((cur) => {
      const next = { ...cur };
      for (const v of missing) next[v.videoId] = parseAnchors(read(anchorKey(eventId, v.videoId)));
      return next;
    });
  }, [vods.map((v) => v.videoId).join(','), eventId]);

  const savePasted = (next: Pasted[]) => {
    setPasted(next);
    write(pastedKey(eventId), JSON.stringify(next), 'links');
  };

  const add = async (link: string): Promise<string | null> => {
    const parsed = parseYouTubeUrl(link);
    if (!parsed) return "That isn't a YouTube video link.";
    if (vods.some((v) => v.videoId === parsed.videoId)) return 'That video is already on the list.';
    try {
      const info = await fetchVideoInfo(parsed.videoId);
      savePasted([...pasted, { videoId: parsed.videoId, title: info.title, channelName: info.channelName, channelKey: info.channelKey }]);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };

  const remove = (videoId: VideoId) => {
    savePasted(pasted.filter((p) => p.videoId !== videoId));
    clearSync(videoId);
  };

  const sync = (videoId: VideoId, a: Anchor) => {
    const next = withAnchor(anchors[videoId] ?? [], a);
    setAnchors({ ...anchors, [videoId]: next });
    write(anchorKey(eventId, videoId), serializeAnchors(next), 'sync');
  };

  const clearSync = (videoId: VideoId) => {
    setAnchors((cur) => ({ ...cur, [videoId]: [] }));
    write(anchorKey(eventId, videoId), null, 'sync');
  };

  return { vods, anchors, loading, add, remove, sync, clearSync };
}
