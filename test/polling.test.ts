// usePoll on a real (tiny) page: what the hook adds to the engine (./poller.test.ts), on a page nobody touches.
import { page, settle } from './fixtures/page';
import { gamePage } from './fixtures/game-page';
import { h } from 'preact';
import { expect, it } from 'vitest';
import { LOOK_MS } from '../src/hooks/poller';
import { usePoll } from '../src/hooks/usePoll';

const p = gamePage();

/** A page part whose data asks to be fetched again in `next` ms (null: never), and the count of its requests. */
function part(next: number | null) {
  const seen = { asked: 0 };
  const Part = () => {
    usePoll('k', async () => ++seen.asked, () => next);
    return null;
  };
  p.show(h(Part, null));
  return seen;
}

it('a page that has stopped looks again once an hour while it is open, and not when hidden or closed', async () => {
  const seen = part(null);
  await settle();
  expect(seen.asked).toBe(1);
  await settle(LOOK_MS - 1_000);
  expect(seen.asked).toBe(1);
  await settle(2 * LOOK_MS);
  expect(seen.asked).toBe(3);
  page.doc.visibilityState = 'hidden';
  await settle(3 * LOOK_MS);
  expect(seen.asked).toBe(3);
  page.doc.visibilityState = 'visible';
  await settle(LOOK_MS);
  expect(seen.asked).toBe(4);
  p.close();
  await settle(3 * LOOK_MS);
  expect(seen.asked).toBe(4);
});

it('the hourly look adds nothing to a page on its own schedule', async () => {
  const seen = part(45_000);
  await settle();
  await settle(3 * LOOK_MS);
  expect(seen.asked).toBe(1 + (3 * LOOK_MS) / 45_000);
});
