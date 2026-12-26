// The page's short lines, on invented teams and text in ESPN's format: a play's text cut down for a list, the game's
// win probability in a few words, and what a game that hasn't started shows.
import { describe, expect, it } from 'vitest';
import { shortPlay, signed } from '../src/format';
import { buildGame, type Game, type Play } from '../src/espn/model';
import { forecast, hurt, lastFive, seasonRows, whereText } from '../src/stats/preview';
import { wpStory } from '../src/stats/wpstory';
import type { EspnSummary } from '../src/espn/types';

describe('a play in a list', () => {
  it('drops the formation, the snapper and holder, eligible reports and a good extra point', () => {
    expect(shortPlay('(Shotgun) Q.Testman pass deep middle to W.Wideout for 46 yards, TOUCHDOWN [D.Rusher]. K.Leg extra point is GOOD, Center-L.Snap, Holder-H.Old.')).toBe(
      'Q.Testman pass deep middle to W.Wideout for 46 yards, TOUCHDOWN [D.Rusher].',
    );
    expect(shortPlay('(No Huddle, Shotgun) Q.Testman sacked at AWY 30 for -6 yards (D.Rusher).')).toBe('Q.Testman sacked at AWY 30 for -6 yards (D.Rusher).');
    expect(shortPlay(' (Shotgun) R.Runner left tackle pushed ob at HOM 21 for 58 yards (L.Backer).')).toBe('R.Runner left tackle pushed ob at HOM 21 for 58 yards (L.Backer).'); // a live game's newest
    expect(shortPlay("K.Leg 38 yard field goal is GOOD, Center-L.Snap, Holder-H.O'Old.")).toBe('K.Leg 38 yard field goal is GOOD.');
    expect(shortPlay('T.Tackle reported in as eligible. R.Runner right guard to HOM 35 for 5 yards (L.Backer).')).toBe('R.Runner right guard to HOM 35 for 5 yards (L.Backer).');
  });

  it('keeps everything that says what happened', () => {
    for (const t of [
      'K.Leg extra point is No Good, Wide Left.',
      'R.Runner up the middle to HOM 33 for 5 yards (L.Backer). PENALTY on HOM-L.Backer, Unnecessary Roughness, 15 yards, enforced at HOM 33.',
      '(1:51) R.Runner left end pushed ob at HOM 20 for 4 yards.',
    ]) {
      expect(shortPlay(t)).toContain(t.split(', Center-')[0]);
    }
  });
});

describe('a signed number', () => {
  it('carries its sign, except when it rounds to nothing', () => {
    expect([signed(1.84, 1), signed(-0.4, 1), signed(-11, 0), signed(0, 0), signed(null)]).toEqual(['+1.8', '−0.4', '−11', '0', '–']);
    expect([signed(-0.001, 2), signed(0.004, 2)]).toEqual(['0.00', '0.00']);
  });
});

const summary = (extra: Partial<EspnSummary> = {}): EspnSummary => ({
  header: {
    id: '9',
    competitions: [
      {
        id: '9',
        date: '2026-12-27T18:00Z',
        status: { type: { name: 'STATUS_SCHEDULED', state: 'pre', completed: false } },
        competitors: [
          { id: '1', homeAway: 'home', team: { id: '1', abbreviation: 'HOM', displayName: 'Home', color: '112233', alternateColor: 'aabbcc' } },
          { id: '2', homeAway: 'away', team: { id: '2', abbreviation: 'AWY', displayName: 'Away', color: '882233', alternateColor: 'ddeeff' } },
        ],
      },
    ],
  },
  ...extra,
});

describe('win probability in a few words', () => {
  // Only what wpStory reads: the state, the teams, and each play's time and home win probability.
  const game = (state: Game['state'], wps: number[]): Game => {
    const g = buildGame(summary());
    return { ...g, state, plays: wps.map((wpHome, i) => ({ wpHome, gameSec: i * 100 }) as Play) };
  };

  it('live, names the favourite now; before any play, says nothing', () => {
    expect(wpStory(game('in', [0.5, 0.3]))!.text).toBe('AWY 70%');
    expect(wpStory(game('pre', []))).toBeNull();
  });

  it('on a final, tells a comeback, a wire to wire win and a back and forth apart, for the winner', () => {
    expect(wpStory(game('post', [0.5, 0.2, 0.12, 0.6, 0.99]))!.text).toBe('HOM came back from 12%');
    expect(wpStory(game('post', [0.45, 0.4, 0.3, 0.2, 0.01]))!.text).toBe('AWY all the way');
    expect(wpStory(game('post', [0.6, 0.4, 0.6, 0.4, 0.9]))!.text).toBe('Back and forth');
  });
});

describe('a game that has not started', () => {
  const stats = (o: Record<string, string>) => Object.entries(o).map(([name, displayValue]) => ({ name, displayValue }));
  const team = (id: string, abbreviation: string) => ({ id, abbreviation, displayName: abbreviation });
  const s = summary({
    boxscore: {
      teams: [
        { team: team('2', 'AWY'), statistics: stats({ totalPointsPerGame: '26.9', totalPointsPerGameAllowed: '22.6', yardsPerGame: '376.3' }) },
        { team: team('1', 'HOM'), statistics: stats({ totalPointsPerGame: '20.1', totalPointsPerGameAllowed: '20.0' }) },
      ],
    },
    lastFiveGames: [
      {
        team: { id: '2' },
        events: [
          { atVs: '@', score: '22-20', gameResult: 'L', opponent: { abbreviation: 'OTH' } },
          { atVs: 'vs', score: '19-9', gameResult: 'W', opponent: { abbreviation: 'NEW' } },
          { atVs: 'vs', score: '0-0' }, // no result yet: left out
        ],
      },
    ],
  });

  it('compares the season averages both teams have, fewer points allowed being better', () => {
    const rows = seasonRows(buildGame(s));
    expect(rows.map((r) => [r.key, r.win])).toEqual([
      ['totalPointsPerGame', 'a'],
      ['totalPointsPerGameAllowed', 'h'],
    ]);
  });

  it('lists the last results newest first, this team’s points first even in a loss, and nothing for a team ESPN sent none for', () => {
    expect(lastFive(s, '2')).toEqual([
      { result: 'W', opponent: 'NEW', score: '19–9', overtime: false },
      { result: 'L', opponent: '@ OTH', score: '20–22', overtime: false },
    ]);
    const event = (gameDate: string, score: string, gameResult: string) => ({ gameDate, atVs: 'vs', score, gameResult, opponent: { abbreviation: 'NEW' } });
    const dated = summary({ lastFiveGames: [{ team: { id: '2' }, events: [event('2026-12-20T18:00Z', '13-13 OT', 'T'), event('2026-12-06T18:00Z', '30-27 OT', 'L'), event('2026-12-13T18:00Z', '7-3', 'W')] }] });
    expect(lastFive(dated, '2').map((p) => [p.result, p.score, p.overtime])).toEqual([
      ['T', '13–13', true],
      ['W', '7–3', false],
      ['L', '27–30', true],
    ]);
    expect(lastFive(s, '1')).toEqual([]);
    expect(lastFive(null, '1')).toEqual([]);
  });

  it('says where to watch it and where it is played, or nothing', () => {
    const at = summary({ gameInfo: { venue: { fullName: 'Test Field' } } });
    expect(whereText(at)).toBe('Test Field');
    at.header.competitions[0].broadcasts = [{ media: { shortName: 'ONE' } }, { media: { shortName: 'TWO' } }, { media: { shortName: 'ONE' } }];
    expect(whereText(at)).toBe('ONE/TWO · Test Field');
    expect(whereText(summary())).toBe('');
    expect(whereText(null)).toBe('');
  });

  it("reads ESPN's forecast by team, whichever side it lists it under, and none when a side is missing", () => {
    const g = buildGame(s);
    const sides = { homeTeam: { id: '2', gameProjection: '60' }, awayTeam: { id: '1', gameProjection: '39' } }; // the ids decide, not the keys
    expect(forecast(summary({ predictor: sides }), g)).toBeCloseTo(39 / 99);
    expect(forecast(summary({ predictor: { homeTeam: sides.homeTeam } }), g)).toBeNull();
    expect(forecast(summary(), g)).toBeNull();
  });

  it('lists who is ruled out and who is in doubt, without healthy scratches or players on injured reserve', () => {
    const player = (shortName: string, pos: string, status: string, type?: string) => ({ status, athlete: { shortName, position: { abbreviation: pos } }, details: { type } });
    const n = summary({
      injuries: [
        {
          team: { id: '2' },
          injuries: [
            player('R. Runner', 'RB', 'Out', 'Knee - MCL'),
            player('S. Scratch', 'G', 'Out', "Coach's Decision"),
            player('L.B. Backer Jr.', 'LB', 'Questionable', 'Neck'),
            player('D. Doubt', 'WR', 'Doubtful'),
            player('I. Reserve', 'CB', 'Injured Reserve', 'Hand'),
          ],
        },
      ],
    });
    expect(hurt(n, '2')).toEqual({
      out: [{ name: 'R.Runner', what: 'RB knee' }],
      doubt: [
        { name: 'L.B.Backer Jr.', what: 'LB neck' },
        { name: 'D.Doubt', what: 'WR' },
      ],
    });
    expect(hurt(n, '1')).toEqual({ out: [], doubt: [] });
  });
});
