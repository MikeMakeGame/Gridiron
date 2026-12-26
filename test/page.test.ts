// The real game page, opened on made-up answers in ESPN's format (test/fixtures/page.ts is the little of a browser it
// needs): its own wiring, which the parts' tests can't see.
import { fire, media, page, place, scrolls, settle, type El, type TinyEvent } from './fixtures/page';
import { h, render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GamePage } from '../src/components/GamePage';
import { GameCard } from '../src/components/Scoreboard';
import type { EspnSummary } from '../src/espn/types';
import { isFinal } from '../src/espn/model';
import type { EpTable } from '../src/stats/ep';
import { madeUpSummary } from './fixtures/story-made-up';

/** The made-up game between two real teams, so a tap on a team has a page to open. */
const real = (s: EspnSummary): EspnSummary => JSON.parse(JSON.stringify(s).replaceAll('HOM', 'DEN').replaceAll('AWY', 'KC'));

// A stand-in expected-points table: closer to the goal and earlier downs are worth more.
const DIST = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 21];
const EP: EpTable = { version: 1, built: 'test', seasons: [], distBuckets: DIST, ep: [0, 1, 2, 3].map((d) => DIST.map(() => Array.from({ length: 99 }, (_, y) => (99 - y) / 20 - d * 0.5))) };

// Node's fs, loaded by name as test/baselines.test.ts does (the tsconfig is the browser's); vitest serves CSS as empty.
const { readFileSync } = await (import(/* @vite-ignore */ `node:${'fs'}`) as Promise<{ readFileSync: (p: URL, enc: string) => string }>);
const STYLES = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

let root: El;
let answer: EspnSummary;
let asked: string[];

/** Opens the page on `s`, at a tab when `tab` names one. */
async function open(s: EspnSummary, tab = ''): Promise<El> {
  answer = s;
  place.hash = `#/g/${s.header.id}${tab && `/${tab}`}`;
  root = page.doc.body.appendChild(page.doc.createElement('div'));
  render(h(GamePage, { id: s.header.id }), root as unknown as Element);
  await settle();
  return root;
}
const click = async (selector: string) => {
  const el = root.querySelector(selector);
  if (!el) throw new Error(`no ${selector} on the page`);
  fire(el, 'click');
  await settle(50);
};

let day = 0;
beforeEach(() => {
  // A new day for each test, clear of any wait the last one left behind.
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 1, 20) + day++ * 86_400_000 });
  asked = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    if (url.includes('/summary')) return new Response(JSON.stringify(answer));
    if (url.includes('ep_table')) return new Response(JSON.stringify(EP));
    if (url.includes('/scoreboard')) return new Response(JSON.stringify({ events: [] }));
    return new Response('', { status: 404 });
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  render(null, root as unknown as Element);
  page.doc.body.removeChild(root);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the network', () => {
  it('coming back makes a failed page ask again at once', async () => {
    const online = globalThis.fetch;
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await open(real(madeUpSummary()));
    expect(root.querySelector('.error')?.text).toContain("Couldn't reach ESPN");
    vi.stubGlobal('fetch', online);
    page.win.hear({ type: 'online' } as TinyEvent);
    await settle();
    expect(root.querySelector('.clock')?.text).toBe('Final');
  });
});

/** ESPN's answer for a game called off: 'post' like a final, but not completed. */
const calledOff = (name: string, word: string, plays: number): EspnSummary => {
  const s = madeUpSummary();
  const c = s.header.competitions[0];
  c.status = { period: plays ? 2 : 0, type: { name, state: 'post', completed: false, shortDetail: word } };
  for (const t of c.competitors) t.record = [{ type: 'total', summary: t.homeAway === 'home' ? '6-2' : '5-3' }];
  if (plays) s.drives!.previous![0].plays = s.drives!.previous![0].plays.slice(0, plays);
  else delete s.drives;
  c.competitors[0].score = plays ? '3' : '0';
  c.competitors[1].score = plays ? '14' : '0';
  return real(s);
};

describe('a game called off', () => {
  it('postponed: the preview, the records for scores, and nothing of a final', async () => {
    await open(calledOff('STATUS_POSTPONED', 'Postponed', 0), 'story');
    expect(root.querySelector('.clock')?.text).toBe('Postponed');
    expect(root.querySelectorAll('.score').map((s) => s.text)).toEqual(['5-3', '6-2']);
    expect(root.querySelectorAll('.tab').map((t) => t.text)[0]).toBe('Preview');
    expect(root.querySelectorAll('.tab').filter((t) => t.attrs.has('disabled'))).toHaveLength(4);
    expect(root.querySelector('p.sr')?.text).toBe(''); // a screen reader hears no "Final: KC 0, DEN 0"
    expect(root.querySelector('.dock-act')).toBeNull(); // no Replay
    expect(root.text).not.toMatch(/Final|Reactions|kickoff/i);
    expect(page.doc.title).toBe('KC at DEN · Gridiron');
    expect(root.querySelector('button.fresh')).not.toBeNull();
  });

  it('canceled midway: the score it stopped at, with no winner, Replay or reactions', async () => {
    await open(calledOff('STATUS_CANCELED', 'Canceled', 16));
    expect(root.querySelector('.clock')?.text).toBe('Canceled');
    expect(root.querySelectorAll('.score').map((s) => s.text)).toEqual(['14', '3']);
    expect(root.querySelector('p.sr')?.text).toBe('KC 14, DEN 3');
    expect(root.text).not.toMatch(/winner|Final/);
    expect(root.querySelector('.dock-act')).toBeNull();
    await click('.tab[aria-selected="false"]'); // Story
    expect(root.text).not.toMatch(/Reactions|to win/);
    expect(root.querySelectorAll('.kp').length).toBeGreaterThan(5);
  });

  it('is never kept for good by the scripts’ cache, as a final is', () => {
    const status = (s: EspnSummary) => s.header.competitions[0].status;
    expect(isFinal(status(madeUpSummary()))).toBe(true);
    expect(isFinal(status(calledOff('STATUS_POSTPONED', 'Postponed', 0)))).toBe(false);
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
  const on = () => root.querySelector('.tab[aria-selected="true"]')!;
  const press = async (key: string, more = {}) => {
    const e = fire(on(), 'keydown', { key, ...more });
    await settle(50);
    return e;
  };

  it('the arrows, Home and End move between the tabs, focus with them, and the panel names its tab', async () => {
    await open(real(madeUpSummary()), 'story');
    const seen: string[] = [];
    for (const key of ['ArrowRight', 'End', 'ArrowRight', 'ArrowLeft', 'Home', 'ArrowRight']) {
      await press(key);
      seen.push(on().text);
      const panel = root.querySelector('[role="tabpanel"]')!;
      expect(on().getAttribute('aria-controls')).toBe(panel.getAttribute('id'));
      expect(panel.getAttribute('aria-labelledby')).toBe(on().getAttribute('id'));
      expect(page.doc.activeElement).toBe(on());
      expect(root.querySelectorAll('.tab[tabindex="0"]').map((t) => t.text)).toEqual([on().text]);
    }
    expect(seen).toEqual(['Standouts', 'Players', 'Final', 'Players', 'Final', 'Story']);
    expect((await press('ArrowLeft', { altKey: true })).defaultPrevented).toBe(false); // the browser's Back
    expect(on().text).toBe('Story');
  });

  it('in a replay they move the tabs and leave the play alone', async () => {
    await open(real(madeUpSummary()), 'story');
    await click('.dock-act');
    await click('.replay-toggle'); // pause
    const at = root.querySelector('.replay-pos')!.text;
    await press('ArrowRight');
    expect([on().text, root.querySelector('.replay-pos')!.text]).toEqual(['Standouts', at]);
    fire(root.querySelector('.surface, .tabpane')!, 'keydown', { key: 'ArrowRight' }); // anywhere else they step it
    await settle(50);
    expect(root.querySelector('.replay-pos')!.text).not.toBe(at);
  });

  it('a week tile’s links stand side by side, none inside another', async () => {
    const c = live(12).header.competitions[0];
    const e = { id: '401', date: c.date, name: '', shortName: '', status: c.status, competitions: [c] };
    root = page.doc.body.appendChild(page.doc.createElement('div'));
    render(h(GameCard, { e }), root as unknown as Element);
    const teams = root.querySelectorAll('[data-team]');
    expect(teams).toHaveLength(2);
    expect(teams.map((t) => t.closest('a'))).toEqual([null, null]);
    expect(root.querySelector('a')!.getAttribute('aria-label')).toBe('KC 16 at DEN 15, Q2 3:00');
    fire(root.querySelector('a')!, 'click');
    expect(place.hash).toBe('#/g/401');
    fire(teams[0], 'click');
    expect(place.hash).toBe('#/t/kc');
  });

  it('a picked row slides into view, or jumps there when the phone asks for less motion', async () => {
    await open(real(madeUpSummary()), 'story');
    for (const [query, how] of [['', 'smooth'], ['(prefers-reduced-motion: reduce)', 'auto']]) {
      media.clear();
      media.add(query);
      fire(root.querySelectorAll('.kp').find((r) => !r.matches('.is-sel'))!, 'click');
      await settle(50);
      expect(scrolls.pop()?.behavior).toBe(how);
    }
    media.clear();
  });
});

describe('the dots that pulse', () => {
  it('start over when a play lands, and are still otherwise', async () => {
    await open(live(12), 'story');
    root.querySelector('details[id="story-drives"]')!.open = true;
    fire(root.querySelector('details[id="story-drives"]')!, 'toggle');
    await settle(50);
    const dots = () => [root.querySelector('.wp-now')!, root.querySelector('.cap-live')!];
    const first = dots();
    expect(first[0].matches('.is-live')).toBe(true);
    await settle(15_000); // the same plays again
    expect(dots()[0]).toBe(first[0]);
    expect(dots()[1]).toBe(first[1]);
    answer = live(13);
    await settle(15_000);
    expect(dots()[0]).not.toBe(first[0]); // a new element, so its three pulses run again
    expect(dots()[1]).not.toBe(first[1]);
  });

  it('never pulse on a final', async () => {
    await open(real(madeUpSummary()), 'story');
    expect(root.querySelector('.wp-now')?.matches('.is-live')).toBe(false);
  });

  it('no animation in the styles runs without an end', () => {
    expect(STYLES).toContain('@keyframes ring');
    expect(STYLES).not.toMatch(/animation[^;{}]*\binfinite\b/);
  });
});

describe('a replay', () => {
  it('has no way to a team’s page, which lists the result, outside a fold that says it gives away the ending', async () => {
    await open(real(madeUpSummary()));
    expect(root.querySelectorAll('.scorebar').flatMap((b) => b.querySelectorAll('[data-team]'))).toHaveLength(2);
    await click('.dock-act');
    const n = Number(root.querySelector('.replay-scrub')!.max);
    for (const at of [n - 1, n]) {
      const scrub = root.querySelector('.replay-scrub')!;
      scrub.value = at;
      fire(scrub, 'input');
      await settle(50);
      for (const [tab, has] of [['Story', '.kp-team'], ['Standouts', '.so-team'], ['Stats', '.cmp-team'], ['Players', '.cmp-team']]) {
        fire(root.querySelectorAll('.tab').find((t) => t.text === tab)!, 'click');
        await settle(50);
        expect(root.querySelector(has), `${tab} at ${at}`).not.toBeNull();
        // The box score's own heads come back with the last play, which has told the result.
        const doors = root.querySelectorAll('[data-team]').filter((d) => !d.closest('.pl-team-name'));
        expect(doors.map((d) => d.attrs.get('class')), `${tab} at ${at} of ${n}`).toEqual([]);
      }
    }
  });
});

describe('a final', () => {
  it('has a pill that asks ESPN again, and none in its replay', async () => {
    await open(real(madeUpSummary()));
    expect(asked.filter((u) => u.includes('/summary'))).toHaveLength(1);
    await click('button.fresh');
    expect(asked.filter((u) => u.includes('/summary'))).toHaveLength(2);
    await click('button.dock-act'); // Replay
    expect(root.querySelector('.sbar-tag')?.text).toBe('Replay');
    expect(root.querySelector('button.fresh')).toBeNull();
  });
});
