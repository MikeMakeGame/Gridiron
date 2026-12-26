// A three-screen router: the scoreboard (this week, or a browsed one), one game, or one team. State lives here first
// and in the URL hash second, because some embedding hosts don't let a framed page drive its own hash reliably.
// Hashes: "#/" this week, "#/w/2026-3-1" a browsed week, "#/g/401772876" a game, "#/t/den" a team.
import { useEffect, useState } from 'preact/hooks';
import type { WeekRef } from './espn/api';
import { parseWeekKey, weekKey } from './weeks';
import { teamFromHash, teamHash } from './espn/teams';
import { comeBackTo, leaveMark } from './hooks/scrollBack';

function parse(hash: string): string | null {
  const m = hash.match(/^#\/g\/(\d+)/);
  return m ? m[1] : null;
}

function parseWeek(hash: string): WeekRef | undefined {
  const m = hash.match(/^#\/w\/([\d-]+)$/);
  return m ? parseWeekKey(m[1]) : undefined;
}

const boardHash = (w: WeekRef | undefined) => (w ? `#/w/${weekKey(w)}` : '#/');

let current: string | null = parse(location.hash);
let team: string | null = teamFromHash(location.hash); // never set while a game is open
let openedFrom: string | null = null; // the game a team's page was opened from, for a frame that keeps no history
let board: WeekRef | undefined = parseWeek(location.hash); // the week the scoreboard shows; kept while a game is open
const listeners = new Set<() => void>();

function setHash(want: string, replace: boolean): void {
  try {
    if (location.hash === want) return;
    if (!replace) leaveMark(); // so Back lands where this page was scrolled to
    history[replace ? 'replaceState' : 'pushState'](replace ? null : { inApp: true }, '', want);
  } catch {
    // The frame refused; the in-memory route still moves.
  }
}

/** Open a game, or go back to the scoreboard (at the week it was showing). */
export function go(gameId: string | null): void {
  current = gameId;
  team = null;
  setHash(gameId ? `#/g/${gameId}` : boardHash(board), false);
  window.scrollTo(0, 0);
  listeners.forEach((f) => f());
}

/** Open a team's page. `sideways`: from one team's page to another's, which takes its place in the history, so Back
 *  still returns to the game or the scoreboard the first one was opened from. */
export function goTeam(abbr: string, sideways = false): void {
  if (team === abbr) return;
  const inApp = history.state?.inApp === true;
  if (!sideways) openedFrom = current;
  current = null;
  team = abbr;
  setHash(teamHash(abbr), sideways);
  if (sideways && inApp) history.replaceState({ inApp }, '');
  window.scrollTo(0, 0);
  listeners.forEach((f) => f());
}

/** Back from a team's page to where it was opened from; to the scoreboard when the link was opened on its own. */
export function leaveTeam(): void {
  if (history.state?.inApp === true) history.back();
  else go(openedFrom);
}

/** The link back to the scoreboard, at the week it was showing. */
export function boardHref(): string {
  return boardHash(board);
}

/** The scoreboard moved to another week (undefined = this week): the link follows, without a history entry per tap. */
export function setBoardWeek(w: WeekRef | undefined): void {
  board = w;
  if (current == null && team == null) setHash(boardHash(w), true);
  listeners.forEach((f) => f());
}

const sync = () => {
  const next = parse(location.hash);
  const nextTeam = teamFromHash(location.hash);
  const week = next == null && nextTeam == null ? parseWeek(location.hash) : board;
  if (next === current && nextTeam === team && boardHash(week) === boardHash(board)) return;
  current = next;
  team = nextTeam;
  board = week;
  listeners.forEach((f) => f());
};
window.addEventListener('popstate', (e) => (sync(), comeBackTo(e.state)));
window.addEventListener('hashchange', sync);

function useRouteTick(): void {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
}

/** The open game, or null for the scoreboard. */
export function useRoute(): string | null {
  useRouteTick();
  return current;
}

/** The open team's abbreviation ("DEN"), or null when no team's page is open. */
export function useTeam(): string | null {
  useRouteTick();
  return team;
}

/** The week the scoreboard shows (undefined = this week). */
export function useBoardWeek(): WeekRef | undefined {
  useRouteTick();
  return board;
}

/** onClick for an <a> that should route in-page. */
export function linkTo(gameId: string | null) {
  return (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    go(gameId);
  };
}
