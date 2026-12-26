// Opens the real game page on an answer the test gives it, over ./page's little browser, under a fake clock.
import { fire, page, place, settle, type El } from './page';
import { h, render, type ComponentChild } from 'preact';
import { afterEach, beforeEach, vi } from 'vitest';
import { GamePage } from '../../src/components/GamePage';
import type { EspnSummary } from '../../src/espn/types';
import type { EpTable } from '../../src/stats/ep';

// A stand-in expected-points table: closer to the goal and earlier downs are worth more.
const DIST = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 21];
export const EP: EpTable = { version: 1, built: 'test', seasons: [], distBuckets: DIST, ep: [0, 1, 2, 3].map((d) => DIST.map(() => Array.from({ length: 99 }, (_, y) => (99 - y) / 20 - d * 0.5))) };

let days = 0;

export class OpenPage {
  root!: El;
  /** What ESPN answers when the page asks for the game. */
  answer!: EspnSummary;
  asked: string[] = [];

  /** The game's page, at a tab when `tab` names one. */
  async open(s: EspnSummary, tab = ''): Promise<void> {
    this.answer = s;
    place.hash = `#/g/${s.header.id}${tab && `/${tab}`}`;
    this.show(h(GamePage, { id: s.header.id }));
    await settle();
  }
  show(what: ComponentChild): void {
    this.close();
    this.root = page.doc.body.appendChild(page.doc.createElement('div'));
    render(what, this.root as unknown as Element);
  }
  close(): void {
    if (!this.root?.parentNode) return;
    render(null, this.root as unknown as Element);
    page.doc.body.removeChild(this.root);
  }
  find(selector: string): El {
    const el = this.root.querySelector(selector);
    if (!el) throw new Error(`no ${selector} on the page`);
    return el;
  }
  all(selector: string): El[] {
    return this.root.querySelectorAll(selector);
  }
  async click(on: string | El): Promise<void> {
    fire(typeof on === 'string' ? this.find(on) : on, 'click');
    await settle(50);
  }
  /** Opens a tab by the name it wears. */
  tab(name: string): Promise<void> {
    return this.click(this.all('.tab').find((t) => t.text === name)!);
  }
  /** Drags the replay's slider to a play. */
  async replayAt(play: number): Promise<void> {
    const scrub = this.find('.replay-scrub');
    scrub.value = play;
    fire(scrub, 'input');
    await settle(50);
  }
  get summaries(): number {
    return this.asked.filter((u) => u.includes('/summary')).length;
  }
}

/** Sets a page up for each test of a file, and clears it away after. */
export function gamePage(): OpenPage {
  const p = new OpenPage();
  beforeEach(() => {
    // A new day for each test, clear of any wait the last one left behind.
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 1, 20) + days++ * 86_400_000 });
    p.asked = [];
    vi.stubGlobal('fetch', async (url: string) => {
      p.asked.push(url);
      if (url.includes('/summary')) return new Response(JSON.stringify(p.answer));
      if (url.includes('ep_table')) return new Response(JSON.stringify(EP));
      if (url.includes('/scoreboard')) return new Response(JSON.stringify({ events: [] }));
      return new Response('', { status: 404 });
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    p.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  return p;
}
