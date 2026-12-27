// One game: a sticky score bar (with the clock and the freshness pill between the teams) over one of five tabs:
// Live (the field, the situation, the last play), Story (win probability with its key plays marked, then the drives),
// Standouts (the best and roughest players), Stats (head to head, against the league average) and Players (the
// position compare, then the box score). The way back, the tabs and a final's Replay button sit in a bottom dock, where
// the thumb is.
import type { ComponentChildren } from 'preact';
import { useEffect, useErrorBoundary, useMemo, useRef, useState } from 'preact/hooks';
import { getBaselines, getEpTable, SNAPSHOT } from '../espn/api';
import { matchClips } from '../espn/clips';
import { buildGame, firstSnap, periodLabel, unplayed, type Drive, type Game, type Play, type TeamInfo } from '../espn/model';
import { NO_READ, readSummary, replayAt, type ModelRead, type ReplayKnown } from '../espn/read';
import type { EspnScoreboard, EspnSummary } from '../espn/types';
import { mergeAhead, type AheadSeen } from '../espn/ahead';
import { DELAYED_MS, kickoffWait, KICKOFF_WINDOW_MS, PRE_MAX_WAIT_MS } from '../espn/cadence';
import { DATA_SAVER_FACTOR } from '../hooks/poller';
import { nextCheckText } from '../fresh';
import { biggestPlays, possessionsLeft, teamNumbers, type TeamNumbers } from '../stats/live';
import { afterScore, bigPlayIds, breakNote, dividers, giveaways, groupCounts, moments, storyRows, visibleMoments, type Moment, type StoryRow } from '../stats/moments';
import { useStoryFilters } from '../hooks/useStoryFilters';
import { useReactions } from '../hooks/useReactions';
import { REACTIONS_ON } from '../tuning';
import type { VideoId } from '../reactions/youtube';
import { ReactButtons, ReactionsList, ReactPanel, targetFor, type ReactOpen } from './Reactions';
import { useBaseline } from '../hooks/useBaseline';
import type { Baselines } from '../stats/baselines';
import { BaselineSwitch } from './Baseline';
import { Standouts } from './Standouts';
import { EndingFold, Fold } from './Fold';
import { compareRows, edge, type CompareRow } from '../stats/teamstats';
import type { EpTable } from '../stats/ep';
import { agoText, fillClass, pct, shortPlay, signed, smallLogo, teamVars } from '../format';
import { browserDeps, isShortScreen, pinFits, useHeight, useNow, useScreenHeight } from '../hooks/usePoll';
import { useGameFeed } from '../hooks/useGameFeed';
import { openable, useCut } from '../hooks/useCut';
import { Fresh } from './Fresh';
import { Logo } from './Logo';
import { teamTap } from './teamTap';
import { boardHref, go, linkTo, useBoardWeek } from '../route';
import { useKeys } from '../hooks/useKeys';
import { useSwipe } from '../hooks/useSwipe';
import { weekLabel, weekStops } from '../weeks';
import { WpChart } from './WpChart';
import { Drives } from './Drives';
import { Numbers } from './Numbers';
import { Players } from './Players';
import { Advanced } from './Advanced';
import { WpDelta } from './Badges';
import { drawable, Field, type Spot } from './Field';
import { LineScore } from './LineScore';
import { Preview } from './Preview';
import { wpStory } from '../stats/wpstory';
import { Compare, TeamStats, type AvgCtx, type Line } from './TeamStats';
import { ClipThumb, KeyPlays, StoryFilters } from './KeyPlays';
import { StoryIcon } from './StoryIcons';
import { Icon, type IconName } from './Icons';
import { Footer, Group } from './Scoreboard';

type Tab = 'now' | 'story' | 'standouts' | 'stats' | 'players';
const TABS: Tab[] = ['now', 'story', 'standouts', 'stats', 'players'];
const TAB_ICON: Record<Tab, IconName> = { now: 'field', story: 'chart', standouts: 'star', stats: 'bars', players: 'jersey' };

/** The open tab's panel, tied to the tab that opened it, for a screen reader. */
const PANEL_ID = 'game-panel';
const panelFor = (t: Tab) => ({ id: PANEL_ID, role: 'tabpanel' as const, 'aria-labelledby': `tab-${t}` });

const loggedFailures = new Set<string>();

/** Logs a failure once per thing and message (a feed that keeps sending the same broken data logs one line), and
 *  returns the message. */
function logOnce(what: string, e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  const k = `${what}\n${message}`;
  if (!loggedFailures.has(k)) {
    loggedFailures.add(k);
    console.error(`Gridiron: couldn't ${what} (${message}); it is left out until the data reads`, e);
  }
  return message;
}

/** `fn()`, or `empty` (logged once) when it throws: for a derived part of the page that must not take the page down. */
function attempt<T>(what: string, fn: () => T, empty: T): T {
  try {
    return fn();
  } catch (e) {
    logOnce(what, e);
    return empty;
  }
}

// The tab lives in the link (#/g/<id>/stats), so a reload or a shared link opens where it was.
function tabFromHash(): Tab | null {
  const t = location.hash.match(/^#\/g\/\d+\/(\w+)/)?.[1];
  if (!t) return null;
  // The first tab is `now` in a link, and is found by the names it wears too.
  if (t === 'preview' || t === 'live' || t === 'final') return 'now';
  return (TABS as string[]).includes(t) ? (t as Tab) : null;
}

export function GamePage({ id }: { id: string }) {
  // The game summary and the scoreboard for its day, on one lifecycle (../hooks/feed): the scoreboard carries the
  // timeouts and posts each new snap 10-20 s before the summary does (measured on MNF 10-19), so it runs while the
  // game is live; before kickoff one fetch is armed at the kickoff time; one pill tap refreshes both.
  const feed = useGameFeed(id);
  const poll = feed.summary;
  const sb = feed.board;
  const sbEvent = sb.data?.events.find((e) => e.id === id);
  const sbSit = sbEvent?.competitions[0].situation;
  const timeouts = useMemo(
    () => (sbSit ? { home: sbSit.homeTimeouts ?? null, away: sbSit.awayTimeouts ?? null } : undefined),
    [sbSit?.homeTimeouts, sbSit?.awayTimeouts],
  );
  const [ep, setEp] = useState<EpTable | null>(null);
  const [replay, setReplay] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [picked, setTab] = useState<Tab | null>(tabFromHash);
  const [selected, setSelected] = useState<string | null>(null);
  // The picked play whose row draws it on the field: set by a tap on a row or a marker. A finger dragged along the chart
  // clears it, or rows would open and close under every event it passes and the list would jump.
  const [drawn, setDrawn] = useState<string | null>(null);
  const pick = (playId: string | null) => {
    setSelected(playId);
    setDrawn(playId);
  };
  const scrub = (playId: string | null) => {
    setSelected(playId);
    setDrawn(null);
  };
  const [filters, toggleFilter] = useStoryFilters();
  // The score bar's height, so the Story tab's chart pins just under it.
  const [headRef, headH] = useHeight<HTMLDivElement>();
  // A short screen shrinks the pinned chart; a screen where the score bar plus the pin would take too much of
  // the height (a phone turned to landscape) unpins it. Both re-decided on a rotation, never mid-scroll.
  const screenH = useScreenHeight();
  const short = isShortScreen(screenH);
  const [pinRef, pinH] = useHeight<HTMLDivElement>();
  const pinned = pinFits(headH, pinH, screenH);
  // League averages for the Stats and Players tabs, and the standouts' weights; optional like the EP table.
  const [base, setBase] = useState<Baselines | null>(null);
  const [baseId, pickBase] = useBaseline(base);

  useEffect(() => {
    getEpTable().then(setEp);
    getBaselines().then(setBase);
  }, []);

  // A link to another tab of this same game (typed, or pasted) switches the tab.
  useEffect(() => {
    const f = () => {
      const t = tabFromHash();
      if (t) setTab(t);
    };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);

  // A payload that passes the shape check but still breaks the model keeps the last good game on screen, and the pill
  // counts its age from that game's fetch (../espn/read).
  const readRef = useRef<ModelRead<Game>>(NO_READ);
  const read = useMemo(
    () => (readRef.current = readSummary(readRef.current, poll.data, poll.lastOk, (d) => buildGame(d, { ep, timeouts }))),
    [poll.data, poll.lastOk, ep, timeouts],
  );
  const full = read.game;
  // While the newest summary can't be read, the feed keeps fetching it for a while whatever it says (../hooks/feed).
  const unreadableSince = read.problem?.since ?? null;
  useEffect(() => feed.setUnreadable(unreadableSince), [unreadableSince]);
  // A replay's cut that breaks the model holds at the last play it can show, says so, and never shows the full game
  // (../espn/read `replayAt`).
  const lastReplay = useRef<{ upto: number; game: Game } | null>(null);
  // The lowest cut known to fail, for the summary and EP table it was learned on.
  const replayKnown = useRef<{ data: EspnSummary | null; ep: EpTable | null; known: ReplayKnown }>({ data: null, ep: null, known: { lowestFail: null } });
  const rp = useMemo(() => {
    const data = read.data;
    if (!data || replay == null) {
      lastReplay.current = null;
      return null;
    }
    if (replayKnown.current.data !== data || replayKnown.current.ep !== ep) {
      replayKnown.current = { data, ep, known: { lowestFail: null } };
      lastReplay.current = null;
    }
    const r = replayAt(replay, (k) => buildGame(data, { ep, upto: k }), lastReplay.current, undefined, replayKnown.current.known);
    if (r.game) lastReplay.current = { upto: r.upto, game: r.game };
    return r;
  }, [read.data, ep, replay]);
  const g = rp ? rp.game : full;
  const replayStuck = !!rp?.problem;
  const shownCut = rp?.upto ?? replay;

  useEffect(() => {
    // A game opens at its top, not at wherever the scoreboard was scrolled to.
    window.scrollTo(0, 0);
  }, [id]);

  // A snap the scoreboard already has and the summary doesn't yet, shown on top as "just in" (../espn/ahead).
  const aheadSeen = useRef<AheadSeen | null>(null);
  const ahead = useMemo(() => {
    const r = attempt("read the scoreboard's just-in play", () => mergeAhead(g, sbEvent, Date.now(), aheadSeen.current, replay != null), {
      ahead: null,
      seen: aheadSeen.current,
    });
    aheadSeen.current = r.seen;
    return r.ahead;
  }, [sbEvent, g, replay]);

  // Plays that arrived since the last poll get a one-shot highlight (never on first load or in replay scrubbing).
  const seen = useRef<Set<string> | null>(null);
  const fresh = useMemo(() => {
    const out = new Set<string>();
    if (!g) return out;
    if (seen.current && replay == null) for (const p of g.plays) if (!seen.current.has(p.id)) out.add(p.id);
    if (replay == null) seen.current = new Set(g.plays.map((p) => p.id));
    return out;
  }, [g, replay]);

  // Keys: Esc goes back to the games; in a replay the arrows step one play.
  const stepReplay = (d: number) => {
    if (replay == null || !full) return;
    setPlaying(false);
    setReplay(Math.min(full.plays.length, Math.max(1, replay + d)));
  };
  useKeys({
    Escape: () => (replay != null ? (setReplay(null), setPlaying(false)) : go(null)),
    ArrowLeft: () => stepReplay(-1),
    ArrowRight: () => stepReplay(1),
  });

  // Replay auto-advance: one play every 1.2s.
  useEffect(() => {
    if (!playing || replay == null || !full) return;
    // A cut that can't be built stops the playback there; the arrows and the slider can still step past it.
    if (replay >= full.plays.length || replayStuck) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => setReplay(replay + 1), 1200);
    return () => window.clearTimeout(t);
  }, [playing, replay, full, replayStuck]);

  useEffect(() => {
    if (g) document.title = `${unplayed(g) ? `${g.away.abbr} at ${g.home.abbr}` : `${g.away.abbr} ${g.away.score} – ${g.home.abbr} ${g.home.score}`} · Gridiron`;
  }, [g?.away.score, g?.home.score, g?.id, g && unplayed(g)]);
  // Leaving the game puts the plain title back, so the scoreboard's tab doesn't show a stale score.
  useEffect(
    () => () => {
      document.title = 'Gridiron';
    },
    [],
  );

  // Highlight clips pinned to their plays, and the plays that earn a marker. In a replay, only what has happened.
  // Matched against the whole game, so a replay's cut can't hand a later clip to an earlier play; then only the
  // plays the replay has reached keep theirs.
  const allClips = useMemo(
    () => attempt("pin ESPN's clips to their plays", () => matchClips(read.data?.videos, full?.plays ?? []), { byPlay: new Map(), game: [] }),
    [read.data, full],
  );
  const clips = useMemo(() => {
    if (!g || g === full) return allClips;
    const reached = new Set(g.plays.map((p) => p.id));
    return { ...allClips, byPlay: new Map([...allClips.byPlay].filter(([id]) => reached.has(id))) };
  }, [allClips, g, full]);
  const clipIds = useMemo(() => new Set(clips.byPlay.keys()), [clips]);
  // Every event in the story, then the ones the chips leave on (the chart's rail and the list both show those).
  // The story is read here, outside the Story tab (the tab's dot needs it too), so a play text that breaks it is caught
  // here: logged, and said in the Story tab, while every other tab carries on.
  // The chips, the dividers and the list are read in the same guard.
  const { events, marks, counts, rows, storyProblem } = useMemo(() => {
    const none = { events: [] as Moment[], marks: [] as Moment[], counts: groupCounts([]), rows: [] as StoryRow[], storyProblem: null as string | null };
    if (!g) return none;
    try {
      const events = moments(g, clipIds);
      const marks = visibleMoments(events, filters);
      return { events, marks, counts: groupCounts(events), rows: storyRows(marks, dividers(g), g.state === 'in'), storyProblem: null };
    } catch (e) {
      return { ...none, storyProblem: logOnce("read the game's story from ESPN's play text", e) };
    }
  }, [g, clipIds, filters]);

  // Streamer reactions: a finished game only. Live, a streamer's TV runs ahead of ESPN's feed and the VOD isn't up
  // until the stream ends, so there's nothing to line up yet (the Story tab says so in one line).
  const reactOn = REACTIONS_ON && full?.state === 'post';
  const reactions = useReactions(id, reactOn);
  const [react, setReact] = useState<ReactOpen | null>(null);
  const reactIds = useMemo(() => (reactOn && reactions.vods.length ? bigPlayIds(events) : new Set<string>()), [reactOn, reactions.vods.length, events]);
  const [reactH, setReactH] = useState(0);
  // A VOD removed while its player is open (a pasted link's Remove) closes the player.
  useEffect(() => {
    if (react && !reactions.loading && !reactions.vods.some((v) => v.videoId === react.videoId)) setReact(null);
  }, [react?.videoId, reactions.vods.length, reactions.loading]);
  const openReaction = (playId: string, videoId: VideoId) => {
    const p = g?.plays.find((q) => q.id === playId);
    const v = reactions.vods.find((x) => x.videoId === videoId);
    if (!p || !v) {
      // Only a ▶ drawn from these same lists calls this, so a miss is a bug: say so instead of doing nothing.
      console.error(`Gridiron: a reaction ▶ asked for play ${playId} on video ${videoId}, which ${!p ? 'the game' : 'the VOD list'} doesn't have`);
      return;
    }
    setSelected(playId);
    setReact({ playId, videoId, seek: { sec: targetFor(p, v, reactions.anchors[videoId] ?? []).sec, n: (react?.seek.n ?? 0) + 1 } });
  };
  // A rail marker tapped while the player is open moves the player to that play, on the same streamer.
  const onMarker = (playId: string | null) => {
    pick(playId);
    if (react && playId && reactIds.has(playId)) openReaction(playId, react.videoId);
  };

  // Live opens on the field; a final opens on its story. A dot on Story when a key play lands while it's out of view.
  // The opening tab is decided once, when the game first loads: a game going final, or a replay, never moves the reader.
  // Before kickoff only the first tab has anything behind it, whatever the link says.
  const opened = useRef<Tab | null>(null);
  if (g && !opened.current) opened.current = g.state === 'post' ? 'story' : 'now';
  const tab: Tab = g && unplayed(g) ? 'now' : picked ?? opened.current ?? 'now';
  const seenMarks = useRef<number | null>(null);
  if (g && (seenMarks.current == null || tab === 'story')) seenMarks.current = marks.length;
  // No dot during a replay: every step there "lands" a play, and the reader is driving it.
  const storyNews = replay == null && tab !== 'story' && seenMarks.current != null && marks.length > seenMarks.current;
  const pickTab = (t: Tab) => {
    setTab(t);
    // The reaction player belongs to the Story tab; leaving it stops the video.
    if (t !== 'story') setReact(null);
    try {
      history.replaceState(null, '', `#/g/${id}/${t}`);
    } catch {
      // The frame refused; the tab still changes.
    }
    window.scrollTo(0, 0);
  };
  // On the row of tabs the arrows, Home and End move between them, as a screen reader's reader expects; the keys stop
  // there, or in a replay the arrows would step a play as well.
  const onTabKey = (e: KeyboardEvent) => {
    if (!g || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const reach = unplayed(g) ? TABS.slice(0, 1) : TABS;
    const at = reach.indexOf(tab);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: reach.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    e.stopPropagation();
    const next = reach[(to + reach.length) % reach.length];
    if (next !== tab) pickTab(next);
    ((e.currentTarget as HTMLElement).children[TABS.indexOf(next)] as HTMLElement).focus({ preventScroll: true });
  };
  // A sideways flick steps to the tab beside the open one (../hooks/useSwipe). Before kickoff there is only one.
  useSwipe((dir) => {
    const to = TABS[TABS.indexOf(tab) + dir];
    if (g && !unplayed(g) && to) pickTab(to);
  });

  const live = g?.state === 'in';
  // In the score bar the pill has a clock's width, so it says the same thing in fewer words.
  const pillAs = (short: boolean) => (
    <Fresh
      short={short}
      live={live}
      lastOk={read.acceptedAt}
      polling={poll.polling}
      error={poll.error}
      unreadable={!!read.problem}
      retryAt={poll.retryAt}
      onRefresh={feed.refresh}
    />
  );
  const pill = pillAs(false);

  if (!g) {
    if (replay != null) {
      // Not even the replay's first play could be built: say so, with the way out where the replay's bar was.
      return (
        <div class="app view-game">
          <p class="error">The replay can't start: ESPN's data for this game's first plays doesn't read.</p>
          <Dock
            replay={
              <div class="replay">
                <button class="replay-exit" onClick={() => (setReplay(null), setPlaying(false))}>
                  Exit
                </button>
              </div>
            }
          />
        </div>
      );
    }
    return (
      <div class="app view-game">
        {read.problem ? (
          <p class="error">
            ESPN sent this game in a shape Gridiron can't read yet. <NextCheck due={poll.polling ? poll.due : null} />
          </p>
        ) : poll.error ? (
          <p class="error">Couldn't load the game: {poll.error}</p>
        ) : (
          <p class="empty">Loading…</p>
        )}
        <Dock>{pill}</Dock>
      </div>
    );
  }

  // Everything below reads the game, so it is built inside the page's own boundary: a throw there shows a way out and
  // the pill instead of unmounting the page, and the feed above keeps polling.
  const view: Game = g;
  return (
    <Guard
      name="game page"
      retryKey={read.acceptedAt}
      polling={poll.polling}
      fallback={(retry, willRetry) => (
        <div class="app view-game">
          <p class="error">Something in ESPN's data broke this game's page.{willRetry ? ' It tries once more when a newer update reads.' : ''}</p>
          <p class="empty">
            <button class="week-next" onClick={retry}>
              Try again
            </button>
          </p>
          <Dock>{pill}</Dock>
        </div>
      )}
    >
      {() => {
        const g = view;
        const unkicked = unplayed(g);
        const canReplay = full?.state === 'post' && full.plays.length > 0;
        const poss = ahead?.possession ?? g.situation?.possessionId;
        const lastSnap = [...g.plays].reverse().find((p) => p.kind !== 'kick' || g.plays.length < 3) ?? g.lastPlay;
        const pivot = g.state === 'post' && !g.truncated ? biggestPlays(g, 1)[0] ?? null : null;
        const headline = pivot ?? lastSnap;
        const headClip = headline && !ahead ? clips.byPlay.get(headline.id) : undefined;
        const possLeft = possessionsLeft(g);
        const sit = g.situation;
        const spot: Spot | null = ahead
          ? ahead.spot
          : sit && sit.ytg != null && sit.down > 0
            ? { offenseId: sit.possessionId, ytg: sit.ytg, down: sit.down, distance: sit.distance }
            : null;
        const sitText = ahead ? ahead.situation : sit?.text;
        const redZone = ahead ? ahead.redZone : !!sit?.redZone;
        // Right after a score no ball is down: the page names the score, draws the play that made it and says what's next.
        const scored = live && !spot && !ahead ? justScored(g, events) : null;
        const scoredDrawn = !!scored && drawable(scored.play);
        // On the field itself when there's no play to draw there; nothing follows a replay's last play.
        const next = scoredDrawn && !(replay != null && shownCut === full?.plays.length) ? afterScore(g) : undefined;
        // The drive the page is on: the live one, or the one a score just ended.
        const drive = g.drives.find((d) => (scored ? d.plays.some((p) => p.id === scored.play.id) : d.isLive));
        // ESPN's header can trail its own play by a look, so a score just made counts from its play, for the side that made it.
        const made = (t: TeamInfo) => (scored?.teamId === t.id ? scored.play[t === g.home ? 'homeScore' : 'awayScore'] : undefined);
        const score = { away: ahead?.away ?? made(g.away), home: ahead?.home ?? made(g.home) };
        const giveaways = turnoverCounts(g);
        const won = results(g);
        const possChip = possLeft != null && possLeft < 6 && (
          <span class="sit-extra">
            <Icon name="clock" size={12} />
            {possessionsText(possLeft)}
          </span>
        );
        // Totals are compared with the average only once the game is over (a replay's cut is mid-game).
        const avg: AvgCtx = { base, id: baseId, final: g.state === 'post' && !g.truncated };

        return (
          <div
            class={`app view-game${short ? ' is-short' : ''}${pinned ? '' : ' is-unpinned'}${react && tab === 'story' && reactOn ? ' has-react' : ''}${replay != null ? ' is-replaying' : ''}`}
            style={{ ...(headH ? { '--head-h': `${headH}px` } : {}), ...(react && reactH ? { '--react-h': `${reactH}px` } : {}) }}
          >
            <div class="game-head" ref={headRef}>
              <header class="scorebar">
                {/* A team's page lists this game's result, so a stray thumb on the bar mustn't open it during a replay. */}
                <TeamCell t={withScore(g.away, score.away)} opens={replay == null} poss={poss === g.away.id} tos={sit?.awayTimeouts ?? null} giveaways={giveaways.away} pre={unkicked} result={won.away} />
                <div class="sbar-mid">
                  <div class={`clock${g.state === 'pre' || g.state === 'off' ? ' is-pre' : ''}`}>{g.clockText}</div>
                  {/* On a final too: it's the only way to ask again. The offline copy has nothing to ask. */}
                  {replay != null ? <span class="sbar-tag">Replay</span> : g.state !== 'post' || !SNAPSHOT ? pillAs(true) : null}
                </div>
                <TeamCell t={withScore(g.home, score.home)} opens={replay == null} poss={poss === g.home.id} tos={sit?.homeTimeouts ?? null} giveaways={giveaways.home} pre={unkicked} result={won.home} />
              </header>
              {/* A screen reader hears a score change as it lands; never in a replay, where every step would speak. */}
              <p class="sr" aria-live="polite">
                {!unkicked && replay == null ? scoreLine(withScore(g.away, score.away), withScore(g.home, score.home), g.state === 'post') : ''}
              </p>
            </div>
            {/* The dock comes before the tab it opens, so a keyboard and a screen reader meet the tabs first; it is
                fixed to the bottom of the screen all the same. */}
            <Dock
              tabs={
                <div class="tabs" role="tablist" aria-label="Game" onKeyDown={onTabKey}>
                  {TABS.map((t) => (
                    <button
                      key={t}
                      id={`tab-${t}`}
                      role="tab"
                      class={`tab${tab === t ? ' is-on' : ''}`}
                      aria-selected={tab === t}
                      aria-controls={tab === t ? PANEL_ID : undefined}
                      // One stop for the Tab key, the open one; the arrows do the rest (onTabKey).
                      tabIndex={tab === t ? 0 : -1}
                      // Before kickoff there's nothing behind the other four.
                      disabled={unkicked && t !== 'now'}
                      onClick={() => pickTab(t)}
                    >
                      <Icon name={TAB_ICON[t]} size={20} />
                      {tabLabel(t, g)}
                      {t === 'story' && storyNews && <span class="tab-dot" aria-label="new key play" />}
                    </button>
                  ))}
                </div>
              }
              // One place for the way into a replay and the way out, under the thumb.
              action={
                replay != null ? (
                  <button class="dock-act is-exit" onClick={() => (setReplay(null), setPlaying(false))} title="Leave the replay">
                    <span>
                      <i class="act-x" aria-hidden="true" />
                      Exit
                    </span>
                  </button>
                ) : canReplay ? (
                  <button class="dock-act" onClick={() => (setReplay(1), setPlaying(true))} title="Replay this game play by play, as if live">
                    <span>
                      <i class="act-play" aria-hidden="true" />
                      Replay
                    </span>
                  </button>
                ) : undefined
              }
              replay={
                replay != null && full ? (
                  // The replay's own bar sits on top of the tabs, so both stay under the thumb.
                  <div class="replay">
                    <button class="replay-toggle" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'}>
                      {playing ? '❚❚' : '▶'}
                    </button>
                    <button class="replay-step" onClick={() => stepReplay(-1)} disabled={replay <= 1} aria-label="One play back" title="One play back">
                      <Icon name="play-back" size={16} />
                    </button>
                    <div class="replay-at">
                      {/* The play the page is showing: when a cut can't be built, the one it holds at, not the one asked for. */}
                      <span class={`replay-pos${replayStuck ? ' is-held' : ''}`} title={replayStuck ? `Held at play ${shownCut}: play ${replay} doesn't read` : undefined}>
                        Play {shownCut}/{full.plays.length}
                      </span>
                      <input
                        class="replay-scrub"
                        type="range"
                        min={1}
                        max={full.plays.length}
                        value={replay}
                        onInput={(e) => (setPlaying(false), setReplay(Number((e.target as HTMLInputElement).value)))}
                        aria-label="Replay position"
                        aria-valuetext={`Play ${shownCut} of ${full.plays.length}`}
                      />
                    </div>
                    <button class="replay-step" onClick={() => stepReplay(1)} disabled={replay >= full.plays.length} aria-label="One play on" title="One play on">
                      <Icon name="play-on" size={16} />
                    </button>
                  </div>
                ) : undefined
              }
            />
            {read.problem && replay == null && <StuckNote at={read.acceptedAt} due={poll.polling ? poll.due : null} />}
            {/* The offline copy checks nothing, so it has no kickoff to wait for. */}
            {g.state === 'pre' && !SNAPSHOT && <KickoffNote kickoff={g.kickoff} timeValid={read.data?.header.timeValid !== false && read.data?.header.competitions[0].timeValid !== false} />}

            {replayStuck && <p class="feed-note" role="status">The replay can't go past this play: ESPN's data for the next one doesn't read.</p>}

            {tab === 'now' && (
              <TabGuard key="now" tab="now" name={tabLabel('now', g)} retryKey={read.acceptedAt} polling={poll.polling}>
                {() => (
                  <section class="surface" {...panelFor('now')}>
                    {unkicked && <Preview g={g} data={read.data} />}
                    {g.state === 'post' && !g.truncated && <LineScore g={g} />}
                    {pivot && drawable(pivot) && <Field g={g} spot={null} play={pivot} />}
                    {sitText && (
                      <div class={`situation${redZone ? ' is-redzone' : ''}`}>
                        <span class="sit-text">{sitText}</span>
                        {redZone && (
                          <span class="sit-extra">
                            <Icon name="zone" size={12} />
                            Red zone
                          </span>
                        )}
                        {!spot && possChip}
                      </div>
                    )}
                    {scored && (
                      <div class="situation" style={teamVars(scored.teamId === g.home.id ? g.home : g.away)}>
                        <span class={`mk mk-${scored.kind} is-static`} aria-hidden="true">
                          <StoryIcon kind={scored.kind} />
                        </span>
                        <span class="sit-text">
                          {scored.teamId === g.home.id ? g.home.abbr : g.away.abbr} {scored.label}
                        </span>
                        {next && <span class="sit-extra">{next}</span>}
                      </div>
                    )}
                    {live && <Field g={g} spot={spot} note={fieldNote(g)} play={scoredDrawn ? scored?.play : undefined} withDrive />}
                    {live && spot && <DriveLine g={g} d={drive?.teamId === spot.offenseId ? drive : undefined} left={spot.ytg}>{possChip}</DriveLine>}
                    {scoredDrawn && scored && (
                      <DriveLine g={g} d={drive} left={scored.kind === 'td' ? 0 : scored.play.ytg}>
                        {possChip}
                      </DriveLine>
                    )}
                    {ahead ? (
                      <div class="lastplay">
                        <div class="lp-label">
                          Last play<span class="lp-age"> · just in, details to follow</span>
                        </div>
                        {/* No swing badge here: the summary may be several plays behind, so a difference would span them all. */}
                        <div class="lp-text" title={ahead.text}>
                          {shortPlay(ahead.text)}
                        </div>
                      </div>
                    ) : headline && (
                      <div class="lastplay">
                        <div class="lp-label">
                          {pivot ? `Play of the game · ${periodLabel(pivot.period)} ${pivot.clock}` : g.state === 'post' ? 'Final play' : 'Last play'}
                          {live && replay == null && headline.wallclock && <PlayAge at={headline.wallclock} />}
                        </div>
                        <div class="lp-text" title={headline.text}>
                          {shortPlay(headline.text)}
                        </div>
                        {/* One badge on the surface: who the play swung toward. Its EPA is in Story, under Drives. */}
                        <div class="play-badges">
                          <WpDelta g={g} p={headline} />
                        </div>
                        {headClip && <ClipThumb clip={headClip} />}
                      </div>
                    )}
                    {live && <Earlier d={drive} shown={ahead ? null : headline?.id ?? null} />}
                    <WpRow g={g} onOpen={() => pickTab('story')} />
                    {!unkicked && <Glance g={g} onMore={() => pickTab('stats')} />}
                    {live && replay == null && <AlsoLive board={sb.data} id={id} />}
                    {g.state === 'post' && clips.game.length > 0 && (
                      <div class="game-clips">
                        <h3 class="sub-title">Highlights</h3>
                        {clips.game.map((c) => (
                          <div class="game-clip" key={c.id}>
                            <ClipThumb clip={c} />
                            <span>{c.headline}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </TabGuard>
            )}

            {tab === 'story' && (
              <TabGuard key="story" tab="story" name="Story" retryKey={read.acceptedAt} polling={poll.polling}>
                {() => (
                  <section class="tabpane is-story" {...panelFor('story')}>
                    {/* The chart, its rail and the chips stay pinned under the score bar while the list scrolls beneath them. */}
                    <div class="story">
                      <div class="story-pin" ref={pinRef}>
                        {g.plays.length > 0 ? (
                          <WpChart g={g} marks={marks} clipIds={clipIds} reactIds={reactIds} selected={selected} onSelect={scrub} onMarker={onMarker} short={short} />
                        ) : (
                          <p class="empty">The story starts at kickoff.</p>
                        )}
                        <StoryFilters on={filters} counts={counts} onToggle={toggleFilter} />
                      </div>
                      {storyProblem ? (
                        <p class="error">The story couldn't be read from ESPN's data.</p>
                      ) : (
                        <KeyPlays
                          g={g}
                          rows={rows}
                          total={events.length}
                          clips={clips.byPlay}
                          selected={selected}
                          // The reaction player leaves no room for the picture; it comes back when the player closes.
                          drawn={react ? null : drawn}
                          opens={replay == null}
                          onSelect={pick}
                          reactIds={reactIds}
                          renderReact={(p) => <ReactButtons play={p} r={reactions} onGo={(v) => openReaction(p.id, v)} />}
                        />
                      )}
                      {/* After the list, which is what a live game's reader came for. The game itself, not a replay's cut
                          of a final (which reads as 'in'). */}
                      {REACTIONS_ON && full?.state === 'in' && <p class="react-live">Streamer reactions open once the game is final and the streams' VODs are up.</p>}
                    </div>
                    {reactOn && (
                      <Fold
                        id="story-reactions"
                        label="Reactions"
                        headline={reactions.loading ? 'Loading…' : reactions.vods.length ? `${reactions.vods.length} streamer${reactions.vods.length === 1 ? '' : 's'}` : 'Add a streamer'}
                      >
                        <ReactionsList
                          r={{
                            ...reactions,
                            // Removing the link that's playing closes the player first.
                            remove: (v) => {
                              if (react?.videoId === v) setReact(null);
                              reactions.remove(v);
                            },
                          }}
                        />
                      </Fold>
                    )}
                    {reactOn && react && <ReactPanel g={g} r={reactions} open={react} onOpen={setReact} onClose={() => setReact(null)} onHeight={setReactH} />}
                    {/* The drives sit past the list, one tap away, so the pinned chart never rides over them. */}
                    {g.drives.length > 0 && (
                      <Fold id="story-drives" label="Drives" headline={`${g.drives.length} drive${g.drives.length === 1 ? '' : 's'}`}>
                        <Drives g={g} fresh={fresh} />
                      </Fold>
                    )}
                  </section>
                )}
              </TabGuard>
            )}

            {tab === 'standouts' && (
              <TabGuard key="standouts" tab="standouts" name="Standouts" retryKey={read.acceptedAt} polling={poll.polling}>
                {() => (
                  <section class="tabpane" {...panelFor('standouts')}>
                    <Standouts g={g} base={base} epReady={!!ep} opens={replay == null} />
                  </section>
                )}
              </TabGuard>
            )}

            {tab === 'stats' && (
              <TabGuard key="stats" tab="stats" name="Stats" retryKey={read.acceptedAt} polling={poll.polling}>
                {() => (
                  <section class="tabpane" {...panelFor('stats')}>
                    <BaselineSwitch base={base} id={baseId} onPick={pickBase} />
                    {!g.truncated && <TeamStats g={g} avg={avg} />}
                    {g.plays.length > 0 && (
                      <>
                        <h3 class="sub-title">{g.truncated ? 'Through this play' : "How well they're playing"}</h3>
                        <Numbers g={g} epReady={!!ep} avg={avg} opens={replay == null} />
                      </>
                    )}
                    {/* A replay's box score is the finished game's, so it is never beside the replay's own numbers. */}
                    {g.truncated && full && !!full.box?.teams?.length && (
                      <EndingFold id="stats-final" label="Final totals">
                        <TeamStats g={full} avg={{ ...avg, final: true }} />
                      </EndingFold>
                    )}
                    {g.state === 'post' && !g.truncated && <Advanced g={g} />}
                  </section>
                )}
              </TabGuard>
            )}

            {tab === 'players' && (
              <TabGuard key="players" tab="players" name="Players" retryKey={read.acceptedAt} polling={poll.polling}>
                {() => (
                  <section class="tabpane" {...panelFor('players')}>
                    <Players g={g} avg={avg} onPick={pickBase} />
                  </section>
                )}
              </TabGuard>
            )}

            <Footer />
          </div>
        );
      }}
    </Guard>
  );
}

/**
 * An error boundary that keeps the game page alive. A crash inside it shows `fallback` (with a retry) in its place;
 * the feed, and whatever sits outside it, carry on. Once per crash, when a newer accepted game arrives (`retryKey`
 * changes), it tries once more on its own, logged; if that crashes too, only the retry button tries again. A render
 * that gets through ends the crash, so a later one gets its own automatic retry. `willRetry` tells the fallback
 * whether that automatic retry is still to come (it is only while the feed is polling and it hasn't been spent). The
 * content is a function so that it is built inside the boundary (by TabBody), not in GamePage's own render, which no
 * boundary can catch.
 */
function Guard({
  name,
  retryKey,
  polling,
  children,
  fallback,
}: {
  name: string;
  retryKey: unknown;
  /** The feed will fetch again on its own, so a newer game can arrive. */
  polling: boolean;
  children: () => ComponentChildren;
  fallback: (retry: () => void, willRetry: boolean) => ComponentChildren;
}) {
  const keyNow = useRef(retryKey);
  keyNow.current = retryKey;
  const crashedAt = useRef<unknown>(undefined);
  const autoRetried = useRef(false);
  const [error, reset] = useErrorBoundary((e) => {
    crashedAt.current = keyNow.current;
    console.error(`Gridiron: the ${name} crashed`, e);
  });
  useEffect(() => {
    if (!error || autoRetried.current || retryKey === crashedAt.current) return;
    autoRetried.current = true;
    console.warn(`Gridiron: a newer update arrived; trying the ${name} once more (if it crashes again, only "Try again" retries it)`);
    reset();
  }, [error, retryKey]);
  if (!error) {
    return (
      <TabBody
        render={children}
        onRendered={() => {
          autoRetried.current = false;
        }}
      />
    );
  }
  return (
    <>
      {fallback(() => {
        autoRetried.current = false;
        reset();
      }, polling && !autoRetried.current)}
    </>
  );
}

/** One tab's boundary: a crash shows "Try again" in the tab's place and resets only that tab; the score bar, the pill
 *  and the polling carry on. */
function TabGuard({ tab, name, retryKey, polling, children }: { tab: Tab; name: string; retryKey: unknown; polling: boolean; children: () => ComponentChildren }) {
  return (
    <Guard
      name={`${name} tab`}
      retryKey={retryKey}
      polling={polling}
      fallback={(retry, willRetry) => (
        <section class="tabpane tab-crash" {...panelFor(tab)}>
          <p class="error">
            Something in ESPN's data broke the {name} tab.{willRetry ? ' It tries once more when a newer update reads.' : ''}
          </p>
          <p class="empty">
            <button class="week-next" onClick={retry}>
              Try again
            </button>
          </p>
        </section>
      )}
    >
      {children}
    </Guard>
  );
}

/** Builds a guarded view. `onRendered` runs after a render that got through (a render that throws runs no effects),
 *  which is how its Guard knows a crash is over. */
function TabBody({ render, onRendered }: { render: () => ComponentChildren; onRendered: () => void }) {
  useEffect(onRendered);
  return <>{render()}</>;
}

/** The bottom bar, where a thumb already is: back to the games, then the tabs (or, on a page with no game to show, the
 *  pill), then `action`, the one button a final has. A replay's own bar rides on top of it. */
function Dock({ children, tabs, replay, action }: { children?: ComponentChildren; tabs?: ComponentChildren; replay?: ComponentChildren; action?: ComponentChildren }) {
  const week = useBoardWeek();
  return (
    <div class={`dock${tabs ? ' has-tabs' : ''}${action ? ' has-act' : ''}${replay ? ' is-replay' : ''}`}>
      {replay}
      <nav class="dock-row" aria-label="Game">
        <a class="dock-back" href={boardHref()} onClick={linkTo(null)}>
          {week ? weekLabel(weekStops(null), week.seasonType, week.week) : 'This week'}
        </a>
        {tabs ?? <span class="dock-right">{children}</span>}
        {action}
      </nav>
    </div>
  );
}

/** The row that opens Story: what the win probability says, and its line. */
function WpRow({ g, onOpen }: { g: Game; onOpen: () => void }) {
  const story = wpStory(g);
  if (!story) return null;
  return (
    <button class="jump-row is-wp" onClick={onOpen} title={story.long}>
      <span class="jump-text">
        <span class="sec-label">Win probability</span>
        <span class="sec-head">{story.text}</span>
      </span>
      <WpSpark g={g} />
      <span class="chev" aria-hidden="true" />
    </button>
  );
}

/** The game's shape beside its one-line answer: the win-probability line, home on top. It stretches to the row. */
function WpSpark({ g }: { g: Game }) {
  const pts = g.plays.filter((p) => p.wpHome != null);
  // Under eight points the line is a flat stub that reads as broken.
  if (pts.length < 8) return <span class="spark" />;
  const last = pts[pts.length - 1];
  const x = (s: number) => ((s / Math.max(g.regulationSec, last.gameSec)) * 100).toFixed(1);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.gameSec)},${(1 + (1 - p.wpHome!) * 30).toFixed(1)}`).join(' ');
  return (
    <svg class="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true" style={teamVars(last.wpHome! >= 0.5 ? g.home : g.away)}>
      <path class="spark-fill" d={`${d} L${x(last.gameSec)},16 L${x(pts[0].gameSec)},16 Z`} />
      <line class="spark-mid" x1="0" x2="100" y1="16" y2="16" />
      <path class="spark-line" d={d} />
    </svg>
  );
}

function tabLabel(t: Tab, g: Game): string {
  if (t === 'now') return unplayed(g) ? 'Preview' : g.state === 'post' ? 'Final' : g.state === 'off' ? 'Game' : 'Live';
  return t === 'story' ? 'Story' : t === 'standouts' ? 'Standouts' : t === 'stats' ? 'Stats' : 'Players';
}

// What the field says when there's no ball on it.
function fieldNote(g: Game): string | undefined {
  return breakNote(g) ?? afterScore(g)?.toUpperCase();
}

/** The score the game's last play made, until the next one lands; none once a quarter's end or halftime is what's on. */
function justScored(g: Game, events: Moment[]): Moment | null {
  if (!g.lastPlay?.scoring || breakNote(g)) return null;
  return events.find((m) => m.primary && m.score != null && m.play.id === g.lastPlay!.id) ?? null;
}

// Giveaways so far. ESPN's box score is the truth, but in a replay it's the final one, so count the plays instead.
function turnoverCounts(g: Game): { away: number; home: number } {
  const fromBox = (id: string) => Number(g.box?.teams?.find((t) => t.team?.id === id)?.statistics?.find((s) => s?.name === 'turnovers')?.displayValue);
  const a = fromBox(g.away.id);
  const h = fromBox(g.home.id);
  if (!g.truncated && Number.isFinite(a) && Number.isFinite(h)) return { away: a, home: h };
  const lost = giveaways(g);
  return { away: lost.filter((x) => x.teamId === g.away.id).length, home: lost.filter((x) => x.teamId === g.home.id).length };
}

// Two rows from the Stats tab, the ones a glance wants: who's moving the ball, who's had it. (Turnovers are already
// under each score.)
const GLANCE = ['totalYards', 'possessionTime'];

// A replay's box score is the final one, so there the rows are counted from the plays it has reached.
const REPLAY_GLANCE: { label: string; val: (n: TeamNumbers) => number; show: (v: number) => string }[] = [
  { label: 'Success rate', val: (n) => n.successRate ?? 0, show: (v) => pct(v) },
  { label: 'Explosive plays', val: (n) => n.explosives, show: String },
];

function glanceLines(g: Game): Line[] {
  if (g.truncated) {
    const a = teamNumbers(g, g.away);
    const h = teamNumbers(g, g.home);
    if (!a.plays || !h.plays) return [];
    return REPLAY_GLANCE.map(({ label, val, show }) => {
      const [av, hv] = [val(a), val(h)];
      return { key: label, label, away: show(av), home: show(hv), av, hv, win: av === hv ? null : av > hv ? 'a' : 'h', bar: true };
    });
  }
  const rows = compareRows(g);
  return GLANCE.map((k) => rows.find((r) => r.key === k))
    .filter((r): r is CompareRow => !!r)
    .map((r) => ({ key: r.key, label: r.label, away: r.away, home: r.home, av: r.av, hv: r.hv, win: edge(r), icon: r.icon, bar: true }));
}

function Glance({ g, onMore }: { g: Game; onMore: () => void }) {
  const lines = glanceLines(g);
  if (!lines.length) return null;
  return (
    <div class="glance">
      {/* The heads are for a screen reader only here, so they're given as words: a team tap nobody sees would still
          take the keyboard. */}
      <Compare g={g} lines={lines} heads={[g.away.abbr, g.home.abbr]} />
      <button class="jump-row is-small" onClick={onMore}>
        <span class="sec-label">All team stats</span>
        <span class="chev" aria-hidden="true" />
      </button>
    </div>
  );
}

/** The day's other games in progress, one tap away without going back to the week. They come from the scoreboard this
 *  page already polls for its timeouts, so they cost no request. */
function AlsoLive({ board, id }: { board: EspnScoreboard | null; id: string }) {
  const games = board?.events.filter((e) => e.id !== id && e.status.type.state === 'in') ?? [];
  if (!games.length) return null;
  return (
    <div class="sb-list also-live">
      <Group title="Also live" games={games} />
    </div>
  );
}

function possessionsText(n: number): string {
  const k = Math.max(1, Math.round(n));
  return `≈${k} drive${k === 1 ? '' : 's'} left, both teams`;
}

// The newer feed's score wins while it's ahead; never lower than what the play-by-play already shows.
function withScore(t: TeamInfo, s: number | undefined): TeamInfo {
  return s != null && Number.isFinite(s) && s > t.score ? { ...t, score: s } : t;
}

const scoreLine = (away: TeamInfo, home: TeamInfo, final: boolean) => `${final ? 'Final: ' : ''}${away.abbr} ${away.score}, ${home.abbr} ${home.score}`;

type Result = 'winner' | 'loser' | null;

/** A final's winner and loser (a tie, a live game and a replay's cut have neither). */
function results(g: Game): { away: Result; home: Result } {
  if (g.state !== 'post' || g.truncated || g.away.score === g.home.score) return { away: null, home: null };
  const awayWon = g.away.score > g.home.score;
  return { away: awayWon ? 'winner' : 'loser', home: awayWon ? 'loser' : 'winner' };
}

function TeamCell({ t, opens, poss, tos, giveaways, pre, result }: { t: TeamInfo; opens: boolean; poss: boolean; tos: number | null; giveaways: number; pre: boolean; result: Result }) {
  return (
    <div class={`sbar-team ${t.side}${fillClass(t)}${result ? ` is-${result}` : ''}`} style={teamVars(t)} {...(opens ? teamTap(t.abbr) : {})}>
      {t.logo && <Logo src={smallLogo(t.logo, 80)} abbr={t.abbr} size={32} on={t.fill?.logo} />}
      <span class="abbr">{t.abbr}</span>
      {/* Before kickoff the record, not a 0 that reads like a score. */}
      <span class={`score${pre ? ' is-pre' : ''}`}>{pre ? t.record : t.score}</span>
      {poss && <span class="poss" aria-label="has the ball" />}
      {/* the winner: a mark pointing at the score (and a lighter, smaller score for the loser), not colour alone */}
      {result === 'winner' && (
        <>
          <span class="win-mark" aria-hidden="true" />
          <span class="sr">winner</span>
        </>
      )}
      {!pre && (
        <span class="sbar-glyphs">
          {tos != null && (
            <span class="tos" aria-label={`${tos} timeouts left`} title={`${tos} timeouts left`}>
              {[0, 1, 2].map((i) => (
                <span key={i} class={`to${i >= tos ? ' used' : ''}`} />
              ))}
            </span>
          )}
          {giveaways > 0 && (
            <span class="giveaways" aria-label={`${giveaways} turnover${giveaways === 1 ? '' : 's'}`} title={`${giveaways} turnover${giveaways === 1 ? '' : 's'}`}>
              <Icon name="turnover" size={12} />
              {giveaways}
            </span>
          )}
        </span>
      )}
    </div>
  );
}

// Under the field: the drive in words, since the field shows it in yards, then whatever else belongs on the line.
// Yards count from the drive's first snap to the ball now, the same span the field draws. `left`: yards to the goal.
function DriveLine({ g, d, left, children }: { g: Game; d: Drive | undefined; left: number; children?: ComponentChildren }) {
  if (!d) return children ? <div class="driveline">{children}</div> : null;
  const t = d.teamId === g.home.id ? g.home : g.away;
  const first = firstSnap(d);
  const snaps = d.plays.filter((p) => (p.kind === 'pass' || p.kind === 'rush') && p.down > 0 && !p.noPlay);
  const yards = first ? Math.round(first.ytg - left) : 0;
  return (
    <div class="driveline" style={teamVars(t)}>
      <Icon name="ball" size={14} />
      <b>{t.abbr} drive</b>
      {first ? (
        <>
          <span>
            {snaps.length} play{snaps.length === 1 ? '' : 's'}
          </span>
          <span>
            {yards} yd{Math.abs(yards) === 1 ? '' : 's'}
          </span>
        </>
      ) : (
        <span>first snap next</span>
      )}
      {children}
    </div>
  );
}

/** How many of the drive's earlier snaps the Live tab lists: a glance back, not the whole drive (Story has that). */
const EARLIER_MAX = 3;

/** For a reader who looked away: the drive's snaps before the last play, newest first, one line each (a tap opens it). `shown`: the play
 *  the card above already tells (none of these, while the scoreboard is a snap ahead of the summary). */
function Earlier({ d, shown }: { d: Drive | undefined; shown: string | null }) {
  const plays = (d?.plays ?? []).filter((p) => p.id !== shown && p.kind !== 'kick' && p.down > 0).slice(-EARLIER_MAX).reverse();
  if (!plays.length) return null;
  return (
    <div class="earlier">
      <h3 class="sr">Earlier this drive</h3>
      <ol>
        {plays.map((p) => (
          <EarlierPlay key={p.id} p={p} />
        ))}
      </ol>
    </div>
  );
}

function EarlierPlay({ p }: { p: Play }) {
  const [open, setOpen] = useState(false);
  const [ref, cut] = useCut<HTMLSpanElement>(`${open}${p.text}`);
  const more = cut || open;
  return (
    <li>
      <div class={`earlier-play${more ? ' is-cut' : ''}${open ? ' is-open' : ''}`} {...openable(more, open, () => setOpen(!open))}>
        <b>{p.ddText}</b>
        <span ref={ref}>{shortPlay(p.text)}</span>
        {/* The line may be cut before it gets to the yards; a play a flag wiped out gained none. */}
        {!p.noPlay && <em>{signed(p.yards, 0)}</em>}
        <i class={more ? `chev ${open ? 'is-up' : 'is-down'}` : 'chev-room'} aria-hidden="true" />
      </div>
    </li>
  );
}

// The newest update couldn't be read: said on the page, not only on the pill, with how old the game shown is, and
// whether anything is still fetching (the feed retries for a while, ../hooks/feed UNREADABLE_RETRY_MS).
function StuckNote({ at, due }: { at: number | null; due: number | null }) {
  const now = useNow(5000);
  return (
    <p class="feed-note" role="status">
      Can't read ESPN's latest update{at ? `; showing the game as of ${agoText(now - at)}` : ''}. {nextCheckText(due, now)}
    </p>
  );
}

function NextCheck({ due }: { due: number | null }) {
  const now = useNow(5000);
  return <>{nextCheckText(due, now)}</>;
}

// A game still "pre" well past its kickoff time, or with no kickoff time at all: the page says what the schedule is
// doing (../espn/cadence), Data Saver's stretch included.
function KickoffNote({ kickoff, timeValid }: { kickoff: string; timeValid: boolean }) {
  const now = useNow(30_000);
  const wait = kickoffWait(kickoff, now, timeValid);
  if (wait === 'ahead' || wait === 'due') return null;
  const stretch = browserDeps.saveData() ? DATA_SAVER_FACTOR : 1;
  const at = new Date(kickoff).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const text =
    wait === 'unknown'
      ? `Kickoff time not set yet; checking every ${PRE_MAX_WAIT_MS / 3_600_000} h.`
      : wait === 'delayed'
        ? `Kickoff delayed? It was due at ${at} and ESPN hasn't started the game. Checking every ${Math.round((DELAYED_MS * stretch) / 60_000)} min.`
        : `Stopped waiting for kickoff: ESPN still hasn't started the game ${Math.round(KICKOFF_WINDOW_MS / 3_600_000)} hours after it was due. Tap the pill to check.`;
  return (
    <p class="feed-note" role="status">
      {text}
    </p>
  );
}

// How long ago ESPN says the play happened: the data's age, as opposed to the pill's "when we last checked".
function PlayAge({ at }: { at: string }) {
  const now = useNow(5000);
  const t = new Date(at).getTime();
  if (!Number.isFinite(t)) return null;
  return <span class="lp-age"> · {agoText(now - t)}</span>;
}

