// Whole-game win probability. Home on top. Drag or tap to read any play; what it says shows above the chart, where the
// finger doesn't cover it. The story's events the filter chips leave on (scores, turnovers, big swings, ...) are marked
// on two rails: the home team's along the chart's top edge, the away team's along its bottom. A mark sits on the rail of
// the team its row in the list names (a lost fumble on the side that lost it).
// Zoomable: the Zoom button, a pinch (ctrl + wheel, or a trackpad pinch, on a desktop) and, once zoomed, the overview
// strip under the chart, whose window drags; the rails' markers re-lay for the window. One finger on the chart still
// reads plays. The window's arithmetic: ../timeline/zoom.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Game } from '../espn/model';
import { periodLabel } from '../espn/model';
import { useWidth } from '../hooks/usePoll';
import { openable, useCut } from '../hooks/useCut';
import { shortPlay, teamVars } from '../format';
import { railMarks, type Moment } from '../stats/moments';
import { favourite, wpStory } from '../stats/wpstory';
import { brushDrag, brushMode, clampWin, fullWin, isFullWin, pinchWin, toSec, toX, zoomAround, type BrushMode, type Win } from '../timeline/zoom';
import { BRUSH_EDGE_PX, BRUSH_H, BRUSH_H_SHORT, BRUSH_KEY_STEP, LANE_GAP, QUARTER_LABEL_MIN_SHARE, ZOOM_BUTTON_FACTOR, ZOOM_WHEEL_STEP } from '../tuning';
import { StoryIcon } from './StoryIcons';

export function WpChart({
  g,
  marks = [],
  clipIds,
  reactIds,
  selected = null,
  onSelect,
  onMarker,
  short = false,
}: {
  g: Game;
  marks?: Moment[];
  clipIds?: Set<string>;
  /** Plays with streamer reactions: their markers wear a small ▶. */
  reactIds?: Set<string>;
  selected?: string | null;
  onSelect?: (playId: string | null) => void;
  /** A marker tap (as opposed to a drag along the chart); defaults to `onSelect`. */
  onMarker?: (playId: string | null) => void;
  /** A short screen (../hooks/usePoll `isShortScreen`, re-decided only on a rotation, so never mid-scroll). */
  short?: boolean;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  // The overview strip is on the page only while zoomed, so it measures itself when it arrives.
  const [brushRef, bw] = useWidth<HTMLDivElement>();
  // On a short screen the pinned chart gives up height so the list under it keeps most of the screen.
  const H = short ? 58 : 84;
  const BH = short ? BRUSH_H_SHORT : BRUSH_H;
  const pts = g.plays.filter((p) => p.wpHome != null);
  // The whole game, overtime included (../espn/model `regulationSec` grows with the periods played).
  const span = g.regulationSec;
  const [zoom, setZoom] = useState<Win | null>(null);
  const win = zoom ? clampWin(zoom, span) : fullWin(span);
  const zoomed = !isFullWin(win, span);
  const x = (s: number) => toX(s, win, w);
  const y = (wp: number) => 4 + (1 - wp) * (H - 8);
  const inWin = (s: number) => s >= win.s0 - 0.5 && s <= win.s1 + 0.5;

  // A new game opens on the whole game.
  useEffect(() => setZoom(null), [g.id]);

  // A play picked outside the window (a row tapped in the list) brings the window to it.
  useEffect(() => {
    if (!zoom || !selected) return;
    const p = g.plays.find((q) => q.id === selected);
    if (!p || inWin(p.gameSec)) return;
    const half = (win.s1 - win.s0) / 2;
    setZoom(clampWin({ s0: p.gameSec - half, s1: p.gameSec + half }, span));
  }, [selected]);

  const d = pts.length && w ? `M${x(0).toFixed(1)},${y(pts[0].wpHome!).toFixed(1)} ` + pts.map((p) => `L${x(p.gameSec).toFixed(1)},${y(p.wpHome!).toFixed(1)}`).join(' ') : '';
  const last = pts[pts.length - 1];
  const quarters = Math.ceil(span / 900);

  // A scrub reads only the plays the window shows, so the pick never lands outside it and moves the window under the
  // finger (the effect above recentres on a pick outside). A finger dragged past the chart's edge holds at the edge.
  const pickAt = (clientX: number, el: Element) => {
    if (!pts.length || !w || !onSelect) return;
    const r = el.getBoundingClientRect();
    const s = Math.min(win.s1, Math.max(win.s0, toSec(clientX - r.left, win, r.width)));
    const shown = pts.filter((p) => inWin(p.gameSec));
    const pool = shown.length ? shown : pts;
    let best = 0;
    for (let i = 1; i < pool.length; i++) if (Math.abs(pool[i].gameSec - s) < Math.abs(pool[best].gameSec - s)) best = i;
    onSelect(pool[best].id);
  };

  // Pointers on the chart: one reads plays (as before), two pinch the window.
  const fingers = useRef(new Map<number, number>());
  const pinch = useRef<{ start: Win; a0: number; b0: number; ids: [number, number] } | null>(null);
  const localX = (ev: PointerEvent) => ev.clientX - (ev.currentTarget as HTMLElement).getBoundingClientRect().left;
  const onDown = (ev: PointerEvent) => {
    fingers.current.set(ev.pointerId, localX(ev));
    try {
      (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    } catch {
      // A pointer the browser already let go of; the chart still reads the moves it gets.
    }
    if (fingers.current.size === 2) {
      const [[ia, a0], [ib, b0]] = [...fingers.current.entries()];
      pinch.current = { start: win, a0, b0, ids: [ia, ib] };
      return;
    }
    if (fingers.current.size === 1) pickAt(ev.clientX, ev.currentTarget as Element);
  };
  const onMove = (ev: PointerEvent) => {
    if (fingers.current.has(ev.pointerId)) fingers.current.set(ev.pointerId, localX(ev));
    const p = pinch.current;
    if (p) {
      const a1 = fingers.current.get(p.ids[0]);
      const b1 = fingers.current.get(p.ids[1]);
      if (a1 != null && b1 != null && w) setZoom(pinchWin(p.start, p.a0, p.b0, a1, b1, w, span));
      return;
    }
    if (ev.buttons) pickAt(ev.clientX, ev.currentTarget as Element);
  };
  const onUp = (ev: PointerEvent) => {
    fingers.current.delete(ev.pointerId);
    // A pinch ends as soon as either of its two fingers lifts, whatever other fingers are down.
    const p = pinch.current;
    if (p && (!fingers.current.has(p.ids[0]) || !fingers.current.has(p.ids[1]))) pinch.current = null;
  };

  // A desktop pinch: a trackpad sends it as a wheel event with ctrl held; ctrl + a mouse wheel does the same. A plain
  // wheel still scrolls the page. Bound by hand because Preact's wheel listener is passive and can't stop the zoom.
  const wheelState = useRef({ win, span, w });
  wheelState.current = { win, span, w };
  const unbindWheel = useRef<(() => void) | null>(null);
  // One stable ref for the chart: it measures the width and binds the wheel, once per element (a new ref function on
  // every render would rebuild the width observer on every scrub move).
  const chartRef = useCallback(
    (el: HTMLDivElement | null) => {
      ref(el);
      unbindWheel.current?.();
      unbindWheel.current = null;
      if (!el) return;
      const onWheel = (e: WheelEvent) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        const s = wheelState.current;
        if (!s.w) return;
        const at = toSec(e.clientX - el.getBoundingClientRect().left, s.win, s.w);
        setZoom(zoomAround(s.win, at, e.deltaY < 0 ? ZOOM_WHEEL_STEP : 1 / ZOOM_WHEEL_STEP, s.span));
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      unbindWheel.current = () => el.removeEventListener('wheel', onWheel);
    },
    [ref],
  );

  // The overview strip: drag the window to move it, drag an edge to resize, press outside to centre it there.
  const brush = useRef<{ mode: BrushMode; start: Win; x0: number } | null>(null);
  const onBrushDown = (ev: PointerEvent) => {
    if (!bw) return;
    const el = ev.currentTarget as HTMLElement;
    const x0 = ev.clientX - el.getBoundingClientRect().left;
    const mode = brushMode(x0, win, bw, span, BRUSH_EDGE_PX);
    brush.current = { mode, start: win, x0 };
    try {
      el.setPointerCapture(ev.pointerId);
    } catch {
      // Not captured: the drag still follows while the pointer stays on the strip.
    }
    if (mode === 'jump') setZoom(brushDrag(win, mode, x0, 0, bw, span));
  };
  const onBrushMove = (ev: PointerEvent) => {
    const b = brush.current;
    if (!b || !bw) return;
    // The button came up somewhere the strip didn't hear (capture refused): the drag is over.
    if (!ev.buttons) {
      brush.current = null;
      return;
    }
    const x1 = ev.clientX - (ev.currentTarget as HTMLElement).getBoundingClientRect().left;
    setZoom(brushDrag(b.start, b.mode, b.x0, x1 - b.x0, bw, span));
  };
  const onBrushUp = () => {
    brush.current = null;
  };
  // The strip from a keyboard: arrows move the window, Home and End take it to the ends of the game.
  const onBrushKey = (e: KeyboardEvent) => {
    const width = win.s1 - win.s0;
    const step = width * BRUSH_KEY_STEP;
    const to = (s0: number) => setZoom(clampWin({ s0, s1: s0 + width }, span));
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') to(win.s0 - step);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') to(win.s0 + step);
    else if (e.key === 'Home') to(0);
    else if (e.key === 'End') to(span - width);
    else return;
    e.preventDefault();
    // The page's own arrow keys step a replay; on the strip they move the window only.
    e.stopPropagation();
  };

  // "50%" sits on its rule where the line is furthest from it, so the two never cross.
  const midLabel = () => {
    const room = (at: number) => Math.min(...pts.filter((p) => Math.abs(x(p.gameSec) - at) < 20).map((p) => Math.abs(y(p.wpHome!) - y(0.5) + 6)), H);
    const [best] = [0.98, 0.8, 0.6, 0.4, 0.2].map((f) => ({ at: f * w, room: room(f * w - 10) })).sort((a, b) => b.room - a.room);
    return { x: best.at, y: y(0.5) - 3, 'text-anchor': 'end' as const };
  };

  const zoomButton = () => {
    if (zoomed) return setZoom(null);
    const sel = selected ? g.plays.find((p) => p.id === selected) : null;
    setZoom(zoomAround(win, sel?.gameSec ?? (win.s0 + win.s1) / 2, ZOOM_BUTTON_FACTOR, span));
  };

  const sel = selected ? g.plays.find((p) => p.id === selected) ?? null : null;
  const selWp = sel?.wpHome ?? null;
  const story = wpStory(g);
  const done = g.state !== 'in';
  // Every score keeps its marker; crowded ones are nudged apart, and the guide line runs from the play's true spot
  // on the chart to its marker. Zoomed, only the window's plays are on the rails, spread over their width.
  const lane = (home: boolean) =>
    w ? railMarks(marks.filter((m) => inWin(m.play.gameSec) && (m.aboutId === g.home.id) === home), (m: Moment) => x(m.play.gameSec), w, LANE_GAP) : [];
  const lanes = { home: lane(true), away: lane(false) };
  const all = [...lanes.home.map((k) => ({ ...k, edge: 0 })), ...lanes.away.map((k) => ({ ...k, edge: H }))];
  const clipId = `wpclip-${g.id}`;
  // The line down to the 50% rule, filled in the colour of whoever it favours.
  const area = d ? `${d} L${x(last.gameSec).toFixed(1)},${y(0.5)} L${x(0).toFixed(1)},${y(0.5)} Z` : '';
  // The overview strip draws the whole game.
  const bx = (s: number) => (s / span) * bw;
  const by = (wp: number) => 2 + (1 - wp) * (BH - 4);
  const bd = pts.length && bw ? `M0,${by(pts[0].wpHome!).toFixed(1)} ` + pts.map((p) => `L${bx(p.gameSec).toFixed(1)},${by(p.wpHome!).toFixed(1)}`).join(' ') : '';

  return (
    <div class={`wpchart-wrap${zoomed ? ' is-zoomed' : ''}`}>
      {/* The picked play, or the game in one line and what a finger can do: always two lines tall, so a pick never moves
          the chart under it. */}
      <div class="wp-top">
        {sel ? (
          <Picked key={sel.id} when={`${periodLabel(sel.period)} ${sel.clock}${selWp != null ? ` · ${favourite(g, selWp)}` : ''}`} text={shortPlay(sel.text)} />
        ) : (
          <div class="wp-readout">
            <b class="wp-story" title={story?.long}>
              {story ? `${story.text}${done ? '' : ' to win'}` : 'Win probability appears after kickoff.'}
            </b>
            {story && <span class="wp-hint">Drag to read any play, pinch to zoom</span>}
          </div>
        )}
        {w > 0 && pts.length > 1 && (
          <button type="button" class="wp-zoom-btn" onClick={zoomButton} title={zoomed ? 'Show the whole game' : 'Zoom in on the picked play'}>
            {zoomed ? 'Full' : 'Zoom'}
          </button>
        )}
      </div>
      {marks.length > 0 && <Rail side="home" g={g} lane={lanes.home} selected={selected} clipIds={clipIds} reactIds={reactIds} onPick={onMarker ?? onSelect} />}
      <div
        class="wpchart"
        ref={chartRef}
        style={{ height: `${H}px` }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        role="img"
        aria-label={zoomed ? `Win probability chart, zoomed to ${clockAt(g, win.s0)} to ${clockAt(g, win.s1)}` : 'Win probability chart'}
      >
        {w > 0 && (
          <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`}>
            <defs>
              <clipPath id={clipId}>
                <rect x={0} y={-8} width={w} height={H + 16} />
              </clipPath>
              <clipPath id={`${clipId}-home`}>
                <rect x={0} y={0} width={w} height={y(0.5)} />
              </clipPath>
              <clipPath id={`${clipId}-away`}>
                <rect x={0} y={y(0.5)} width={w} height={H - y(0.5)} />
              </clipPath>
            </defs>
            <g clip-path={`url(#${clipId})`}>
              {Array.from({ length: quarters }, (_, i) => (
                <rect key={i} class={`wp-q${i % 2 ? ' odd' : ''}`} x={x(i * 900)} y={0} width={Math.max(0, x(Math.min(span, (i + 1) * 900)) - x(i * 900))} height={H} />
              ))}
              {Array.from({ length: quarters }, (_, i) => {
                // The label sits in the middle of the part of its quarter the window shows.
                const a = Math.max(i * 900, win.s0);
                const b = Math.min(span, (i + 1) * 900, win.s1);
                if (b - a < (win.s1 - win.s0) * QUARTER_LABEL_MIN_SHARE) return null;
                return (
                  <text key={`q${i}`} class="wp-qlabel" x={x((a + b) / 2)} y={H - 2} text-anchor="middle">
                    {i < 4 ? `Q${i + 1}` : 'OT'}
                  </text>
                );
              })}
              {area && <path class="wp-area" style={teamVars(g.home)} d={area} clip-path={`url(#${clipId}-home)`} />}
              {area && <path class="wp-area" style={teamVars(g.away)} d={area} clip-path={`url(#${clipId}-away)`} />}
              <line class="wp-mid" x1={0} x2={w} y1={y(0.5)} y2={y(0.5)} />
              {all.map(({ m, px, edge }) => (
                <line key={`g${m.key}`} class={`wp-guide${m.play.id === selected ? ' is-sel' : ''}`} x1={x(m.play.gameSec)} x2={px} y1={y(m.play.wpHome ?? 0.5)} y2={edge} />
              ))}
              {d && <path class="wp-line" d={d} />}
              {all.map(({ m }) =>
                m.play.wpHome != null ? (
                  <circle key={`d${m.key}`} class="wp-dot" style={teamVars(m.aboutId === g.home.id ? g.home : g.away)} cx={x(m.play.gameSec)} cy={y(m.play.wpHome)} r={m.kind === 'swing' ? 2.5 : 3.5} />
                ) : null,
              )}
              {sel && <line class="wp-pick" x1={x(sel.gameSec)} x2={x(sel.gameSec)} y1={0} y2={H} />}
            </g>
            {/* Outside the clip, which would halve it at kickoff and at the final whistle. */}
            {/* A new dot for each new play, so its pulse starts over; a game that isn't on has a still one. */}
            {last && inWin(last.gameSec) && <circle key={last.id} class={`wp-now${g.state === 'in' ? ' is-live' : ''}`} cx={x(last.gameSec)} cy={y(last.wpHome!)} r={4} />}
            <text class="wp-qlabel" {...midLabel()}>
              50%
            </text>
            <text class="wp-label home" x={4} y={14} style={teamVars(g.home)}>
              {g.home.abbr}
            </text>
            <text class="wp-label away" x={4} y={H - 6} style={teamVars(g.away)}>
              {g.away.abbr}
            </text>
          </svg>
        )}
      </div>
      {marks.length > 0 && <Rail side="away" g={g} lane={lanes.away} selected={selected} clipIds={clipIds} reactIds={reactIds} onPick={onMarker ?? onSelect} />}
      {/* The whole game with the chart's window on it: only while there is a window to move. */}
      {zoomed && w > 0 && pts.length > 1 && (
        <div class="wp-zoom">
          <div
            class="wp-brush"
            ref={brushRef}
            style={{ height: `${BH}px` }}
            onPointerDown={onBrushDown}
            onPointerMove={onBrushMove}
            onPointerUp={onBrushUp}
            onPointerCancel={onBrushUp}
            role="slider"
            tabIndex={0}
            aria-label="Zoom window: drag it or an edge; arrow keys move it, Home and End go to the ends"
            aria-valuemin={0}
            aria-valuemax={Math.round(span)}
            aria-valuenow={Math.round(win.s0)}
            aria-valuetext={`${clockAt(g, win.s0)} to ${clockAt(g, win.s1)}`}
            onKeyDown={onBrushKey}
          >
            {bw > 0 && (
              <svg width={bw} height={BH} viewBox={`0 0 ${bw} ${BH}`} aria-hidden="true">
                {Array.from({ length: quarters - 1 }, (_, i) => (
                  <line key={i} class="wp-brush-q" x1={bx((i + 1) * 900)} x2={bx((i + 1) * 900)} y1={0} y2={BH} />
                ))}
                {bd && <path class="wp-brush-line" d={bd} />}
                <rect class="wp-brush-dim" x={0} y={0} width={Math.max(0, bx(win.s0))} height={BH} />
                <rect class="wp-brush-dim" x={bx(win.s1)} y={0} width={Math.max(0, bw - bx(win.s1))} height={BH} />
                <rect class="wp-brush-win" x={bx(win.s0) + 0.75} y={0.75} width={Math.max(2, bx(win.s1) - bx(win.s0) - 1.5)} height={BH - 1.5} />
              </svg>
            )}
          </div>
        </div>
      )}
      {/* No legend: the filter chips under the chart wear the same shapes. */}
    </div>
  );
}

/** The picked play above the chart, two lines of it. When that isn't all of it, a tap opens the rest over the chart, so
 *  the chart never moves. */
function Picked({ when, text }: { when: string; text: string }) {
  const [open, setOpen] = useState(false);
  const [ref, cut] = useCut<HTMLSpanElement>(`${open}${when}${text}`);
  const more = cut || open;
  return (
    <div class={`wp-readout${more ? ' is-cut' : ''}${open ? ' is-open' : ''}`} {...openable(more, open, () => setOpen(!open))}>
      <span class="wp-picked" ref={ref}>
        <b>{when}</b> {text}
      </span>
      {more && <span class={`chev ${open ? 'is-up' : 'is-down'}`} aria-hidden="true" />}
    </div>
  );
}

/** One team's marks along its edge of the chart: a button per play, at the play's time. */
function Rail({
  side,
  g,
  lane,
  selected,
  clipIds,
  reactIds,
  onPick,
}: {
  side: 'home' | 'away';
  g: Game;
  lane: { m: Moment; px: number }[];
  selected: string | null;
  clipIds?: Set<string>;
  reactIds?: Set<string>;
  onPick?: (playId: string | null) => void;
}) {
  const t = side === 'home' ? g.home : g.away;
  return (
    <div class={`wp-rail is-${side}`} role="group" aria-label={`Key plays on ${t.abbr}'s side of the chart`}>
      {lane.map(({ m, px }) => (
        <button
          key={m.key}
          class={`mk mk-${m.kind}${m.play.id === selected ? ' is-sel' : ''}`}
          style={{ left: `${px}px`, ...teamVars(t) }}
          onClick={() => onPick?.(m.play.id === selected ? null : m.play.id)}
          aria-label={`${t.abbr} ${m.label}, ${periodLabel(m.play.period)} ${m.play.clock}${reactIds?.has(m.play.id) ? ', streamer reactions' : ''}`}
          title={`${t.abbr} ${m.label} · ${periodLabel(m.play.period)} ${m.play.clock}`}
        >
          <StoryIcon kind={m.kind} />
          {clipIds?.has(m.play.id) && m.kind !== 'clip' && <span class="mk-film" aria-hidden="true" />}
          {reactIds?.has(m.play.id) && <span class="mk-react" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

/** "Q2 7:30" for a game second, for the zoom window's label. */
function clockAt(g: Game, s: number): string {
  const reg = 4 * 900;
  const mmss = (left: number) => {
    const t = Math.max(0, Math.round(left));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };
  // The end of regulation reads "Q4 0:00", and only a game that went to overtime has OT times.
  if (s > reg && g.period > 4 && g.otLen > 0) {
    const into = s - reg;
    const n = Math.min(Math.floor(into / g.otLen), Math.max(0, g.period - 5));
    return `${periodLabel(5 + n)} ${mmss(g.otLen - (into - n * g.otLen))}`;
  }
  const q = Math.min(3, Math.floor(s / 900));
  return `${periodLabel(q + 1)} ${mmss(900 - (s - q * 900))}`;
}
