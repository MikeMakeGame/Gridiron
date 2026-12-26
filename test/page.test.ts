// The real game page, opened on made-up answers in ESPN's format (test/fixtures/page.ts is the little of a browser it
// needs): its own wiring, which the parts' tests can't see.
import { fire, page, place, settle, type El, type TinyEvent } from './fixtures/page';
import { h, render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GamePage } from '../src/components/GamePage';
import type { EspnSummary } from '../src/espn/types';
import { madeUpSummary } from './fixtures/story-made-up';

/** The made-up game between two real teams, so a tap on a team has a page to open. */
const real = (s: EspnSummary): EspnSummary => JSON.parse(JSON.stringify(s).replaceAll('HOM', 'DEN').replaceAll('AWY', 'KC'));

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
