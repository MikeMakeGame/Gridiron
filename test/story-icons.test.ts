// The story's marks (components/StoryIcons): one drawn for every kind of event, no two kinds sharing an outline unless
// they are the same thing happening, and nothing on a team's rail overlapping its neighbour.
import { describe, expect, it } from 'vitest';
import { StoryIcon } from '../src/components/StoryIcons';
import { GROUP_SHAPE, GROUPS, MOMENT_LABEL, railMarks, type Moment, type MomentKind } from '../src/stats/moments';
import { LANE_GAP } from '../src/tuning';

const KINDS = Object.keys(MOMENT_LABEL) as MomentKind[];

/** A mark's markup as text, enough to tell two marks apart: each element's name and attributes, in order. */
const text = (n: unknown): string => {
  if (Array.isArray(n)) return n.map(text).join('');
  const v = n as { type?: string | { name: string }; props?: Record<string, unknown> } | null;
  if (!v?.props) return '';
  const { children, ...attrs } = v.props;
  return `<${typeof v.type === 'string' ? v.type : v.type?.name ?? ''} ${JSON.stringify(attrs)}>${text(children)}`;
};
const drawn = (kind: MomentKind) => text(StoryIcon({ kind }).props.children);

describe('the marks', () => {
  it('draws one for every kind of event and every chip', () => {
    for (const k of KINDS) expect(drawn(k)?.length ?? 0, k).toBeGreaterThan(40);
    for (const g of GROUPS) expect(KINDS).toContain(GROUP_SHAPE[g]);
  });

  it('gives every kind its own, except a muffed punt, which is a fumble', () => {
    const seen = new Map<string, MomentKind>();
    for (const k of KINDS) {
      const d = drawn(k);
      if (seen.has(d)) expect([seen.get(d), k].sort()).toEqual(['fumble', 'muff']);
      else seen.set(d, k);
    }
  });
});

describe("a team's rail", () => {
  const mark = (kind: MomentKind, idx: number, at: number) => ({ key: `${idx}`, kind, play: { id: `p${idx}`, idx, wpDelta: 0.01, gameSec: at } }) as Moment;
  const at = (m: Moment) => m.play.gameSec;

  it('keeps neighbours a mark apart, in game order, inside the chart', () => {
    const rail = railMarks([mark('td', 0, 300), mark('fg', 1, 304), mark('int', 2, 306), mark('td', 3, 355)], at, 358, LANE_GAP);
    expect(rail).toHaveLength(4);
    for (let i = 1; i < rail.length; i++) expect(rail[i].px - rail[i - 1].px).toBeGreaterThanOrEqual(LANE_GAP);
    expect(rail[3].px).toBeLessThanOrEqual(358);
  });

  it('drops a lesser event only when it would sit on another, and never a score', () => {
    const rail = railMarks([mark('td', 0, 100), mark('sack', 1, 105), mark('sack', 2, 160)], at, 358, LANE_GAP);
    expect(rail.map((k) => k.m.play.id)).toEqual(['p0', 'p2']);
  });
});
