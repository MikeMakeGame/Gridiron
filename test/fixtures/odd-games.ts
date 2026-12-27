// A table of odd games, each a small made-up answer in ESPN's format (invented players and plays, two real teams so a
// tap on one has a page to open): what a season throws at the page a handful of times. test/odd-games.test.ts runs
// every reader and every tab on each.
import type { EspnPlay, EspnSummary } from '../../src/espn/types';
import { madeUpSummary, ROW, ROWS } from './story-made-up';

/** The made-up teams' names swapped for two real ones. */
export const real = (s: EspnSummary): EspnSummary => JSON.parse(JSON.stringify(s).replaceAll('HOM', 'DEN').replaceAll('AWY', 'KC'));

const HOME = '1';
const AWAY = '2';

interface Shape {
  rows?: EspnPlay[];
  state?: 'pre' | 'in' | 'post';
  name?: string;
  word?: string;
  completed?: boolean;
  period?: number;
  score?: [away: number, home: number];
}

function game({ rows = ROWS, state = 'post', name = 'STATUS_FINAL', word = 'Final', completed = state === 'post', period = 4, score = [16, 15] }: Shape): EspnSummary {
  const s = madeUpSummary(rows);
  const c = s.header.competitions[0];
  c.status = { period, displayClock: '0:00', type: { name, state, completed, shortDetail: word } };
  for (const t of c.competitors) {
    t.score = String(score[t.homeAway === 'away' ? 0 : 1]);
    t.record = [{ type: 'total', summary: t.homeAway === 'away' ? '5-3' : '6-2' }];
  }
  if (!rows.length) delete s.drives;
  else s.winprobability = rows.map((p, i) => ({ playId: p.id, homeWinPercentage: 0.35 + (i % 5) * 0.08 }));
  return s;
}

/** A row after the made-up game's last one. */
const late = (id: string, period: number, clock: string, type: string, text: string, score: [away: number, home: number], more: Partial<EspnPlay> = {}): EspnPlay => ({
  id,
  type: { id: '0', text: type },
  text,
  awayScore: score[0],
  homeScore: score[1],
  period: { number: period },
  clock: { displayValue: clock },
  statYardage: 0,
  start: { team: { id: HOME }, down: 4, distance: 5, yardsToEndzone: 20 },
  end: { team: { id: HOME }, down: 0, distance: 0, yardsToEndzone: 0 },
  ...more,
});

const KICK = 'K.Booter 38 yard field goal is GOOD, Center-L.Snapper, Holder-P.Holder.';
const OVERTURNED = 'H.Passer pass short middle intended for X.Receiver INTERCEPTED by S.Safety at AWY 21. S.Safety to AWY 21 for no gain (X.Receiver).';
const RULED = 'H.Passer sacked at HOM 40 for -6 yards (D.Rusher).';

const tbd = (): EspnSummary => {
  const s = game({ rows: [], state: 'pre', name: 'STATUS_SCHEDULED', word: 'TBD', period: 0, score: [0, 0] });
  s.header.competitions[0].competitors.find((c) => c.homeAway === 'away')!.team = { id: '-2', abbreviation: 'TBD', displayName: 'TBD' };
  s.header.competitions[0].timeValid = false;
  return s;
};

const overtime = [
  ...ROWS,
  late('9101', 4, '0:20', 'Field Goal Good', KICK, [16, 16], { scoringPlay: true }),
  late('9102', 4, '0:00', 'End of Regulation', 'END OF REGULATION', [16, 16]),
  late('9103', 5, '9:55', 'Rush', 'R.Runner up the middle to HOM 40 for 3 yards (L.Backer).', [16, 16], {
    statYardage: 3,
    start: { team: { id: AWAY }, down: 1, distance: 10, yardsToEndzone: 43 },
    end: { team: { id: AWAY }, down: 2, distance: 7, yardsToEndzone: 40 },
  }),
  late('9104', 5, '2:32', 'Field Goal Good', KICK, [16, 19], { scoringPlay: true }),
];

const lastSecond = [...ROWS, late('9101', 4, '0:00', 'Field Goal Good', KICK, [16, 18], { scoringPlay: true })];

const overturned = ROWS.map((p) =>
  p.id === ROW.interception
    ? { ...p, isTurnover: false, type: { id: '7', text: 'Sack' }, text: `${OVERTURNED} The Replay Official reviewed the passer was not down by contact ruling, and the play was REVERSED. ${RULED}`, statYardage: -6, end: { ...p.start, down: 3, distance: 16 } }
    : p,
);

const broken = ROWS.map((p) => (p.id === ROW.fourthConverted ? ({ id: p.id, type: p.type } as EspnPlay) : p));

/** A final whose box score has a team with no stats, a player table with no rows, and one that isn't there. */
function holes(alone = false): EspnSummary {
  const s = game({ rows: ROWS });
  const [a, b] = s.header.competitions[0].competitors.map((c) => c.team);
  s.boxscore = {
    teams: [null, { statistics: [] }, { team: a, statistics: [null] }, { team: b, statistics: [{ name: 'totalYards', displayValue: '200' }] }],
    players: [{ team: a, statistics: [{ name: 'punting', labels: ['NO', 'YDS'], athletes: {} }] }, { team: b, statistics: [{ name: 'passing' }, null, { name: 'punting', labels: ['NO', 'YDS'] }] }],
  } as unknown as EspnSummary['boxscore'];
  if (alone) Object.assign(s.boxscore!, { teams: [{ team: a }, s.boxscore!.teams![3]] });
  return s;
}

export const ODD_GAMES = {
  postponed: real(game({ rows: [], name: 'STATUS_POSTPONED', word: 'Postponed', completed: false, period: 0, score: [0, 0] })),
  'canceled midway': real(game({ rows: ROWS.slice(0, 16), name: 'STATUS_CANCELED', word: 'Canceled', completed: false, period: 2, score: [14, 3] })),
  'on, with no plays yet': real(game({ rows: [], state: 'in', name: 'STATUS_IN_PROGRESS', word: '15:00 - 1st', period: 1, score: [0, 0] })),
  'a final with no plays': real(game({ rows: [] })),
  'won in overtime': real(game({ rows: overtime, word: 'Final/OT', period: 5, score: [16, 19] })),
  'won at 0:00, not yet final': real(game({ rows: lastSecond, state: 'in', name: 'STATUS_IN_PROGRESS', word: '0:00 - 4th', score: [16, 18] })),
  'a box score with holes': real(holes()),
  'a box score with one team': real(holes(true)),
  'an overturned call': real(game({ rows: overturned })),
  'a team still to be decided': real(tbd()),
  'one broken row': real(game({ rows: broken })),
} satisfies Record<string, EspnSummary>;

export type OddGame = keyof typeof ODD_GAMES;
