// Streamer reactions: where a play's reaction sits in a VOD (src/reactions/sync), YouTube links (src/reactions/youtube),
// the two data files' readers (src/reactions/vods), the big-moment predicate (src/stats/moments `isBigMoment`), and the
// privacy rule's two YouTube URLs (src/espn/hosts).
import { describe, expect, it, vi } from 'vitest';
import { buildGame } from '../src/espn/model';
import { youtubeEmbedSrc, youtubeOembedUrl, espnUrl } from '../src/espn/hosts';
import { anchorKey, clampVod, parseAnchors, pickAnchor, seekFor, serializeAnchors, withAnchor, type Anchor } from '../src/reactions/sync';
import { mergeVods, parsePasted, pastedVod, readStreamers, readVodFile, shortName, type Streamer } from '../src/reactions/vods';
import { asVideoId, channelKeyFromUrl, fetchVideoInfo, parseStart, parseYouTubeUrl, type VideoId } from '../src/reactions/youtube';
import { bigPlayIds, isBigMoment, moments } from '../src/stats/moments';
import { BIG_MOMENT_GROUPS, LEAD_SEC, REACTIONS_ON } from '../src/tuning';
import { madeUpSummary, ROW } from './fixtures/story-made-up';

// Node's fs, loaded the way test/colors.test.ts does (the app's tsconfig carries no Node types).
const nodeMod = (name: string) => import(/* @vite-ignore */ name) as Promise<{ readFileSync: (p: URL, enc: string) => string }>;
const { readFileSync } = await nodeMod('node:fs');
const readRepo = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// DEN @ PIT, 2026-11-27 (ESPN 401873083): the three streams' start times and the Watt fumble-return TD's wallclock.
const GROSSI = '2026-11-27T19:56:40Z';
const UTREE = '2026-11-27T19:44:33Z';
const TGS = '2026-11-27T20:00:24Z';
const WATT_TD = '2026-11-27T20:22:33Z';
const RAMSEY_PICK6 = '2026-11-27T21:14:44Z';

describe('the sync model', () => {
  it('first guess: the play’s wallclock minus the stream’s start (the research’s raw offsets 25:53 / 38:00 / 22:09)', () => {
    expect(seekFor(WATT_TD, [], GROSSI, 10774)).toEqual({ sec: 1553, synced: false });
    expect(seekFor(WATT_TD, [], UTREE, 13484)).toEqual({ sec: 2280, synced: false });
    expect(seekFor(WATT_TD, [], TGS, 10819)).toEqual({ sec: 1329, synced: false });
    expect(seekFor(RAMSEY_PICK6, [], GROSSI, null)?.sec).toBe(4684);
  });

  it('one anchor: every play is the anchor’s VOD second plus the wallclock gap, minus the lead', () => {
    const a: Anchor[] = [{ playWallclock: WATT_TD, vodSeconds: 1590 }]; // the reaction found 37 s after the raw guess
    expect(seekFor(WATT_TD, a, GROSSI, null)).toEqual({ sec: 1590 - LEAD_SEC, synced: true });
    // 52:11 of real time later, before and after the anchor alike
    expect(seekFor(RAMSEY_PICK6, a, GROSSI, null)?.sec).toBe(1590 + 3131 - LEAD_SEC);
    expect(seekFor('2026-11-27T20:12:33Z', a, GROSSI, null)?.sec).toBe(1590 - 600 - LEAD_SEC);
    // the stream start no longer matters once synced
    expect(seekFor(WATT_TD, a, null, null)).toEqual({ sec: 1585, synced: true });
  });

  it('the lead is a parameter, 5 s by default', () => {
    expect(LEAD_SEC).toBe(5);
    expect(seekFor(WATT_TD, [{ playWallclock: WATT_TD, vodSeconds: 100 }], null, null, 0)?.sec).toBe(100);
    expect(seekFor(WATT_TD, [{ playWallclock: WATT_TD, vodSeconds: 100 }], null, null, 12)?.sec).toBe(88);
  });

  it('several anchors are piecewise: a play uses the latest anchor at or before it, else the first', () => {
    // 117 s dropped between the two anchors (a reconnect)
    const a = withAnchor([{ playWallclock: RAMSEY_PICK6, vodSeconds: 5411 + 40 - 117 }], { playWallclock: WATT_TD, vodSeconds: 2280 + 40 });
    expect(a.map((x) => x.playWallclock)).toEqual([WATT_TD, RAMSEY_PICK6]); // kept in play order
    expect(pickAnchor(a, new Date('2026-11-27T20:10:00Z').getTime())?.playWallclock).toBe(WATT_TD); // before both: the first
    expect(pickAnchor(a, new Date(WATT_TD).getTime())?.playWallclock).toBe(WATT_TD); // at an anchor: that one
    expect(pickAnchor(a, new Date('2026-11-27T21:00:00Z').getTime())?.playWallclock).toBe(WATT_TD);
    expect(pickAnchor(a, new Date('2026-11-27T22:00:00Z').getTime())?.playWallclock).toBe(RAMSEY_PICK6);
    // after the drop, plays shift by the 117 s the first anchor alone would have missed
    const late = '2026-11-27T22:00:00Z';
    const one = seekFor(late, a.slice(0, 1), UTREE, null)!.sec;
    const two = seekFor(late, a, UTREE, null)!.sec;
    expect(one - two).toBe(117);
    // before the second anchor nothing moves
    expect(seekFor('2026-11-27T21:00:00Z', a, UTREE, null)?.sec).toBe(seekFor('2026-11-27T21:00:00Z', a.slice(0, 1), UTREE, null)?.sec);
    expect(pickAnchor([], 0)).toBeNull();
  });

  it('a re-sync on the same play replaces its anchor', () => {
    const a = withAnchor(withAnchor([], { playWallclock: WATT_TD, vodSeconds: 10 }), { playWallclock: WATT_TD, vodSeconds: 20 });
    expect(a).toEqual([{ playWallclock: WATT_TD, vodSeconds: 20 }]);
  });

  it('clamps to 0 and to the VOD’s length when it’s known', () => {
    expect(seekFor('2026-11-27T19:50:00Z', [], GROSSI, 10774)).toEqual({ sec: 0, synced: false }); // before the stream began
    expect(seekFor('2026-11-28T01:00:00Z', [], GROSSI, 10774)).toEqual({ sec: 10774, synced: false }); // after it ended
    expect(seekFor('2026-11-28T01:00:00Z', [], GROSSI, null)?.sec).toBe(18200); // length unknown: no upper clamp
    expect(seekFor(WATT_TD, [{ playWallclock: WATT_TD, vodSeconds: 2 }], null, 100)?.sec).toBe(0); // the lead never goes below 0
    expect(clampVod(-3, 50)).toBe(0);
    expect(clampVod(80, 50)).toBe(50);
    expect(clampVod(80, 0)).toBe(80); // a zero length is unknown, not a wall at 0
  });

  it('no seek without a wallclock, or without an anchor or a start time', () => {
    expect(seekFor(null, [], GROSSI, null)).toBeNull();
    expect(seekFor('not a time', [], GROSSI, null)).toBeNull();
    expect(seekFor(WATT_TD, [], null, null)).toBeNull();
    expect(seekFor(WATT_TD, [], 'garbage', null)).toBeNull();
  });

  it('anchors save per game and video, and a bad save reads as unsynced with a console line', () => {
    expect(anchorKey('401873083', 'CLllfrUUBHY')).toBe('gridiron:sync:401873083:CLllfrUUBHY');
    const a: Anchor[] = [{ playWallclock: WATT_TD, vodSeconds: 1590 }];
    expect(parseAnchors(serializeAnchors(a))).toEqual(a);
    expect(parseAnchors(null)).toEqual([]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseAnchors('{oops')).toEqual([]);
    expect(parseAnchors('{"a":1}')).toEqual([]);
    expect(parseAnchors(JSON.stringify([...a, { playWallclock: 'x', vodSeconds: 1 }, { playWallclock: WATT_TD, vodSeconds: -4 }]))).toEqual(a);
    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });
});

describe('YouTube links', () => {
  const id = 'CLllfrUUBHY';
  it('reads watch, youtu.be, live, shorts and embed links, with or without https and www', () => {
    for (const u of [
      `https://www.youtube.com/watch?v=${id}`,
      `https://youtube.com/watch?v=${id}&feature=share`,
      `https://m.youtube.com/watch?v=${id}`,
      `www.youtube.com/watch?v=${id}`,
      `youtube.com/watch?list=x&v=${id}`,
      `https://youtu.be/${id}`,
      `youtu.be/${id}?si=abc`,
      `https://www.youtube.com/live/${id}?si=abc`,
      `https://www.youtube.com/shorts/${id}`,
      `https://www.youtube.com/embed/${id}`,
      `https://www.youtube-nocookie.com/embed/${id}`,
      `  https://www.youtube.com/watch?v=${id}  `,
    ])
      expect(parseYouTubeUrl(u)?.videoId, u).toBe(id);
  });

  it('reads t= and start= in every form YouTube writes', () => {
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${id}&t=1553s`)?.startSec).toBe(1553);
    expect(parseYouTubeUrl(`https://youtu.be/${id}?t=1553`)?.startSec).toBe(1553);
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${id}&t=25m53s`)?.startSec).toBe(1553);
    expect(parseYouTubeUrl(`https://www.youtube.com/live/${id}?t=1h18m4s`)?.startSec).toBe(4684);
    expect(parseYouTubeUrl(`https://www.youtube.com/embed/${id}?start=90`)?.startSec).toBe(90);
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${id}#t=42`)?.startSec).toBe(42);
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${id}`)?.startSec).toBeNull();
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${id}&t=soon`)?.startSec).toBeNull();
    expect(parseStart('1h')).toBe(3600);
    expect(parseStart('')).toBeNull();
  });

  it('refuses other hosts, lookalikes, and links without an 11-character id', () => {
    for (const u of [
      'https://vimeo.com/12345',
      `https://youtube.com.evil.example/watch?v=${id}`,
      `https://notyoutube.com/watch?v=${id}`,
      'https://www.youtube.com/watch?v=short',
      'https://www.youtube.com/@TomGrossiComedy',
      'https://www.youtube.com/watch',
      `javascript:alert(1)//youtube.com/watch?v=${id}`,
      `ftp://youtube.com/watch?v=${id}`,
      '',
      'hello',
    ])
      expect(parseYouTubeUrl(u), u).toBeNull();
    expect(asVideoId('CLllfrUUBHY')).toBe('CLllfrUUBHY');
    expect(asVideoId('CLllfrUUBH')).toBeNull();
    expect(asVideoId(42)).toBeNull();
  });

  it('reads a channel’s handle or id from oEmbed’s author URL', () => {
    expect(channelKeyFromUrl('https://www.youtube.com/@TomGrossiComedy')).toBe('@TomGrossiComedy');
    expect(channelKeyFromUrl('https://www.youtube.com/channel/UCew5br5cO1ZKO7Z_F1WA8Bg')).toBe('UCew5br5cO1ZKO7Z_F1WA8Bg');
    expect(channelKeyFromUrl('https://www.youtube.com/user/old')).toBeNull();
    expect(channelKeyFromUrl(undefined)).toBeNull();
  });

  it('asks oEmbed for a title, and turns its refusals into sentences; with reactions off it asks nothing', async () => {
    const vid = 'CLllfrUUBHY' as VideoId;
    if (!REACTIONS_ON) {
      const fetcher = vi.fn();
      await expect(fetchVideoInfo(vid, fetcher as unknown as typeof fetch)).rejects.toThrow('switched off');
      expect(fetcher).not.toHaveBeenCalled();
      return;
    }
    const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    const ok = await fetchVideoInfo(vid, answer(200, { title: 'Broncos vs Steelers', author_name: 'Tom Grossi', author_url: 'https://www.youtube.com/@TomGrossiComedy' }));
    expect(ok).toEqual({ title: 'Broncos vs Steelers', channelName: 'Tom Grossi', channelKey: '@TomGrossiComedy' });
    await expect(fetchVideoInfo(vid, answer(401, 'Unauthorized'))).rejects.toThrow("can't be played on other sites");
    await expect(fetchVideoInfo(vid, answer(404, 'Not Found'))).rejects.toThrow('no public video');
    await expect(fetchVideoInfo(vid, answer(200, { nope: 1 }))).rejects.toThrow("can't read");
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(fetchVideoInfo(vid, (async () => Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch)).rejects.toThrow('offline');
    warn.mockRestore();
  });
});

// REACTIONS_ON in src/tuning.ts is the feature's one switch. These tests check whichever state it's in (off: no
// YouTube URL at all), so the suite passes either way and flipping the switch alone can reach the site.
describe('the YouTube exception to the privacy rule', () => {
  it('the player is the no-cookie embed, starts where asked, and can start muted; with reactions off there is none', () => {
    const raw = youtubeEmbedSrc('CLllfrUUBHY', { start: 1553.7, muted: true, origin: 'https://mikemakegame.github.io' });
    if (!REACTIONS_ON) {
      expect(raw).toBeNull();
      return;
    }
    const src = new URL(raw!);
    expect(src.origin).toBe('https://www.youtube-nocookie.com');
    expect(src.pathname).toBe('/embed/CLllfrUUBHY');
    expect(src.searchParams.get('start')).toBe('1553');
    expect(src.searchParams.get('mute')).toBe('1');
    expect(src.searchParams.get('enablejsapi')).toBe('1');
    expect(src.searchParams.get('origin')).toBe('https://mikemakegame.github.io');
    expect(new URL(youtubeEmbedSrc('CLllfrUUBHY', { start: 0, muted: false, origin: 'x' })!).searchParams.get('mute')).toBe('0');
  });

  it('the only other YouTube URL is oEmbed (none with reactions off); ESPN links still refuse YouTube', () => {
    expect(espnUrl('https://www.youtube.com/watch?v=CLllfrUUBHY')).toBeNull();
    const raw = youtubeOembedUrl('CLllfrUUBHY');
    if (!REACTIONS_ON) {
      expect(raw).toBeNull();
      return;
    }
    const oembed = new URL(raw!);
    expect(oembed.origin + oembed.pathname).toBe('https://www.youtube.com/oembed');
  });

  it('nothing on the page names another YouTube host: no thumbnails, no IFrame API script', () => {
    const src = ['src/espn/hosts.ts', 'src/reactions/youtube.ts', 'src/components/YtPlayer.tsx', 'src/components/Reactions.tsx'].map(readRepo).join('\n');
    expect(src).not.toMatch(/ytimg\.com|iframe_api|youtube\.com\/embed/);
  });
});

const STREAMERS = {
  version: 1,
  streamers: [
    { channelId: 'UCg6jOxpPC46mnBs9NsgLcvg', name: 'Tom Grossi', short: 'Grossi', handle: '@TomGrossiComedy', team: 'GB' },
    { channelId: 'UC8a87KN4-w-ExcGufTeX9KQ', name: 'UrinatingTree', short: 'UTree', handle: '@UrinatingTree', team: 'PIT' },
  ],
};
const streamers = (): Streamer[] => {
  const r = readStreamers(STREAMERS);
  if (!r.ok) throw new Error(r.problem);
  return r.value;
};

describe('the data files', () => {
  it('the committed streamer list and the DEN @ PIT VOD file read clean, with the research’s three VODs', () => {
    const s = readStreamers(JSON.parse(readRepo('public/data/streamers.json')));
    expect(s.ok && s.dropped).toEqual([]);
    if (!s.ok) return;
    expect(s.value.map((x) => x.handle)).toEqual(['@TomGrossiComedy', '@UrinatingTree', '@thatsgoodsports']);
    const v = readVodFile(JSON.parse(readRepo('public/data/vods/401873083.json')), '401873083', s.value);
    expect(v.ok && v.dropped).toEqual([]);
    if (!v.ok) return;
    expect(v.value.map((x) => [x.videoId, x.short, x.streamStart])).toEqual([
      ['CLllfrUUBHY', 'Grossi', GROSSI],
      ['48bAGee_J4I', 'UTree', UTREE],
      ['GAm2gDXTHGE', 'TGS', TGS],
    ]);
    // the raw offsets the research gives for the Watt TD
    expect(v.value.map((x) => seekFor(WATT_TD, [], x.streamStart, x.lengthSec)?.sec)).toEqual([1553, 2280, 1329]);
  });

  it('streamers.json: refused whole in the wrong shape; a bad entry is dropped and named', () => {
    expect(readStreamers(null)).toEqual({ ok: false, problem: 'not an object' });
    expect(readStreamers([])).toEqual({ ok: false, problem: 'not an object' });
    expect(readStreamers({ version: 2, streamers: [] })).toEqual({ ok: false, problem: 'version 2, expected 1' });
    expect(readStreamers({ version: 1 })).toEqual({ ok: false, problem: 'no streamers list' });
    const r = readStreamers({
      version: 1,
      streamers: [...STREAMERS.streamers, { channelId: 'nope', name: 'X', short: 'X', handle: '@x' }, { ...STREAMERS.streamers[0] }, { channelId: 'UCew5br5cO1ZKO7Z_F1WA8Bg', name: 'TGS', short: 'TGS', handle: 'no-at' }],
    });
    expect(r.ok && r.value.length).toBe(2);
    expect(r.ok && r.dropped).toEqual(['entry 2: no valid channelId', 'UCg6jOxpPC46mnBs9NsgLcvg: listed twice', 'UCew5br5cO1ZKO7Z_F1WA8Bg: no valid handle']);
  });

  it('a VOD file: refused whole in the wrong shape or for another game; a bad VOD is dropped and named', () => {
    const s = streamers();
    expect(readVodFile('x', '1', s)).toEqual({ ok: false, problem: 'not an object' });
    expect(readVodFile({ version: 0, event: '1', vods: [] }, '1', s)).toEqual({ ok: false, problem: 'version 0, expected 1' });
    expect(readVodFile({ version: 1, event: '2', vods: [] }, '1', s)).toEqual({ ok: false, problem: 'it is for event 2, not 1' });
    expect(readVodFile({ version: 1, event: '1' }, '1', s)).toEqual({ ok: false, problem: 'no vods list' });
    const good = { videoId: 'CLllfrUUBHY', channelId: 'UCg6jOxpPC46mnBs9NsgLcvg', streamStart: GROSSI, lengthSec: 10774 };
    const r = readVodFile(
      {
        version: 1,
        event: '1',
        vods: [
          good,
          { ...good }, // twice
          { ...good, videoId: 'bad' },
          { ...good, videoId: '48bAGee_J4I', channelId: 'UCzzzzzzzzzzzzzzzzzzzzzz' }, // not on the list
          { ...good, videoId: 'GAm2gDXTHGE', streamStart: '2026-11-27 20:00' }, // no zone
          { ...good, videoId: 'E-_muJyOMzU', lengthSec: -1 },
          { videoId: 'mUxEfUBhbKU', channelId: 'UC8a87KN4-w-ExcGufTeX9KQ' }, // no start or length: fine, a sync places it
        ],
      },
      '1',
      s,
    );
    expect(r.ok && r.value.map((v) => [v.videoId, v.streamStart, v.lengthSec])).toEqual([
      ['CLllfrUUBHY', GROSSI, 10774],
      ['mUxEfUBhbKU', null, null],
    ]);
    expect(r.ok && r.dropped).toEqual([
      'CLllfrUUBHY: listed twice',
      'entry 2: no valid videoId',
      '48bAGee_J4I: channel UCzzzzzzzzzzzzzzzzzzzzzz is not in streamers.json',
      'GAm2gDXTHGE: streamStart is not an ISO time with a zone',
      'E-_muJyOMzU: lengthSec is not a positive number',
    ]);
  });

  it('a pasted link takes the streamer list’s name when its channel is on it, else its channel’s', () => {
    const s = streamers();
    const p = { videoId: 'CLllfrUUBHY' as VideoId, title: 'T', channelName: 'Tom Grossi', channelKey: '@tomgrossicomedy' };
    expect(pastedVod(p, s)).toMatchObject({ name: 'Tom Grossi', short: 'Grossi', team: 'GB', streamStart: null, source: 'pasted' });
    expect(pastedVod({ ...p, channelName: 'Some Very Long Channel', channelKey: '@other' }, s)).toMatchObject({ name: 'Some Very Long Channel', short: 'Some', team: null });
    expect(shortName('Abcdefghijklmnop')).toBe('Abcdefghi…');
    // a pasted copy of a seeded VOD doesn't show twice
    const seeded = readVodFile({ version: 1, event: '1', vods: [{ videoId: 'CLllfrUUBHY', channelId: 'UCg6jOxpPC46mnBs9NsgLcvg' }] }, '1', s);
    if (!seeded.ok) throw new Error(seeded.problem);
    expect(mergeVods(seeded.value, [p, { ...p, videoId: '48bAGee_J4I' as VideoId }], s).map((v) => [v.videoId, v.source])).toEqual([
      ['CLllfrUUBHY', 'seeded'],
      ['48bAGee_J4I', 'pasted'],
    ]);
  });

  it('saved pasted links: unreadable ones are dropped with a console line', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parsePasted(null)).toEqual([]);
    expect(parsePasted('[[')).toEqual([]);
    expect(parsePasted(JSON.stringify([{ videoId: 'CLllfrUUBHY', title: 'T', channelName: 'C' }, { videoId: 'x' }]))).toEqual([{ videoId: 'CLllfrUUBHY', title: 'T', channelName: 'C', channelKey: null }]);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe('the big-moment predicate', () => {
  const g = buildGame(madeUpSummary());
  const ms = moments(g, new Set([ROW.clip]));
  const big = bigPlayIds(ms);

  it('reads only BIG_MOMENT_GROUPS: scores, turnovers (a stop on 4th down too), big swings, clips', () => {
    expect([...BIG_MOMENT_GROUPS]).toEqual(['scores', 'turnovers', 'swings', 'clips']);
    for (const m of ms) expect(isBigMoment(m)).toBe(m.groups.some((x) => ['scores', 'turnovers', 'swings', 'clips'].includes(x)));
  });

  it('on the made-up game: every score, turnover, stopped 4th down, swing and clip is big', () => {
    for (const id of [ROW.tdTwoPointGood, ROW.fgGood, ROW.safety, ROW.tdXpMissed, ROW.interception, ROW.fumble, ROW.muff, ROW.fourthStopped, ROW.swing, ROW.clip])
      expect(big.has(id), id).toBe(true);
  });

  it('a punt, a converted 4th down, a missed field goal and a flag are not, unless they swung the game', () => {
    const swung = new Set(g.plays.filter((p) => p.wpHome != null && Math.abs(p.wpDelta) >= 0.1).map((p) => p.id));
    for (const id of [ROW.punt, ROW.fourthConverted, ROW.fgMissed, ROW.smallFlag, ROW.bigFlag]) if (!swung.has(id)) expect(big.has(id), id).toBe(false);
  });
});
