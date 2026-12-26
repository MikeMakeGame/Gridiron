// The Story's classifier on a hand-written game in ESPN's format (test/fixtures/story-made-up.ts: invented teams,
// players and text, so it is committed and runs on CI, where ESPN's real play text, test/fixtures/espn-plays.json,
// is absent). One row per kind of event; test/story.test.ts runs the same rules on ESPN's real text when it's there.
import { describe, expect, it, vi } from 'vitest';
import { buildGame, type Play } from '../src/espn/model';
import { afterScore, breakNote, DEFAULT_GROUPS, dividers, giveaways, groupCounts, moments, storyRows, visibleMoments, type Moment, type MomentKind } from '../src/stats/moments';
import { AWAY, HOME, madeUpSummary, ROW, ROWS } from './fixtures/story-made-up';

const game = (upto?: number) => buildGame(madeUpSummary(), { upto });
const of = (ms: Moment[], id: string) => ms.filter((m) => m.play.id === id);
const kinds = (ms: Moment[], id: string) => of(ms, id).map((m) => m.kind);

describe('every kind of Story event, on made-up rows in ESPN’s format', () => {
  const ms = moments(game(), new Set([ROW.clip]));

  it('a sack, with the injury on the same play riding along, and when the player came back', () => {
    const [sack, hurt] = of(ms, ROW.sackAndInjury);
    expect([sack.kind, sack.teamId, sack.detail, sack.primary]).toEqual(['sack', HOME.id, '-6 yds', true]);
    expect([hurt.kind, hurt.teamId, hurt.detail, hurt.primary]).toEqual(['injury', AWAY.id, 'Q.Testman · back Q1 2:00', false]);
    expect(kinds(ms, ROW.injuryReturn)).toEqual([]); // the return note is not an event of its own
  });

  it('a big flag that wiped out the play is the play’s event; a 5-yard false start is nothing', () => {
    const [flag] = of(ms, ROW.bigFlag);
    expect([flag.kind, flag.label, flag.teamId]).toEqual(['penalty', 'Defensive Pass Interference', AWAY.id]);
    expect(flag.detail).toBe('on C.Corner (HOM) · 34 yds · 1st down');
    expect(kinds(ms, ROW.smallFlag)).toEqual([]);
  });

  it('a flag on a team with no player named rides on its play', () => {
    const [flag] = of(ms, ROW.kickoffTeamFlag);
    expect([flag.kind, flag.label, flag.detail, flag.primary, flag.teamId]).toEqual(['penalty', 'Unsportsmanlike Conduct', 'on AWY · 15 yds', false, HOME.id]);
  });

  it('touchdowns carry their two-point tries and missed or blocked extra points', () => {
    expect(of(ms, ROW.tdTwoPointGood).map((m) => [m.kind, m.label])).toEqual([
      ['td', 'Touchdown'],
      ['two-pt', 'Two-point try good'],
    ]);
    expect(of(ms, ROW.tdTwoPointGood)[0].score).toBe('AWY 8 – HOM 0');
    expect(of(ms, ROW.tdTwoPointFailed).map((m) => m.label)).toEqual(['Touchdown', 'Two-point try failed']);
    const xp = of(ms, ROW.tdXpMissed);
    expect(xp.map((m) => m.label)).toEqual(['Touchdown', 'Missed extra point']);
    expect(xp[1].teamId).toBe(HOME.id); // credited to the defense
    expect(of(ms, ROW.tdXpBlocked).map((m) => m.label)).toEqual(['Touchdown', 'Blocked extra point']);
  });

  it('a field goal and a safety are scores; the safety still counts as a sack', () => {
    expect(of(ms, ROW.fgGood).map((m) => [m.kind, m.teamId, m.score])).toEqual([['fg', HOME.id, 'AWY 8 – HOM 3']]);
    const [safety] = of(ms, ROW.safety);
    expect([safety.kind, safety.teamId]).toEqual(['safety', AWAY.id]);
    expect(safety.groups).toEqual(expect.arrayContaining(['scores', 'sacks']));
  });

  it('after a touchdown comes its try, until the text says how that went; after any other score, a kickoff', () => {
    const { home } = game();
    const after = (id: string, more: Partial<Play> = {}) => afterScore({ home, lastPlay: { ...of(ms, id)[0].play, ...more } });
    const bare = 'Q.Testman pass short left to W.Wideout for 11 yards, TOUCHDOWN.';
    expect(after(ROW.tdXpMissed)).toBe('Kickoff next');
    expect(after(ROW.tdXpMissed, { text: bare })).toBe('Extra point next');
    expect(after(ROW.tdTwoPointGood)).toBe('Kickoff next');
    expect(after(ROW.fgGood)).toBe('Kickoff next');
    expect(after(ROW.punt)).toBeUndefined();
    expect(afterScore({ home, lastPlay: null })).toBeUndefined();
  });

  it('promises nothing after a score that may have ended the game', () => {
    const { home } = game();
    const bare = 'Q.Testman pass short left to W.Wideout for 11 yards, TOUCHDOWN.';
    const end = (id: string, awayScore: number, homeScore: number, more: Partial<Play> = {}) =>
      afterScore({ home, lastPlay: { ...of(ms, id)[0].play, period: 4, clock: '0:00', awayScore, homeScore, ...more } });
    expect(end(ROW.fgGood, 10, 13)).toBeUndefined(); // home's kick wins it
    expect(end(ROW.fgGood, 13, 13)).toBeUndefined(); // or ties it: overtime, not a kickoff
    expect(end(ROW.tdXpMissed, 33, 32, { text: bare })).toBeUndefined(); // away's touchdown wins it: no try
    expect(end(ROW.tdXpMissed, 30, 32, { text: bare })).toBe('Extra point next'); // down two, it goes for two
    expect(end(ROW.tdXpMissed, 32, 32, { text: bare })).toBe('Extra point next');
    expect(end(ROW.fgGood, 10, 13, { clock: '0:01' })).toBe('Kickoff next');
    expect(end(ROW.fgGood, 20, 23, { period: 5, clock: '2:32' })).toBeUndefined();
  });

  it('says overtime is next only on a level score', () => {
    const { home, away } = game();
    const at = (period: number, a: number, h: number, seasonType = 2, statusName = 'STATUS_END_PERIOD') =>
      breakNote({ statusName, period, seasonType, home: { ...home, score: h }, away: { ...away, score: a } });
    expect(at(4, 20, 20)).toBe('OVERTIME NEXT');
    expect(at(4, 20, 23)).toBe('END OF Q4');
    expect(at(3, 20, 20)).toBe('END OF Q3');
    expect(at(5, 20, 20)).toBe('END OF OT'); // a tie, in the regular season
    expect(at(5, 20, 20, 3)).toBe('OVERTIME NEXT');
    expect(at(2, 3, 3, 2, 'STATUS_HALFTIME')).toBe('HALFTIME');
    expect(at(4, 20, 20, 2, 'STATUS_IN_PROGRESS')).toBeUndefined();
  });

  it('turnovers: an interception and a fumble, credited to the side that took the ball', () => {
    expect(of(ms, ROW.interception).map((m) => [m.kind, m.teamId])).toEqual([['int', AWAY.id]]);
    expect(of(ms, ROW.fumble).map((m) => [m.kind, m.teamId])).toEqual([['fumble', HOME.id]]);
  });

  it('fourth downs: converted, and stopped (which is also a turnover)', () => {
    const [go] = of(ms, ROW.fourthConverted);
    expect([go.kind, go.detail]).toEqual(['fourth-go', '4th & 2 · 3 yds']);
    const [stop] = of(ms, ROW.fourthStopped);
    expect([stop.kind, stop.teamId]).toEqual(['downs', HOME.id]);
    expect(stop.groups).toEqual(expect.arrayContaining(['fourth', 'turnovers']));
  });

  it('kicks: a missed field goal says how it missed, a blocked one says blocked (not a fumble)', () => {
    const [miss] = of(ms, ROW.fgMissed);
    expect([miss.kind, miss.label, miss.detail, miss.teamId]).toEqual(['miss', 'Missed field goal', '52 yds · wide right', AWAY.id]);
    const [blk] = of(ms, ROW.fgBlocked);
    expect([blk.kind, blk.label, blk.detail]).toEqual(['miss', 'Blocked field goal', '49 yds']);
  });

  it('punts: how far and how it ended; blocked (not a fumble); muffed and lost', () => {
    const [punt] = of(ms, ROW.punt);
    expect([punt.kind, punt.teamId, punt.detail]).toEqual(['punt', HOME.id, '44 yds · returned 10']);
    expect(kinds(ms, ROW.puntBlocked)).toEqual(['punt-block']);
    const [muff] = of(ms, ROW.muff);
    expect([muff.kind, muff.teamId]).toEqual(['muff', AWAY.id]);
    expect(muff.groups).toEqual(['turnovers', 'punts']);
  });

  it('a big win-probability swing, and a play that is only there for its clip', () => {
    const [swing] = of(ms, ROW.swing);
    expect([swing.kind, swing.label, swing.teamId]).toEqual(['swing', 'Pass 12 yds', AWAY.id]);
    const [clip] = of(ms, ROW.clip);
    expect([clip.kind, clip.groups]).toEqual(['clip', ['clips']]);
  });

  it('names the team each label is about, whichever side the event helped', () => {
    const about = (id: string, kind: MomentKind) => of(ms, id).find((m) => m.kind === kind)!.aboutId;
    // The side that lost the ball, was stopped, missed, or was flagged.
    expect(about(ROW.fumble, 'fumble')).toBe(AWAY.id);
    expect(about(ROW.fourthStopped, 'downs')).toBe(AWAY.id);
    expect(about(ROW.fgMissed, 'miss')).toBe(HOME.id);
    expect(about(ROW.tdXpMissed, 'xp-miss')).toBe(AWAY.id);
    expect(about(ROW.bigFlag, 'penalty')).toBe(HOME.id);
    // The side that did it: a block, a pick, a sack, a score.
    expect(about(ROW.fgBlocked, 'miss')).toBe(of(ms, ROW.fgBlocked)[0].teamId);
    expect(about(ROW.tdXpBlocked, 'xp-miss')).toBe(of(ms, ROW.tdXpBlocked)[1].teamId);
    expect(about(ROW.interception, 'int')).toBe(AWAY.id);
    expect(about(ROW.sackAndInjury, 'sack')).toBe(HOME.id);
    expect(about(ROW.fgGood, 'fg')).toBe(HOME.id);
  });

  describe('a ball that changes hands more than once, or that the feed leaves unflagged', () => {
    /** One row of the made-up game with its text and end changed: the event it makes, and who gave the ball away. */
    const one = (id: string, text: string, o: { end?: string } = {}) => {
      const r = ROWS.find((x) => x.id === id)!;
      const g = buildGame(madeUpSummary([{ ...r, text, end: { ...r.end, team: { id: o.end ?? r.end.team!.id! } } }]));
      const m = moments(g).find((x) => x.primary);
      return { kind: m?.kind, names: m?.aboutId, lost: giveaways(g).map((x) => x.teamId) };
    };

    it('an interception fumbled straight back is still the interceptor’s, and the passer’s giveaway', () => {
      const text = 'H.Passer pass deep left INTERCEPTED by S.Safety at AWY 30. S.Safety to AWY 30 for no gain (T.Endman). FUMBLES (T.Endman), RECOVERED by HOM-T.Endman at AWY 32.';
      expect(one(ROW.interception, text, { end: HOME.id })).toEqual({ kind: 'int', names: AWAY.id, lost: [HOME.id] });
    });

    it('a fumble whose text names no recovery was the offense’s to lose, whatever side the feed ends it with', () => {
      expect(one(ROW.fumble, 'R.Runner 3 Yd Run Fumble M.Linebacker 0 Yd Fumble Recovery', { end: AWAY.id })).toEqual({ kind: 'fumble', names: AWAY.id, lost: [AWAY.id] });
    });

    it('a kickoff the returner fumbles to the kickers is his side’s lost fumble; one overturned on review is nothing', () => {
      const lost = 'A.Kicker kicks 65 yards from AWY 35 to HOM 0. R.Returner to HOM 22 for 22 yards (G.Gunner). FUMBLES (G.Gunner), RECOVERED by AWY-G.Gunner at HOM 19.';
      expect(one(ROW.kickoffTeamFlag, lost, { end: AWAY.id })).toEqual({ kind: 'fumble', names: HOME.id, lost: [HOME.id] });
      const back = `${lost} The Replay Official reviewed the runner was not down by contact ruling, and the play was REVERSED. A.Kicker kicks 65 yards from AWY 35 to HOM 0. R.Returner to HOM 22 for 22 yards (G.Gunner).`;
      expect(one(ROW.kickoffTeamFlag, back)).toEqual({ kind: undefined, names: undefined, lost: [] });
    });

    it('a kickoff muffed to the kickers is the returner’s side’s lost ball', () => {
      const text = 'A.Kicker kicks 57 yards from AWY 35 to HOM 8. R.Returner MUFFS catch, RECOVERED by AWY-G.Gunner at HOM 10.';
      expect(one(ROW.kickoffTeamFlag, text, { end: AWAY.id })).toEqual({ kind: 'fumble', names: HOME.id, lost: [HOME.id] });
    });

    it('a blocked kick, a safety and a stop on 4th down are nobody’s giveaway', () => {
      // On the whole made-up game: an interception (home), a fumble (away) and a muffed punt (home).
      expect(giveaways(game()).map((x) => x.teamId).sort()).toEqual([HOME.id, HOME.id, AWAY.id].sort());
    });
  });

  it('covers every kind of event there is', () => {
    const all: MomentKind[] = ['td', 'fg', 'safety', 'two-pt', 'int', 'fumble', 'muff', 'downs', 'fourth-go', 'miss', 'xp-miss', 'punt-block', 'punt', 'sack', 'penalty', 'injury', 'swing', 'clip'];
    expect(new Set(ms.map((m) => m.kind))).toEqual(new Set(all));
  });

  it('counts per chip, and the default chips hide punts and penalties', () => {
    const c = groupCounts(ms);
    // Scores: four touchdowns, two two-point tries, a field goal and a safety. Punts: a punt, a blocked one, a muff.
    expect([c.scores, c.injuries, c.penalties, c.punts, c.clips]).toEqual([8, 1, 2, 3, 1]);
    const vis = visibleMoments(ms, new Set(DEFAULT_GROUPS));
    expect(vis.some((m) => m.kind === 'punt' || m.kind === 'penalty')).toBe(false);
    expect(vis.some((m) => m.kind === 'muff')).toBe(true); // a muff is a turnover too
  });

  it('the list puts the end of the first quarter between the events either side of it, with the score', () => {
    const g = game();
    const rows = storyRows(moments(g), dividers(g), false);
    const at = rows.findIndex((r) => r.type === 'divider');
    expect(rows[at].type === 'divider' && [rows[at].d.label, rows[at].d.score]).toEqual(['End of Q1', 'AWY 8 – HOM 0']);
    const before = rows[at - 1];
    expect(before.type === 'event' && before.m.play.id).toBe(ROW.kickoffTeamFlag);
  });
});

describe('the replay cut, on the made-up game', () => {
  it('shows nothing after the cut, and the injury is "not back yet" before the return note', () => {
    const at1 = moments(game(1));
    expect(at1.every((m) => m.play.idx < 1)).toBe(true);
    expect(of(at1, ROW.sackAndInjury).find((m) => m.kind === 'injury')!.detail).toBe('Q.Testman · not back yet');
    expect(game(6).breaks).toEqual([]); // the end of Q1 comes after the sixth play, so a cut there hasn't reached it
    expect(game(7).breaks.map((b) => b.kind)).toEqual(['end-quarter']);
  });

  it('builds without a warning (both teams known, both coloured)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    moments(game());
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
