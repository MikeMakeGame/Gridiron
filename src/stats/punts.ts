// How often a team has punted, and how far. ESPN's team stats have no punts, so this reads its punters' lines in the
// player box score; a replay's box score is the final one, so there it counts the plays the replay has reached. As in
// that box score, a blocked punt isn't counted (nothing was punted), nor is one a flag wiped out.
import type { Game } from '../espn/model';

export interface Punts {
  n: number;
  yards: number;
}

const PUNTED = /\bpunts (-?\d+) yards?\b/i;

/** Read from the text, not the play's kind: a punt whose return is fumbled comes as a fumble recovery. */
export function puntsFromPlays(g: Pick<Game, 'plays'>, teamId: string): Punts {
  const out = { n: 0, yards: 0 };
  for (const p of g.plays) {
    const m = p.offenseId === teamId && !p.noPlay ? p.text.match(PUNTED) : null;
    if (!m) continue;
    out.n++;
    out.yards += Number(m[1]);
  }
  return out;
}

export function puntsOf(g: Pick<Game, 'plays' | 'box' | 'truncated'>, teamId: string): Punts {
  const line = g.truncated ? undefined : g.box?.players?.find((t) => t.team?.id === teamId)?.statistics?.find((c) => c?.name === 'punting');
  const { labels, athletes } = line ?? {};
  if (!labels || !athletes) return puntsFromPlays(g, teamId);
  const [no, yds] = [labels.indexOf('NO'), labels.indexOf('YDS')];
  const sum = (i: number) => athletes.reduce((n, a) => n + (Number(a?.stats?.[i]) || 0), 0);
  return no < 0 || yds < 0 ? puntsFromPlays(g, teamId) : { n: sum(no), yards: sum(yds) };
}

/** "47.2 yd avg", for under the count; nothing before the first punt. */
export const puntAvg = (p: Punts): string | undefined => (p.n ? `${(p.yards / p.n).toFixed(1)} yd avg` : undefined);
