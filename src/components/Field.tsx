// The football field, seen from the stands at midfield: away's end zone on the left, home's on the right, as the
// scorebar reads. On the grass: the red zone the offense is driving at, the drive so far, the line of scrimmage (blue)
// and the line to gain (yellow), the last snap's path (a throw flies, a run stays down) and the ball. Every one of them
// is placed by the same projection as the yard lines (../field/view), so the picture is as exact as a flat one.
// It also draws one finished play, from its snap to where it ended: a score just made, a final's play of the game, and a
// story event picked from the list.
// ESPN's yard lines count from the home goal line; here x counts from the away goal line (0) to the home one (100).
import { firstSnap, type Game, type Play, type TeamInfo } from '../espn/model';
import { useWidth } from '../hooks/usePoll';
import { fillClass, teamVars } from '../format';
import { fieldView, flight, paint, paintAlong, patch, run, throwHeight, yardLine, type FieldView } from '../field/view';

export interface Spot {
  offenseId: string;
  ytg: number; // yards to the end zone for the offense
  down: number;
  distance: number;
}

/** Where the offense's yards-to-go put the ball, from the away goal line. */
export function spotX(g: Game, offenseId: string, ytg: number): number {
  return offenseId === g.away.id ? 100 - ytg : ytg;
}

export interface PlayPath {
  from: number;
  to: number;
  how: 'pass' | 'run' | 'kick';
}

/** Everything drawn on the grass, in yards from the away goal line. */
interface Scene {
  off: TeamInfo;
  toRight: boolean; // away attacks the home end zone, on the right
  los: number;
  gain: number | null;
  driveFrom: number | null;
  path: PlayPath | null;
  ball: number;
  hot: boolean; // the ball is in the red zone
}

const clamp = (x: number) => Math.max(0, Math.min(100, x));
const TENS = [10, 20, 30, 40, 50, 60, 70, 80, 90];
const FIVES = [5, 15, 25, 35, 45, 55, 65, 75, 85, 95];
/** Across the field: where the ball and the drive are drawn, the near and far painted numbers, the two rows of hashes,
 *  and the goalposts' two uprights (set wider than real, so they read as goalposts). */
const MIDDLE = 0.5;
const LANE = [0.41, 0.59] as const;
const NEAR_NUMBERS = 0.13;
const FAR_NUMBERS = 0.87;
const HASHES = [0.44, 0.56];
const POSTS = [0.4, 0.6] as const;

/** `spot`: the ball now. `play`: a finished play to draw instead; `withDrive`: over the drive it ended. */
export function Field({ g, spot, note, play, withDrive }: { g: Game; spot: Spot | null; note?: string; play?: Play; withDrive?: boolean }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const scene = play ? playScene(g, play, withDrive) : spot ? liveScene(g, spot) : null;
  const label = play && scene ? playWords(g, scene) : spot && scene ? `${scene.off.abbr} ball, ${spotWords(g, scene.los)}` : note ?? 'Field';
  return (
    <div class="field" ref={ref} role="img" aria-label={label}>
      {w > 0 && <Picture f={fieldView(w)} g={g} s={scene} note={note} />}
    </div>
  );
}

/** The field now: the ball, the lines, the drive and the last snap. */
function liveScene(g: Game, spot: Spot): Scene {
  const off = spot.offenseId === g.home.id ? g.home : g.away;
  const los = clamp(spotX(g, spot.offenseId, spot.ytg));
  const goalToGo = spot.distance >= spot.ytg;
  const drive = g.drives.find((d) => d.isLive && d.teamId === spot.offenseId) ?? null;
  // The drive starts at its first snap: ESPN reports a new drive's start as the goal line until that snap is in.
  const first = drive ? firstSnap(drive) : null;
  return {
    off,
    toRight: off === g.away,
    los,
    gain: spot.down > 0 && !goalToGo ? clamp(spotX(g, spot.offenseId, spot.ytg - spot.distance)) : null,
    driveFrom: drive ? clamp(first ? spotX(g, first.offenseId, first.ytg) : los) : null,
    path: drive ? lastSnap(drive.plays, g, los) : null,
    ball: los,
    hot: spot.ytg <= 20,
  };
}

/** Whether the field can draw a finished play: a run, a completion or a good field goal, from its snap to where it
 *  ended. A turnover or a return changes direction partway, and ESPN gives no spot for that. */
export function drawable(p: Play): boolean {
  if (p.noPlay || p.turnover) return false;
  return p.kind === 'fg' ? p.scoring : (p.kind === 'pass' || p.kind === 'rush') && p.down > 0 && Math.abs(p.yards) >= 1;
}

/** How the ball moved: a sack or a scramble stays on the ground, though ESPN files both under passes. */
export const howMoved = (p: Play): PlayPath['how'] => (p.kind === 'fg' ? 'kick' : p.kind === 'pass' && !/sacked|scrambles/i.test(p.text) ? 'pass' : 'run');

function playScene(g: Game, p: Play, withDrive = false): Scene {
  const off = p.offenseId === g.home.id ? g.home : g.away;
  const dir = off === g.away ? 1 : -1;
  const los = clamp(spotX(g, p.offenseId, p.ytg));
  const goal = off === g.away ? 100 : 0;
  // A touchdown ends in the end zone, and a field goal at the posts on its back line.
  const to = p.kind === 'fg' ? goal + dir * 10 : p.offPts >= 6 ? goal + dir * 5 : clamp(los + dir * p.yards);
  const how = howMoved(p);
  const drive = withDrive ? g.drives.find((d) => d.teamId === p.offenseId && d.plays.some((q) => q.id === p.id)) : null;
  const first = drive ? firstSnap(drive) : null;
  // A kick leaves the ground about seven yards behind the snap.
  return {
    off,
    toRight: dir > 0,
    los,
    gain: how !== 'kick' && p.distance < p.ytg ? clamp(los + dir * p.distance) : null,
    driveFrom: first ? clamp(spotX(g, first.offenseId, first.ytg)) : null,
    path: { from: how === 'kick' ? los - dir * 7 : los, to, how },
    ball: to,
    hot: false,
  };
}

function Picture({ f, g, s, note }: { f: FieldView; g: Game; s: Scene | null; note?: string }) {
  const id = `fld-${g.id}`;
  const red = s ? { from: s.toRight ? 80 : 0, hot: s.hot } : null;
  return (
    <svg width={f.w} height={f.h} viewBox={`0 0 ${f.w} ${f.h}`}>
      <Defs id={id} f={f} />
      <Ground f={f} g={g} id={id} red={red} ball={s?.ball ?? null} />
      <path class="fld-hash" d={HASHES.map((v) => Array.from({ length: 99 }, (_, i) => yardLine(f, i + 1, v - 0.014, v + 0.014)).join('')).join('')} />
      {s?.driveFrom != null && Math.abs(s.los - s.driveFrom) >= 1 && <DriveLane f={f} t={s.off} from={s.driveFrom} to={s.los} arrowsTo={s.path?.from ?? s.los} />}
      {s?.gain != null && <OverLine f={f} x={s.gain} kind="gain" />}
      {s && <OverLine f={f} x={s.los} kind="los" />}
      <Numbers f={f} red={red?.hot ? red.from : null} />
      <Goalposts f={f} x={-10} />
      <Goalposts f={f} x={110} />
      {s?.path && <Path f={f} p={s.path} />}
      {s && <Ball f={f} x={s.ball} z={s.path?.how === 'kick' ? KICK_END : 0} id={id} />}
      {s && <OffenseTag f={f} x={s.los} t={s.off} toRight={s.toRight} />}
      {!s && note && (
        <text class="fld-note" transform={paint(f, 50, MIDDLE)} y={8} text-anchor="middle">
          {note}
        </text>
      )}
    </svg>
  );
}

function Defs({ id, f }: { id: string; f: FieldView }) {
  return (
    <defs>
      {/* The floodlights (or the sun): brightest past midfield, falling off to the corners and the near sideline. */}
      <radialGradient id={`${id}-light`} gradientUnits="userSpaceOnUse" cx={f.w / 2} cy={f.far + 8} r={f.w * 0.56} gradientTransform={`translate(0 ${f.far * 0.35}) scale(1 .72)`}>
        <stop offset="0" class="fld-lit" />
        <stop offset="1" class="fld-unlit" />
      </radialGradient>
      <linearGradient id={`${id}-near`} x1="0" y1="0" x2="0" y2="1">
        <stop offset=".5" stop-opacity="0" />
        <stop offset="1" class="fld-dusk" />
      </linearGradient>
      <radialGradient id={`${id}-ball`} cx=".42" cy=".22" r=".85">
        <stop offset="0" stop-color="#d99a5b" />
        <stop offset=".55" stop-color="#9c5a2a" />
        <stop offset="1" stop-color="#5a2f13" />
      </radialGradient>
    </defs>
  );
}

/** The grass, both end zones, the painted lines and the light on it all. `red`: the last 20 yards the offense is
 *  driving at, edged in red down both sidelines; once the ball is in it, the grass there turns red too. `ball`: where the
 *  ball lies, so an end zone's name can part round it. */
function Ground({ f, g, id, red, ball }: { f: FieldView; g: Game; id: string; red: { from: number; hot: boolean } | null; ball: number | null }) {
  const [lx, ly] = f.pt(-11, 0);
  const [rx] = f.pt(111, 0);
  // Mown in five-yard bands, counted from the away goal line.
  const bands = (from: number, to: number, odd: boolean) => {
    const out: string[] = [];
    for (let x = from + (odd ? 5 : 0); x < to; x += 10) out.push(patch(f, x, x + 5));
    return out.join('');
  };
  return (
    <>
      <ellipse class="fld-cast" cx={f.w / 2} cy={ly + 5} rx={f.w * 0.49} ry={6} />
      <path class="fld-edge" d={`M${lx},${ly}H${rx}l-1.5,5H${lx + 1.5}Z`} />
      <path class="fld-apron" d={patch(f, -11, 111, -0.025, 1.025)} />
      <path class="fld-stripe" d={bands(0, 100, false)} />
      <path class="fld-stripe odd" d={bands(0, 100, true)} />
      {red?.hot && (
        <g class="fld-redzone">
          <path class="fld-stripe" d={bands(red.from, red.from + 20, false)} />
          <path class="fld-stripe odd" d={bands(red.from, red.from + 20, true)} />
        </g>
      )}
      <EndZone f={f} t={g.away} side="away" />
      <EndZone f={f} t={g.home} side="home" />
      <path d={patch(f, -10, 110)} fill={`url(#${id}-light)`} />
      <path d={patch(f, 0, 100)} fill={`url(#${id}-near)`} />
      <EndZoneWord f={f} t={g.away} side="away" ball={ball != null && ball < 0} />
      <EndZoneWord f={f} t={g.home} side="home" ball={ball != null && ball > 100} />
      <path class="fld-yd" d={FIVES.map((x) => yardLine(f, x)).join('')} />
      <path class="fld-yd ten" d={TENS.map((x) => yardLine(f, x)).join('')} />
      <path class="fld-bounds" d={patch(f, -10, 110)} />
      {red && <path class="fld-redline" d={run(f, red.from, red.from + 20, 0) + run(f, red.from, red.from + 20, 1)} />}
      <path class="fld-goal" d={yardLine(f, 0) + yardLine(f, 100)} />
    </>
  );
}

const endZoneAt = (side: 'home' | 'away') => (side === 'away' ? -10 : 100);

function EndZone({ f, t, side }: { f: FieldView; t: TeamInfo; side: 'home' | 'away' }) {
  return <path class={`fld-ez${fillClass(t)}`} style={teamVars(t)} d={patch(f, endZoneAt(side), endZoneAt(side) + 10)} />;
}

/** The room a ball lying in the end zone takes out of the name painted there, px. */
const BALL_GAP = 22;

/** The team's name painted in its end zone, over the light so it stays bright. It fills the zone's length without
 *  running past it: a long name is set smaller. With the `ball` lying in the zone, the name parts in the middle, so the
 *  ball never sits on a letter. */
function EndZoneWord({ f, t, side, ball }: { f: FieldView; t: TeamInfo; side: 'home' | 'away'; ball: boolean }) {
  const word = t.short.toUpperCase();
  const length = (f.near - f.far) * 0.84;
  const half = Math.ceil(word.length / 2);
  const size = Math.min(18, ball ? (length - BALL_GAP) / 2 / (half * 0.6) : length / (word.length * 0.6));
  const parts = ball ? ([[word.slice(0, half), -BALL_GAP / 2, 'end'], [word.slice(half), BALL_GAP / 2, 'start']] as const) : ([[word, 0, 'middle']] as const);
  return (
    <g class={`fld-ezword${fillClass(t)}`} style={teamVars(t)} transform={paintAlong(f, endZoneAt(side) + 5, side === 'away')} font-size={size.toFixed(1)}>
      {parts.map(([text, x, anchor]) => (
        <text key={anchor} x={x} text-anchor={anchor} dominant-baseline="central">
          {text}
        </text>
      ))}
    </g>
  );
}

/** On an end line: a stem, a crossbar and two uprights, standing up off the grass. */
function Goalposts({ f, x }: { f: FieldView; x: number }) {
  const p = (v: number, z: number) => f.pt(x, v, z).map((n) => n.toFixed(1)).join(',');
  return <path class="fld-posts" d={`M${p(MIDDLE, 0)}L${p(MIDDLE, 3.4)}M${p(POSTS[0], 13)}L${p(POSTS[0], 3.4)}L${p(POSTS[1], 3.4)}L${p(POSTS[1], 13)}`} />;
}

/** The drive so far: a lane in the offense's colour from its first snap to the ball, with arrows the way it's going, up
 *  to where the last snap's own path takes over. */
function DriveLane({ f, t, from, to, arrowsTo }: { f: FieldView; t: TeamInfo; from: number; to: number; arrowsTo: number }) {
  const dir = to > from ? 1 : -1;
  const arrows: string[] = [];
  // Clear of the start and of what is at the other end.
  for (let d = 4; d < dir * (arrowsTo - from) - (arrowsTo === to ? 4.5 : 1.5); d += 5.5) {
    const x = from + dir * d;
    const p = [f.pt(x - dir * 0.9, 0.455), f.pt(x + dir * 0.9, MIDDLE), f.pt(x - dir * 0.9, 0.545)];
    arrows.push(`M${p.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join('L')}`);
  }
  return (
    <g class={`fld-team${fillClass(t)}`} style={teamVars(t)}>
      <path class="fld-drive" d={patch(f, from, to, LANE[0], LANE[1])} />
      <path class="fld-arrows" d={arrows.join('')} />
      <path class="fld-start" d={yardLine(f, from, LANE[0] - 0.05, LANE[1] + 0.05)} />
    </g>
  );
}

/** A broadcast line drawn over the grass, with a darker (or, by day, lighter) edge so it holds on any green. */
function OverLine({ f, x, kind }: { f: FieldView; x: number; kind: 'los' | 'gain' }) {
  const d = yardLine(f, x);
  return (
    <>
      <path class={`fld-under is-${kind}`} d={d} />
      <path class={`fld-${kind}`} d={d} />
    </>
  );
}

// Painted either side of their yard line, as on a real field, so the line never strikes a number; over the scrimmage
// and gain lines, with a rim of grass, so those never do either. `red`: where red grass starts, for the rim's colour.
function Numbers({ f, red }: { f: FieldView; red: number | null }) {
  return (
    <>
      {TENS.map((x) => {
        const tens = String((x <= 50 ? x : 100 - x) / 10);
        const onRed = red != null && x >= red && x <= red + 20;
        return [NEAR_NUMBERS, FAR_NUMBERS].map((v) => (
          <g key={`${x}-${v}`} class={`fld-num${v === FAR_NUMBERS ? ' is-far' : ''}${onRed ? ' fld-redzone' : ''}`} transform={paint(f, x, v, v === FAR_NUMBERS)}>
            <text x={-1.6} y={5} text-anchor="end">
              {tens}
            </text>
            <text x={1.6} y={5}>
              0
            </text>
          </g>
        ));
      })}
    </>
  );
}

/** How high a field goal is at its top and as it goes through the posts, yards. */
const KICK_TOP = 15;
const KICK_END = 8;

/** One play's path: a throw or a kick flies over its own shadow, a run stays on the grass. */
function Path({ f, p }: { f: FieldView; p: PlayPath }) {
  if (p.how === 'run') return <path class="fld-path" d={run(f, p.from, p.to, MIDDLE)} />;
  const top = p.how === 'kick' ? KICK_TOP : throwHeight(p.to - p.from);
  return (
    <>
      <path class="fld-shade" d={run(f, p.from, p.to, MIDDLE)} />
      <path class="fld-path is-pass" d={flight(f, p.from, p.to, MIDDLE, top, p.how === 'kick' ? KICK_END : 0)} />
    </>
  );
}

/** `z`: yards off the ground (a kick between the posts); its shadow stays on the grass. */
function Ball({ f, x, z, id }: { f: FieldView; x: number; z: number; id: string }) {
  const [gx, gy] = f.pt(x, MIDDLE);
  const [bx, by] = f.pt(x, MIDDLE, z);
  return (
    <>
      <ellipse class="fld-ballshade" cx={gx + 1.5} cy={gy + 3.6} rx={9.5} ry={3.4} />
      <g transform={`translate(${bx.toFixed(1)} ${(by - 3).toFixed(1)}) rotate(-20)`}>
        <path class="fld-ball" d="M-10 0C-7.3-5-3.3-6.3 0-6.3S7.3-5 10 0C7.3 5 3.3 6.3 0 6.3S-7.3 5-10 0Z" fill={`url(#${id}-ball)`} />
        <path class="fld-lace" d="M-6.6-3.7q1 3.7 0 7.4M6.6-3.7q-1 3.7 0 7.4M-3.2-1.4h6.4M-2.1-3v3.2M0-3.2v3.4M2.1-3v3.2" />
      </g>
    </>
  );
}

// "NYG ›" on a pin above the far end of the line of scrimmage: who has it and which way they're going, clear of the
// grass. Kept inside the picture near the end zones.
function OffenseTag({ f, x, t, toRight }: { f: FieldView; x: number; t: TeamInfo; toRight: boolean }) {
  const [px, py] = f.pt(x, 1);
  const w = 16 + t.abbr.length * 8.5;
  const left = Math.max(3, Math.min(f.w - w - 3, px - w / 2));
  return (
    <g class={`fld-team${fillClass(t)}`} style={teamVars(t)}>
      <path class="fld-pin" d={`M${px.toFixed(1)},${(py + 1).toFixed(1)}V17`} />
      <g transform={`translate(${left.toFixed(1)} 1)`}>
        <rect class="fld-tag" width={w} height={17} rx={2} />
        <text class="fld-tag-text" x={w / 2} y={12.8} text-anchor="middle">
          {toRight ? `${t.abbr} ›` : `‹ ${t.abbr}`}
        </text>
      </g>
    </g>
  );
}

// The drive's last real snap, drawn only when it ends where the ball is now (otherwise the feed has moved on past it).
function lastSnap(plays: Play[], g: Game, los: number): PlayPath | null {
  const p = [...plays].reverse().find((x) => (x.kind === 'pass' || x.kind === 'rush') && !x.noPlay && x.down > 0);
  if (!p) return null;
  const from = spotX(g, p.offenseId, p.ytg);
  const to = spotX(g, p.endTeamId, p.endYtg);
  if (Math.abs(to - los) > 1.5 || Math.abs(to - from) < 1) return null;
  return { from, to, how: howMoved(p) };
}

function spotWords(g: Game, x: number): string {
  const side = x < 50 ? g.away.abbr : g.home.abbr;
  const yl = Math.round(x < 50 ? x : 100 - x);
  return yl === 50 ? 'at midfield' : `at the ${side} ${yl}`;
}

function playWords(g: Game, s: Scene): string {
  const end = s.path?.how === 'kick' ? 'through the goalposts' : s.ball < 0 || s.ball > 100 ? 'to the end zone' : `to a spot ${spotWords(g, s.ball)}`;
  return `${s.off.abbr}, snapped ${spotWords(g, s.los)}, ${end}`;
}
