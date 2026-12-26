// The real game page, opened on made-up answers in ESPN's format (test/fixtures/page.ts is the little of a browser it
// needs): its own wiring, which the parts' tests can't see.
import { fire, media, page, place, scrolls, settle, type TinyEvent } from './fixtures/page';
import { h } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import { GameCard } from '../src/components/Scoreboard';
import type { EspnSummary } from '../src/espn/types';
import { isFinal } from '../src/espn/model';
import { gamePage } from './fixtures/game-page';
import { ODD_GAMES, real } from './fixtures/odd-games';
import { madeUpSummary } from './fixtures/story-made-up';

// Node's fs, loaded by name as test/baselines.test.ts does (the tsconfig is the browser's); vitest serves CSS as empty.
const { readFileSync } = await (import(/* @vite-ignore */ `node:${'fs'}`) as Promise<{ readFileSync: (p: URL, enc: string) => string }>);
const STYLES = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

const p = gamePage();

describe('the network', () => {
  it('coming back makes a failed page ask again at once', async () => {
    const online = globalThis.fetch;
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await p.open(real(madeUpSummary()));
    expect(p.root.querySelector('.error')?.text).toContain("Couldn't reach ESPN");
    vi.stubGlobal('fetch', online);
    page.win.hear({ type: 'online' } as TinyEvent);
    await settle();
    expect(p.root.querySelector('.clock')?.text).toBe('Final');
  });
});

describe('a game called off', () => {
  it('postponed: the preview, the records for scores, and nothing of a final', async () => {
    await p.open(ODD_GAMES.postponed, 'story');
    expect(p.root.querySelector('.clock')?.text).toBe('Postponed');
    expect(p.all('.score').map((s) => s.text)).toEqual(['5-3', '6-2']);
    expect(p.all('.tab').map((t) => t.text)[0]).toBe('Preview');
    expect(p.all('.tab').filter((t) => t.attrs.has('disabled'))).toHaveLength(4);
    expect(p.root.querySelector('p.sr')?.text).toBe(''); // a screen reader hears no "Final: KC 0, DEN 0"
    expect(p.root.querySelector('.dock-act')).toBeNull(); // no Replay
    expect(p.root.text).not.toMatch(/Final|Reactions|kickoff/i);
    expect(page.doc.title).toBe('KC at DEN · Gridiron');
    expect(p.root.querySelector('button.fresh')).not.toBeNull();
  });

  it('canceled midway: the score it stopped at, with no winner, Replay or reactions', async () => {
    await p.open(ODD_GAMES['canceled midway']);
    expect(p.root.querySelector('.clock')?.text).toBe('Canceled');
    expect(p.all('.score').map((s) => s.text)).toEqual(['14', '3']);
    expect(p.root.querySelector('p.sr')?.text).toBe('KC 14, DEN 3');
    expect(p.root.text).not.toMatch(/winner|Final/);
    expect(p.root.querySelector('.dock-act')).toBeNull();
    await p.click('.tab[aria-selected="false"]'); // Story
    expect(p.root.text).not.toMatch(/Reactions|to win/);
    expect(p.all('.kp').length).toBeGreaterThan(5);
  });

  it('is never kept for good by the scripts’ cache, as a final is', () => {
    const status = (s: EspnSummary) => s.header.competitions[0].status;
    expect(isFinal(status(madeUpSummary()))).toBe(true);
    expect(isFinal(status(ODD_GAMES.postponed))).toBe(false);
    expect(isFinal(undefined)).toBe(false);
  });
});

/** The made-up game still on, `plays` plays in. */
const live = (plays: number): EspnSummary => {
  const s = madeUpSummary();
  s.header.competitions[0].status = { period: 2, displayClock: '3:00', type: { name: 'STATUS_IN_PROGRESS', state: 'in', completed: false } };
  s.drives!.current = { ...s.drives!.previous![0], plays: s.drives!.previous![0].plays.slice(0, plays) };
  s.drives!.previous = [];
  s.winprobability = s.drives!.current.plays.map((p, i) => ({ playId: p.id, homeWinPercentage: 0.4 + (i % 4) / 10 }));
  return real(s);
};

describe('keys, links and motion', () => {
  const on = () => p.root.querySelector('.tab[aria-selected="true"]')!;
  const press = async (key: string, more = {}) => {
    const e = fire(on(), 'keydown', { key, ...more });
    await settle(50);
    return e;
  };

  it('the arrows, Home and End move between the tabs, focus with them, and the panel names its tab', async () => {
    await p.open(real(madeUpSummary()), 'story');
    const seen: string[] = [];
    for (const key of ['ArrowRight', 'End', 'ArrowRight', 'ArrowLeft', 'Home', 'ArrowRight']) {
      await press(key);
      seen.push(on().text);
      const panel = p.root.querySelector('[role="tabpanel"]')!;
      expect(on().getAttribute('aria-controls')).toBe(panel.getAttribute('id'));
      expect(panel.getAttribute('aria-labelledby')).toBe(on().getAttribute('id'));
      expect(page.doc.activeElement).toBe(on());
      expect(p.all('.tab[tabindex="0"]').map((t) => t.text)).toEqual([on().text]);
    }
    expect(seen).toEqual(['Standouts', 'Players', 'Final', 'Players', 'Final', 'Story']);
    expect((await press('ArrowLeft', { altKey: true })).defaultPrevented).toBe(false); // the browser's Back
    expect(on().text).toBe('Story');
  });

  it('in a replay they move the tabs and leave the play alone', async () => {
    await p.open(real(madeUpSummary()), 'story');
    await p.click('.dock-act');
    await p.click('.replay-toggle'); // pause
    const at = p.root.querySelector('.replay-pos')!.text;
    await press('ArrowRight');
    expect([on().text, p.root.querySelector('.replay-pos')!.text]).toEqual(['Standouts', at]);
    fire(p.root.querySelector('.surface, .tabpane')!, 'keydown', { key: 'ArrowRight' }); // anywhere else they step it
    await settle(50);
    expect(p.root.querySelector('.replay-pos')!.text).not.toBe(at);
  });

  it('a week tile’s links stand side by side, none inside another', async () => {
    const c = live(12).header.competitions[0];
    const e = { id: '401', date: c.date, name: '', shortName: '', status: c.status, competitions: [c] };
    p.show(h(GameCard, { e }));
    const teams = p.all('[data-team]');
    expect(teams).toHaveLength(2);
    expect(teams.map((t) => t.closest('a'))).toEqual([null, null]);
    expect(p.root.querySelector('a')!.getAttribute('aria-label')).toBe('KC 16 at DEN 15, Q2 3:00');
    fire(p.root.querySelector('a')!, 'click');
    expect(place.hash).toBe('#/g/401');
    fire(teams[0], 'click');
    expect(place.hash).toBe('#/t/kc');
  });

  it('a picked row slides into view, or jumps there when the phone asks for less motion', async () => {
    await p.open(real(madeUpSummary()), 'story');
    for (const [query, how] of [['', 'smooth'], ['(prefers-reduced-motion: reduce)', 'auto']]) {
      media.clear();
      media.add(query);
      fire(p.all('.kp').find((r) => !r.matches('.is-sel'))!, 'click');
      await settle(50);
      expect(scrolls.pop()?.behavior).toBe(how);
    }
    media.clear();
  });
});

describe('the dots that pulse', () => {
  it('start over when a play lands, and are still otherwise', async () => {
    await p.open(live(12), 'story');
    p.root.querySelector('details[id="story-drives"]')!.open = true;
    fire(p.root.querySelector('details[id="story-drives"]')!, 'toggle');
    await settle(50);
    const dots = () => [p.root.querySelector('.wp-now')!, p.root.querySelector('.cap-live')!];
    const first = dots();
    expect(first[0].matches('.is-live')).toBe(true);
    await settle(15_000); // the same plays again
    expect(dots()[0]).toBe(first[0]);
    expect(dots()[1]).toBe(first[1]);
    p.answer = live(13);
    await settle(15_000);
    expect(dots()[0]).not.toBe(first[0]); // a new element, so its three pulses run again
    expect(dots()[1]).not.toBe(first[1]);
  });

  it('never pulse on a final', async () => {
    await p.open(real(madeUpSummary()), 'story');
    expect(p.root.querySelector('.wp-now')?.matches('.is-live')).toBe(false);
  });

  it('no animation in the styles runs without an end', () => {
    expect(STYLES).toContain('@keyframes ring');
    expect(STYLES).not.toMatch(/animation[^;{}]*\binfinite\b/);
  });
});

describe('a replay', () => {
  it('has no way to a team’s page, which lists the result, outside a fold that says it gives away the ending', async () => {
    await p.open(real(madeUpSummary()));
    expect(p.all('.scorebar').flatMap((b) => b.querySelectorAll('[data-team]'))).toHaveLength(2);
    await p.click('.dock-act');
    const n = Number(p.root.querySelector('.replay-scrub')!.max);
    for (const at of [n - 1, n]) {
      await p.replayAt(at);
      for (const [tab, has] of [['Story', '.kp-team'], ['Standouts', '.so-team'], ['Stats', '.cmp-team'], ['Players', '.cmp-team']]) {
        await p.tab(tab);
        expect(p.root.querySelector(has), `${tab} at ${at}`).not.toBeNull();
        // The box score's own heads come back with the last play, which has told the result.
        const doors = p.all('[data-team]').filter((d) => !d.closest('.pl-team-name'));
        expect(doors.map((d) => d.attrs.get('class')), `${tab} at ${at} of ${n}`).toEqual([]);
      }
    }
  });
});

describe('a final', () => {
  it('has a pill that asks ESPN again, and none in its replay', async () => {
    await p.open(real(madeUpSummary()));
    expect(p.summaries).toBe(1);
    await p.click('button.fresh');
    expect(p.summaries).toBe(2);
    await p.click('button.dock-act'); // Replay
    expect(p.root.querySelector('.sbar-tag')?.text).toBe('Replay');
    expect(p.root.querySelector('button.fresh')).toBeNull();
  });
});
