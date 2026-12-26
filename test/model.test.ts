// buildGame on hand-made plays shaped like ESPN's (names invented): the plays that are easy to count wrong.
import { describe, expect, it, vi } from 'vitest';
import { buildGame, ruledText } from '../src/espn/model';
import { teamNumbers } from '../src/stats/live';
import { moments } from '../src/stats/moments';
import { playerLines } from '../src/stats/players';
import { epOf, type EpTable } from '../src/stats/ep';
import type { EspnPlay, EspnSummary } from '../src/espn/types';

const HOME = '1';
const AWAY = '2';

// A simple, monotone EP table: closer to the goal and earlier downs are worth more.
const BUCKETS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 21];
const EP: EpTable = {
  version: 1,
  built: 'test',
  seasons: [],
  distBuckets: BUCKETS,
  ep: [0, 1, 2, 3].map((d) => BUCKETS.map(() => Array.from({ length: 99 }, (_, y) => (100 - (y + 1)) / 20 - d * 0.5))),
};

let seq = 0;
function play(p: {
  type: string;
  text: string;
  off: string;
  down: number;
  dist: number;
  ytg: number;
  endOff?: string;
  endDown?: number;
  endDist?: number;
  endYtg?: number;
  yards?: number;
  home?: number;
  away?: number;
  scoring?: boolean;
  turnover?: boolean;
}): EspnPlay {
  seq++;
  return {
    id: `p${seq}`,
    type: { id: '0', text: p.type },
    text: p.text,
    homeScore: p.home ?? 0,
    awayScore: p.away ?? 0,
    period: { number: 2 },
    clock: { displayValue: `${10 - (seq % 10)}:00` },
    scoringPlay: p.scoring ?? false,
    isTurnover: p.turnover ?? false,
    statYardage: p.yards ?? 0,
    start: { down: p.down, distance: p.dist, yardsToEndzone: p.ytg, team: { id: p.off } },
    end: {
      down: p.endDown ?? p.down,
      distance: p.endDist ?? p.dist,
      yardsToEndzone: p.endYtg ?? p.ytg,
      team: { id: p.endOff ?? p.off },
    },
  };
}

function summary(plays: EspnPlay[], offense = HOME): EspnSummary {
  return {
    header: {
      id: 'g',
      season: { year: 2026, type: 2 },
      competitions: [
        {
          id: 'g',
          date: '2026-10-20T00:15Z',
          status: { period: 4, type: { name: 'STATUS_FINAL', state: 'post', completed: true } },
          competitors: [
            { id: HOME, homeAway: 'home', score: '0', team: { id: HOME, abbreviation: 'HOM', displayName: 'Home' } },
            { id: AWAY, homeAway: 'away', score: '0', team: { id: AWAY, abbreviation: 'AWY', displayName: 'Away' } },
          ],
        },
      ],
    },
    drives: {
      previous: [{ id: 'd1', team: { id: offense, abbreviation: offense === HOME ? 'HOM' : 'AWY' }, start: { period: { number: 2 }, yardLine: 25 }, plays }],
    },
    winprobability: [],
  };
}

describe('buildGame play classification', () => {
  it("gives a flagged scoring play only its own score change, not points an unflagged row before it held back", () => {
    // An unflagged row moves HOM to 3; the next row (a flagged touchdown) reads 10, so the 3 is never confirmed on
    // its own row. The touchdown is still worth 7 to the play, and the score still ends 10.
    const g = buildGame(
      summary([
        play({ type: 'Rush', text: 'R.Back up the middle to AWY 20 for 5 yards (L.Backer).', off: HOME, down: 1, dist: 10, ytg: 25, endDown: 2, endDist: 5, endYtg: 20, yards: 5, home: 3 }),
        play({ type: 'Passing Touchdown', text: 'Q.Back pass short left to W.Out for 20 yards, TOUCHDOWN.', off: HOME, down: 2, dist: 5, ytg: 20, yards: 20, home: 10, scoring: true }),
      ]),
      { ep: EP },
    );
    expect(g.plays[1].offPts).toBe(7);
    expect(g.plays[1].defPts).toBe(0);
    expect(g.plays[1].homeScore).toBe(10);
  });

  it('falls back to the scores held so far when the row before read higher (a one-row glitch)', () => {
    const g = buildGame(
      summary([
        play({ type: 'Rush', text: 'R.Back up the middle to AWY 20 for 5 yards (L.Backer).', off: HOME, down: 1, dist: 10, ytg: 25, yards: 5 }),
        play({ type: 'Rush', text: 'R.Back up the middle to AWY 15 for 5 yards (L.Backer).', off: HOME, down: 2, dist: 5, ytg: 20, yards: 5, away: 20 }),
        play({ type: 'Rushing Touchdown', text: 'R.Back left end for 15 yards, TOUCHDOWN.', off: HOME, down: 1, dist: 10, ytg: 15, yards: 15, home: 7, scoring: true }),
      ]),
      { ep: EP },
    );
    expect(g.plays[2].offPts).toBe(7);
  });

  it('leaves kneel-downs out of EPA and success, as nflverse does', () => {
    const g = buildGame(
      summary([play({ type: 'Rush', text: 'Q.Back kneels to HOM 40 for -1 yards.', off: HOME, down: 1, dist: 10, ytg: 60, endDown: 2, endDist: 11, endYtg: 61, yards: -1 })]),
      { ep: EP },
    );
    const p = g.plays[0];
    expect(p.epa).toBeNull();
    expect(p.success).toBeNull();
    expect(teamNumbers(g, g.home).epaPlays).toBe(0);
  });

  it('leaves spikes out of EPA and success', () => {
    const g = buildGame(
      summary([play({ type: 'Pass Incompletion', text: 'Q.Back spiked the ball to stop the clock.', off: HOME, down: 1, dist: 10, ytg: 40, endDown: 2 })]),
      { ep: EP },
    );
    expect(g.plays[0].epa).toBeNull();
    expect(g.plays[0].success).toBeNull();
  });

  it('counts a pass wiped out by defensive pass interference for EPA, but not for success', () => {
    const g = buildGame(
      summary([
        play({
          type: 'Penalty',
          text: '(Shotgun) Q.Back pass deep left intended for W.Out. PENALTY on AWY-C.Back, Defensive Pass Interference, 25 yards, enforced at HOM 45 - No Play.',
          off: HOME,
          down: 2,
          dist: 8,
          ytg: 55,
          endDown: 1,
          endDist: 10,
          endYtg: 30,
        }),
      ]),
      { ep: EP },
    );
    const p = g.plays[0];
    expect(p.kind).toBe('pass');
    expect(p.noPlay).toBe(true);
    expect(p.success).toBeNull();
    expect(p.epa).toBeCloseTo(epOf(EP, 1, 10, 30) - epOf(EP, 2, 8, 55), 6);
    expect(teamNumbers(g, g.home).epaPlays).toBe(1);
    expect(teamNumbers(g, g.home).plays).toBe(0); // not a snap that stood
  });

  it('counts a fumble lost on a punt return, which ESPN does not flag, against the returner', () => {
    const g = buildGame(
      summary([
        play({
          type: 'Fumble Recovery (Opponent)',
          text: 'P.Unter punts 45 yards to AWY 16, Center-L.Snap. R.Eturner to AWY 33 for 17 yards (G.Unner). FUMBLES (G.Unner), RECOVERED by HOM-L.Snap at AWY 35.',
          off: HOME,
          down: 4,
          dist: 6,
          ytg: 61,
          endOff: HOME,
          endDown: 1,
          endDist: 10,
          endYtg: 35,
        }),
      ]),
      { ep: EP },
    );
    expect(g.plays[0].turnover).toBe(true);
    expect(teamNumbers(g, g.home).turnovers).toBe(0); // the punting team gave nothing away
    const [m] = moments(g);
    expect([m.kind, m.teamId, m.aboutId]).toEqual(['fumble', HOME, AWAY]);
  });

  it('charges a muffed punt to the returning team, as the box score does, never to the punting team', () => {
    const g = buildGame(
      summary([
        play({
          type: 'Punt',
          text: 'P.Unter punts 45 yards to AWY 20, R.Eturner MUFFS catch, RECOVERED by HOM-G.Unner at AWY 22.',
          off: HOME,
          down: 4,
          dist: 6,
          ytg: 65,
          endOff: HOME,
          endDown: 1,
          endDist: 10,
          endYtg: 22,
          turnover: true,
        }),
      ]),
      { ep: EP },
    );
    expect(teamNumbers(g, g.home).turnovers).toBe(0);
    expect(teamNumbers(g, g.away).turnovers).toBe(1);
  });

  it('keeps a punt a punt, and the punter his punt, when ESPN types the row by the fumble on its return', () => {
    const g = buildGame(
      summary([
        play({
          type: 'Fumble Recovery (Opponent)',
          text: 'P.Unter punts 56 yards to AWY 40, Center-L.Snap. R.Eturner to AWY 41 for 1 yard (G.Unner). FUMBLES (G.Unner), RECOVERED by HOM-C.Over at AWY 38.',
          off: HOME,
          down: 4,
          dist: 6,
          ytg: 96,
          endOff: HOME,
          endDown: 1,
          endDist: 10,
          endYtg: 38,
        }),
      ]),
      { ep: EP },
    );
    expect(g.plays[0].kind).toBe('punt');
    expect(playerLines(g).find((l) => l.name === 'P.Unter')!.punts).toBe(1);
    expect(teamNumbers(g, g.away).turnovers).toBe(1);
    expect(teamNumbers(g, g.home).turnovers).toBe(0);
  });

  it('scores a safety as -2 points for the offense', () => {
    const g = buildGame(
      summary([
        play({
          type: 'Safety',
          text: 'Q.Back sacked in end zone for -3 yards, SAFETY (D.End).',
          off: HOME,
          down: 3,
          dist: 9,
          ytg: 98,
          yards: -3,
          away: 2,
          scoring: true,
        }),
      ]),
      { ep: EP },
    );
    const p = g.plays[0];
    expect(p.kind).toBe('pass');
    expect(p.scoring).toBe(true);
    expect(p.epa).toBeCloseTo(-2 - epOf(EP, 3, 9, 98), 6);
  });

  it('ignores a score that dips for one row and comes back', () => {
    const g = buildGame(
      summary([
        // The 7 points came earlier in the game; this row and the next both carry them.
        play({ type: 'Kickoff', text: 'K.Icker kicks 65 yards from HOM 35 to AWY 0. Touchback.', off: HOME, down: 0, dist: 0, ytg: 65, endOff: HOME, endDown: 1, endDist: 10, endYtg: 75, home: 7 }),
        play({ type: 'Rush', text: 'R.Unner up the middle to HOM 30 for 5 yards.', off: HOME, down: 1, dist: 10, ytg: 75, endDown: 2, endDist: 5, endYtg: 70, yards: 5, home: 7 }),
        play({ type: 'Rush', text: 'R.Unner up the middle to HOM 32 for 2 yards.', off: HOME, down: 2, dist: 5, ytg: 70, endDown: 3, endDist: 3, endYtg: 68, yards: 2, home: 0 }),
        play({ type: 'Pass Reception', text: 'Q.Back pass short right to W.Out to HOM 38 for 6 yards.', off: HOME, down: 3, dist: 3, ytg: 68, endDown: 1, endDist: 10, endYtg: 62, yards: 6, home: 7 }),
      ]),
      { ep: EP },
    );
    expect(g.plays.map((p) => p.homeScore)).toEqual([7, 7, 7, 7]);
    expect(g.plays.some((p) => p.scoring)).toBe(false);
    expect(g.plays.every((p) => p.epa == null || Math.abs(p.epa) < 3)).toBe(true);
  });

  it('in a replay, the drive it stands in has only the plays and yards so far, never the finished drive’s', () => {
    const s = summary([
      play({ type: 'Rush', text: 'R.Unner up the middle to HOM 30 for 5 yards.', off: HOME, down: 1, dist: 10, ytg: 75, endDown: 2, endDist: 5, endYtg: 70, yards: 5 }),
      play({ type: 'Rush', text: 'R.Unner up the middle to HOM 32 for 2 yards.', off: HOME, down: 2, dist: 5, ytg: 70, endDown: 3, endDist: 3, endYtg: 68, yards: 2 }),
      play({ type: 'Passing Touchdown', text: 'Q.Back pass deep right to W.Out for 68 yards, TOUCHDOWN.', off: HOME, down: 3, dist: 3, ytg: 68, endYtg: 0, yards: 68, home: 7, scoring: true }),
    ]);
    Object.assign(s.drives!.previous![0], { result: 'TD', yards: 75, offensivePlays: 3, timeElapsed: { displayValue: '1:30' } });
    const at = (upto?: number) => {
      const d = buildGame(s, { upto }).drives[0];
      return [d.offensivePlays, d.yards, d.elapsed, d.isLive];
    };
    expect(at(1)).toEqual([1, 5, '', true]);
    expect(at(2)).toEqual([2, 7, '', true]);
    expect(at()).toEqual([3, 75, '1:30', false]);
  });

  it('in a replay standing on a good field goal, counts the drive to the snap, not to the goal line the kick crossed', () => {
    const s = summary([
      play({ type: 'Rush', text: 'R.Unner up the middle to AWY 32 for 39 yards.', off: HOME, down: 1, dist: 10, ytg: 71, endDown: 4, endDist: 3, endYtg: 32, yards: 39 }),
      play({ type: 'Field Goal Good', text: 'K.Icker 50 yard field goal is GOOD.', off: HOME, down: 4, dist: 3, ytg: 32, endYtg: 0, home: 3, scoring: true }),
      play({ type: 'Kickoff', text: 'K.Icker kicks 65 yards from HOM 35 to AWY 0. Touchback.', off: HOME, down: 0, dist: 0, ytg: 65, home: 3 }),
    ]);
    const d = buildGame(s, { upto: 2 }).drives[0];
    expect([d.yards, d.endPos]).toEqual([39, 68]);
  });

  it('reads a call reversed on review as it was ruled, not the overturned telling ESPN keeps before it', () => {
    const overturned = '(Shotgun) Q.Back pass short middle intended for W.Out INTERCEPTED by C.Orner at AWY 21. C.Orner to AWY 21 for no gain (W.Out). HOM-W.Out was injured during the play.';
    const ruling = '(Shotgun) Q.Back sacked at HOM 40 for -6 yards (D.End).';
    const g = buildGame(
      summary([
        play({
          type: 'Sack',
          text: `${overturned} The Replay Official reviewed the passer was not down by contact ruling, and the play was REVERSED.${ruling}`,
          off: HOME,
          down: 2,
          dist: 10,
          ytg: 54,
          endDown: 3,
          endDist: 16,
          endYtg: 60,
          yards: -6,
        }),
      ]),
      { ep: EP },
    );
    const p = g.plays[0];
    expect(p.text).toBe(`${ruling} (Reversed on review.)`);
    expect(p.turnover).toBe(false);
    const lines = playerLines(g);
    const qb = lines.find((l) => l.name === 'Q.Back')!;
    expect([qb.ints, qb.att, qb.sacked]).toEqual([0, 0, 1]);
    expect(lines.find((l) => l.name === 'D.End')!.sacks).toBe(1);
    expect(lines.some((l) => l.name === 'C.Orner')).toBe(false); // the interception never happened
    // The player hurt on the way is still hurt.
    expect(moments(g).map((m) => m.kind)).toEqual(['sack', 'injury']);
  });

  it('leaves a play text alone when a review upheld it, or when nothing follows the reversal', () => {
    const upheld = 'Q.Back sacked at HOM 41 for -7 yards. Away challenged the loose ball recovery ruling, and the play was Upheld.';
    expect(ruledText(upheld)).toBe(upheld);
    const bare = 'R.Back up the middle for 3 yards. The Replay Official reviewed the runner was down by contact ruling, and the play was REVERSED.';
    expect(ruledText(bare)).toBe(bare);
    // Two reviews on one row: the last ruling stands.
    expect(ruledText('A. The play was REVERSED. B. The play was REVERSED. C.')).toBe('C. (Reversed on review.)');
  });

  describe('one odd row', () => {
    const run = (yards: number) => play({ type: 'Rush', text: `R.Back up the middle for ${yards} yards (L.Backer).`, off: HOME, down: 1, dist: 10, ytg: 60, yards });

    it.each(['text', 'clock', 'period', 'start', 'end', 'id'] as const)('without its %s is left out, logged once, and the rest of the game reads', (gap) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const s = summary([run(3), { ...run(4), [gap]: undefined }, run(5)]);
      buildGame(s, { ep: EP });
      const g = buildGame(s, { ep: EP }); // the next update still has it
      expect(g.plays.map((p) => p.yards)).toEqual([3, 5]);
      expect(warn.mock.calls.filter((c) => String(c[0]).includes(`without its ${gap}`))).toHaveLength(1);
      warn.mockRestore();
    });

    it('a drive that lost its team or its start takes them from its plays', () => {
      for (const gap of ['team', 'start'] as const) {
        const s = summary([run(3), run(5)]);
        s.drives!.previous![0] = { ...s.drives!.previous![0], [gap]: undefined } as never;
        const [d] = buildGame(s, { ep: EP }).drives;
        expect([d.abbr, d.period, d.plays.length]).toEqual(['HOM', 2, 2]);
      }
    });

    it('is still an error when nothing at all reads, so the last good game stays up', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(() => buildGame(summary([{ ...run(3), text: undefined as never }]))).toThrow(/none of the game's plays read/);
      expect(buildGame(summary([])).plays).toEqual([]); // before the first play there is nothing to read
      warn.mockRestore();
    });
  });

  it('ignores a score that jumps ahead for one row and drops back, so the real score after it still counts', () => {
    const g = buildGame(
      summary([
        play({ type: 'Rush', text: 'R.Unner up the middle to HOM 30 for 5 yards.', off: HOME, down: 1, dist: 10, ytg: 75, endDown: 2, endDist: 5, endYtg: 70, yards: 5, away: 20 }),
        play({ type: 'Rush', text: 'R.Unner up the middle to HOM 32 for 2 yards.', off: HOME, down: 2, dist: 5, ytg: 70, endDown: 3, endDist: 3, endYtg: 68, yards: 2 }),
        play({ type: 'Passing Touchdown', text: 'Q.Back pass short right to W.Out for 32 yards, TOUCHDOWN.', off: HOME, down: 3, dist: 3, ytg: 32, endYtg: 0, yards: 32, home: 7, scoring: true }),
      ]),
      { ep: EP },
    );
    expect(g.plays.map((p) => p.awayScore)).toEqual([0, 0, 0]);
    expect(g.plays.map((p) => p.homeScore)).toEqual([0, 0, 7]);
  });
});
