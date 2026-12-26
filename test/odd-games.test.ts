// Every reader and every part of the page, on each odd game of the table (test/fixtures/odd-games.ts): nothing throws,
// nothing is left as an error on the page, and each says the one thing it is there to say.
import './fixtures/page';
import { h } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import { GameCard } from '../src/components/Scoreboard';
import { buildGame, type Game } from '../src/espn/model';
import type { EspnEvent, EspnSummary } from '../src/espn/types';
import { biggestPlays, possessionsLeft, teamNumbers } from '../src/stats/live';
import { afterScore, breakNote, dividers, giveaways, moments, railMarks, storyRows } from '../src/stats/moments';
import { FALLBACK_WEIGHTS, playerLines, standouts } from '../src/stats/players';
import { seasonRows } from '../src/stats/preview';
import { puntsOf } from '../src/stats/punts';
import { compareRows } from '../src/stats/teamstats';
import { wpStory } from '../src/stats/wpstory';
import { EP, gamePage } from './fixtures/game-page';
import { ODD_GAMES, type OddGame } from './fixtures/odd-games';

const p = gamePage();
const NAMES = Object.keys(ODD_GAMES) as OddGame[];
const event = (s: EspnSummary): EspnEvent => {
  const c = s.header.competitions[0];
  return { id: s.header.id, date: c.date, name: '', shortName: '', status: c.status, competitions: [c] };
};

/** What every tab reads, in one place; each number a reader gives is a number. */
function readAll(g: Game): void {
  const ms = moments(g);
  storyRows(ms, dividers(g), g.state === 'in');
  railMarks(ms, (m) => m.play.gameSec / 10, 358);
  standouts(g, FALLBACK_WEIGHTS);
  const said: unknown[] = [giveaways(g), playerLines(g), compareRows(g), seasonRows(g), biggestPlays(g, 1), wpStory(g), afterScore(g), breakNote(g), possessionsLeft(g)];
  for (const t of [g.away, g.home]) said.push(teamNumbers(g, t), puntsOf(g, t.id));
  // JSON writes NaN and Infinity as null, so look before it does.
  const look = (v: unknown): void => {
    if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
    else if (v && typeof v === 'object') Object.values(v).forEach(look);
  };
  said.forEach(look);
}

/** Nothing on the page broke: no error line, no tab behind "Try again", nothing logged as an error. */
const sound = (where: string) => {
  expect(p.all('.error').map((e) => e.text), where).toEqual([]);
  expect(p.root.text, where).not.toMatch(/NaN|undefined|null|Infinity/);
};

describe.each(NAMES)('%s', (name) => {
  const s = ODD_GAMES[name];

  it('reads, whole and at every cut of a replay', () => {
    const g = buildGame(s, { ep: EP });
    readAll(g);
    for (let k = 1; k <= g.plays.length; k++) readAll(buildGame(s, { ep: EP, upto: k }));
  });

  it('has a sound tile, page and replay', async () => {
    const error = vi.spyOn(console, 'error');
    p.show(h(GameCard, { e: event(s) }));
    sound('tile');
    await p.open(s);
    const tabs = p.all('.tab').filter((t) => !t.attrs.has('disabled')).map((t) => t.text);
    for (const t of tabs) {
      await p.tab(t);
      sound(t);
    }
    if (p.all('.dock-act').length) {
      await p.click('.dock-act');
      for (const t of p.all('.tab').map((x) => x.text)) {
        await p.tab(t);
        for (let k = 1; k <= Number(p.find('.replay-scrub').max); k += 4) {
          await p.replayAt(k);
          sound(`${t}, replay at ${k}`);
        }
      }
    }
    expect(error.mock.calls).toEqual([]);
  });
});

describe('what each one says', () => {
  const clock = () => p.find('.clock').text;
  const scores = () => p.all('.score').map((x) => x.text);

  it('no plays yet, and a final ESPN sent none for: the score and an empty story', async () => {
    await p.open(ODD_GAMES['on, with no plays yet']);
    expect([clock(), ...scores()]).toEqual(['Q1 0:00', '0', '0']);
    await p.open(ODD_GAMES['a final with no plays'], 'story');
    expect([clock(), ...scores()]).toEqual(['Final', '16', '15']);
    expect(p.all('.dock-act')).toHaveLength(0); // nothing to replay
  });

  it('won in overtime', async () => {
    await p.open(ODD_GAMES['won in overtime']);
    expect([clock(), ...scores()]).toEqual(['Final/OT', '16', '19']);
    await p.click('.dock-act');
    await p.replayAt(Number(p.find('.replay-scrub').max) - 1); // the snap before the winning kick
    expect([clock(), ...scores()]).toEqual(['OT 9:55', '16', '16']);
  });

  it('won at 0:00, before ESPN says final: the score, and no promise of a kickoff', async () => {
    await p.open(ODD_GAMES['won at 0:00, not yet final']);
    expect(scores()).toEqual(['16', '18']);
    expect(p.root.text).toContain('DEN Field goal');
    expect(p.root.text).not.toMatch(/next/i);
  });

  it('won at 0:00: no drives left either, where a minute earlier there were', () => {
    const g = buildGame(ODD_GAMES['won at 0:00, not yet final']);
    const drives = Array.from({ length: 6 }, () => ({ ...g.drives[0], isLive: false, elapsed: '3:00' }));
    expect(possessionsLeft({ ...g, drives })).toBeNull();
    expect(possessionsLeft({ ...g, drives, lastPlay: { ...g.lastPlay!, gameSec: 3600 - 360 } })).toBe(2);
  });

  it('an overturned call: a sack in the story and for the players, no interception anywhere', async () => {
    await p.open(ODD_GAMES['an overturned call'], 'story');
    expect(p.all('.kp-kind').map((k) => k.text)).not.toContain('Interception');
    const g = buildGame(ODD_GAMES['an overturned call'], { ep: EP });
    expect(playerLines(g).reduce((n, l) => n + l.ints + l.defInts, 0)).toBe(0);
    expect(playerLines(g).find((l) => l.name === 'H.Passer')!.sacked).toBeGreaterThan(0);
  });

  it('a team still to be decided: its letters, no colour and no page to open', async () => {
    await p.open(ODD_GAMES['a team still to be decided']);
    expect([clock(), p.find('.sbar-team').text]).toEqual(['Time not set', 'TBD 5-3']);
    expect(p.all('.sbar-team[data-team]')).toHaveLength(1);
  });

  it('one broken row: every other play is there, and the replay is as long as what shows', async () => {
    const whole = buildGame(ODD_GAMES['an overturned call']).plays.length;
    await p.open(ODD_GAMES['one broken row']);
    await p.click('.dock-act');
    expect(p.find('.replay-pos').text).toBe(`Play 1/${whole - 1}`);
  });
});
