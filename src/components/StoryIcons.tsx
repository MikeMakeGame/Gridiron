// The story's marks: each kind of event drawn as what happened, one set for the chart's rail, the list, the filter
// chips and the drives. The outline alone tells them apart (nothing rests on colour):
//   a disc is points ("TD" for a touchdown, goalposts for a field goal, a "2" for a safety or a two-point try),
//   a rounded square is a lost ball, a stop sign is a stop on 4th down, a tag pointing on is a 4th down converted,
//   and the rest are bare: bare goalposts with an X, a player going down, a punted ball, a flag, a cross, a bolt.
// Drawn on a 24 x 24 grid in currentColor; `--mk-cut` is the colour that shows through a solid shape (styles.css sets
// both, per kind and per look).
import type { JSX } from 'preact';
import type { MomentKind } from '../stats/moments';

const CUT = 'var(--mk-cut)';
const line = { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

/** A football lying along x, centred on 0,0 and 2 x 10 long; `laces` in the colour behind it. */
const Ball = ({ at, fill = 'currentColor', laces }: { at: string; fill?: string; laces?: string }) => (
  <g transform={at}>
    <path d="M-10 0C-7.3-5.4-3.3-7 0-7S7.3-5.4 10 0C7.3 5.4 3.3 7 0 7S-7.3 5.4-10 0Z" fill={fill} />
    {laces && <path d="M-4 0h8M-2.7-2.1v4.2M0-2.1v4.2M2.7-2.1v4.2" stroke={laces} stroke-width="1.6" {...line} />}
  </g>
);

const Disc = () => <circle class="mk-plate" cx="12" cy="12" r="11.4" fill="currentColor" />;
const Plate = () => <rect class="mk-plate" x="1.2" y="1.2" width="21.6" height="21.6" rx="4.6" fill="currentColor" />;

/** Goalposts, `s` the stroke; what is between them says good or not. */
const Posts = ({ stroke, s, children }: { stroke: string; s: number; children: JSX.Element }) => (
  <>
    <path d="M5 3.2v9.4h14V3.2M12 12.6v8.6M8.8 21.2h6.4" stroke={stroke} stroke-width={s} {...line} />
    {children}
  </>
);

const NoGood = (
  <Posts stroke="currentColor" s={2.7}>
    <path d="m9.3 3.4 5.4 5.4M14.7 3.4 9.3 8.8" stroke="currentColor" stroke-width="2.5" {...line} />
  </Posts>
);

const Two = <path d="M8.5 9.2C8.5 5.4 15.5 5.4 15.5 9.2 15.5 12 9 13.6 8.6 17.2h7.2" stroke={CUT} stroke-width="2.7" {...line} />;

// The ball is loose on the ground.
const Loose = (
  <>
    <Plate />
    <Ball at="translate(13 10) rotate(26) scale(.72)" fill={CUT} laces="currentColor" />
    <path d="M5 19h14M5.2 14.6l2-1M4.8 10.4l1.8-.2" stroke={CUT} stroke-width="1.9" {...line} />
  </>
);

const MARKS: Record<MomentKind, JSX.Element> = {
  td: (
    <>
      <Disc />
      <path d="M4.5 7.8h6.4M7.7 7.8v8.6M13.5 7.8v8.6h1.1c5.8 0 5.8-8.6 0-8.6Z" stroke={CUT} stroke-width="2.5" {...line} />
    </>
  ),
  fg: (
    <>
      <Disc />
      <g transform="translate(12 12.4) scale(.68) translate(-12 -12)">
        <Posts stroke={CUT} s={3.1}>
          <Ball at="translate(12 4) rotate(-32) scale(.3 .38)" fill={CUT} />
        </Posts>
      </g>
    </>
  ),
  safety: (
    <>
      <path class="mk-plate" d="M12 .9 21.4 4v7.4C21.4 17.4 17.6 21.2 12 23.2 6.4 21.2 2.6 17.4 2.6 11.4V4Z" fill="currentColor" />
      {Two}
    </>
  ),
  'two-pt': (
    <>
      <Disc />
      {Two}
    </>
  ),
  // Thrown one way, carried back the other: the arrows the score bar counts turnovers with.
  int: (
    <>
      <Plate />
      <path d="M5 8.6h12.2M13.6 4.8l3.8 3.8-3.8 3.8M19 15.6H6.8M10.4 11.8l-3.8 3.8 3.8 3.8" stroke={CUT} stroke-width="2.5" {...line} />
    </>
  ),
  fumble: Loose,
  muff: Loose,
  downs: (
    <>
      <path class="mk-plate" d="M7.4 1.2h9.2l6.2 6.2v9.2l-6.2 6.2H7.4l-6.2-6.2V7.4Z" fill="currentColor" />
      <path d="M13.8 18V6.2L7.2 14.2h9.8" stroke={CUT} stroke-width="2.7" {...line} />
    </>
  ),
  'fourth-go': (
    <>
      <path d="M3.4 3h10.9a2 2 0 0 1 1.5.7l6.6 7a2 2 0 0 1 0 2.6l-6.6 7a2 2 0 0 1-1.5.7H3.4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill="currentColor" />
      <path d="M12 17.8V6.2L5.6 14.1h9.2" stroke={CUT} stroke-width="2.6" {...line} />
    </>
  ),
  miss: NoGood,
  'xp-miss': <g transform="translate(12 13) scale(.8) translate(-12 -12)">{NoGood}</g>,
  // The ball meets a wall.
  'punt-block': (
    <>
      <path d="M19.4 3v18" stroke="currentColor" stroke-width="4.2" {...line} />
      <Ball at="translate(7.6 13) rotate(-24) scale(.68)" laces={CUT} />
      <path d="m13.4 6.8 1.7-2M13.6 18.8l1.7 2" stroke="currentColor" stroke-width="2.1" {...line} />
    </>
  ),
  // High and long, its path behind it.
  punt: (
    <>
      <Ball at="translate(16 7.8) rotate(-38) scale(.8)" laces={CUT} />
      <circle cx="2.7" cy="21.2" r="1.4" fill="currentColor" />
      <circle cx="4.4" cy="17" r="1.7" fill="currentColor" />
      <circle cx="7.4" cy="13.8" r="1.9" fill="currentColor" />
    </>
  ),
  // The quarterback, knocked back off his feet.
  sack: (
    <>
      <circle cx="4.7" cy="8.4" r="2.9" fill="currentColor" />
      <path d="m8.4 11.4 5.4 3.3" stroke="currentColor" stroke-width="4.6" {...line} />
      <path d="m13.8 14.6 4.4-4.4 3.2 2.4M13.8 14.8l5.8 1.9M9.4 10.8l3.4-5" stroke="currentColor" stroke-width="2.6" {...line} />
      <path d="M2.6 21.6h18.8" stroke="currentColor" stroke-width="2.3" {...line} />
    </>
  ),
  penalty: (
    <>
      <path d="M4.8 2.6v18.8" stroke="currentColor" stroke-width="2.7" {...line} />
      <path d="M6.6 3.6C10.6 1.4 14 6.4 21.2 3.8L19 9l2.2 5C14 16.6 10.6 11.6 6.6 13.8Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round" />
    </>
  ),
  injury: (
    <>
      <rect x="1.8" y="1.8" width="20.4" height="20.4" rx="5" fill="currentColor" />
      <path d="M12 6v12M6 12h12" stroke={CUT} stroke-width="4.4" fill="none" />
    </>
  ),
  swing: <path d="M14.6 1.2 4 13.4h6.4L8.4 22.8 20 9.8h-6.8Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round" />,
  clip: (
    <>
      <circle cx="12" cy="12" r="9.7" stroke="currentColor" stroke-width="2.4" fill="none" />
      <path d="M9.4 7.1v9.8L17.2 12Z" fill="currentColor" />
    </>
  ),
};

/** One event's mark. It fills its box; whoever places it names the event in words. */
export function StoryIcon({ kind }: { kind: MomentKind }) {
  return (
    <svg class="mk-shape" viewBox="0 0 24 24" aria-hidden="true">
      {MARKS[kind]}
    </svg>
  );
}
