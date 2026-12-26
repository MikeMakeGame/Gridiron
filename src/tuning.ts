// Every number and switch behind streamer reactions, the zoomable timeline, the team taps and the tab swipe, in one
// place. Older parts of the page keep their constants beside the code that reads them (SWING in ./stats/moments,
// PIN_MAX_SHARE in ./hooks/usePoll); these are new and live here so each open product call is one edit.
import type { MomentGroup } from './stats/moments';

/** What a tap on a team's logo and letters opens on a game tile: that team's page, or the game like the rest of the
 *  tile. Every other place that names a team opens its page either way. */
export const TILE_LOGO_OPENS: 'team' | 'game' = 'team';

/** Streamer reactions embed YouTube's player (youtube-nocookie.com) and ask YouTube's oEmbed for a
 *  pasted link's title, and nothing loads from either until the viewer taps. False takes the whole feature off the
 *  page: no ▶, no Reactions fold, no live-game line, and both YouTube URLs in ../espn/hosts return null. This is the
 *  only edit: the tests check whichever state this is in, and the README's privacy line is worded true for both. (If
 *  reactions stay off for good, the README's "streamer reactions" feature bullet can go too; nothing depends on it.) */
export const REACTIONS_ON = true;

/** What a big moment is: any event in one of these chip groups gets a ▶ per streamer. Scores, any
 *  turnover (a stop on 4th down is in Turnovers), any play that swung win probability 10+ points (Big swings: SWING
 *  in ./stats/moments), and any play with a highlight clip. Add or drop a group here; `isBigMoment` reads only this. */
export const BIG_MOMENT_GROUPS: readonly MomentGroup[] = ['scores', 'turnovers', 'swings', 'clips'];

/** A synced ▶ lands this many seconds before the moment's reaction, so the reaction isn't missed. */
export const LEAD_SEC = 5;

/** The rough guess (play wallclock minus stream start, before any sync) already lands early by the streamer's TV lag
 *  (TV services run about 20-90 s behind the field), so it takes no lead of its own by default. */
export const GUESS_LEAD_SEC = 0;

/** How long the page waits for YouTube's oEmbed answer to a pasted link. */
export const OEMBED_TIMEOUT_MS = 8000;

/** The page says "listening" to a new player this often (YouTube's own script uses 250 ms), this many times, until
 *  it answers; after that it logs once that Sync here can't read the player's position. */
export const PLAYER_HELLO_MS = 250;
export const PLAYER_HELLO_TRIES = 40;

// ---- the zoomable timeline ---------------------------------------------------------------------------------------

/** The narrowest window the chart zooms to, in game seconds (two minutes of game clock). */
export const ZOOM_MIN_SPAN_SEC = 120;

/** One step of a desktop pinch (ctrl + wheel, which is what a trackpad pinch sends) scales the window by this much. */
export const ZOOM_WHEEL_STEP = 1.15;

/** The "Zoom" button zooms in by this much around the picked play (or the window's middle); "Full" undoes it. */
export const ZOOM_BUTTON_FACTOR = 3;

/** Zoomed in, a quarter's label shows only when at least this share of the window shows that quarter. */
export const QUARTER_LABEL_MIN_SHARE = 0.06;

/** One arrow key on the focused overview strip moves the window by this share of its width. */
export const BRUSH_KEY_STEP = 0.1;

/** How far apart (px) two marks sit at least on one team's rail: a mark's own width, so neighbours never overlap. */
export const LANE_GAP = 21;

/** The overview strip under the chart: its height (px) on a normal and a short screen. */
export const BRUSH_H = 18;
export const BRUSH_H_SHORT = 14;

/** A drag that starts this close (px) to an edge of the brush's window resizes that edge instead of moving the window. */
export const BRUSH_EDGE_PX = 12;

// ---- swiping between a game's tabs (./hooks/useSwipe) ------------------------------------------------------------

/** A flick changes the tab only if it travels at least this far sideways (px)... */
export const SWIPE_MIN_PX = 64;
/** ...in at most this long (a slow drag is a reader's thumb resting, not a flick)... */
export const SWIPE_MAX_MS = 600;
/** ...and at least this many times further sideways than up or down (a scroll that drifts stays a scroll). */
export const SWIPE_SLOPE = 2.2;
/** A touch that starts this close (px) to the left or right edge of the screen is the browser's own back gesture. */
export const SWIPE_EDGE_PX = 24;
