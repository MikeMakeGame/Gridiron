// The win-probability line in a few words: live, who is favoured now; on a final, the shape of the game (who was
// favoured, for how much of it, and whether it took a comeback). The Final tab's row and the Story's chart both say it.
import type { Game } from '../espn/model';
import { wpText } from '../format';

export interface WpStory {
  text: string;
  /** The same in a full sentence, for a tooltip. */
  long: string;
}

export const favourite = (g: Game, wpHome: number): string => (wpHome >= 0.5 ? `${g.home.abbr} ${wpText(wpHome)}` : `${g.away.abbr} ${wpText(1 - wpHome)}`);

export function wpStory(g: Game): WpStory | null {
  const pts = g.plays.filter((p) => p.wpHome != null);
  if (!pts.length) return null;
  const last = pts[pts.length - 1];
  if (g.state !== 'post') {
    const text = favourite(g, last.wpHome!);
    return { text, long: `Win probability now: ${text}` };
  }
  const homeAhead = last.wpHome! >= 0.5;
  const lead = homeAhead ? g.home : g.away;
  let favoured = 0;
  let low = 1;
  for (let i = 1; i < pts.length; i++) {
    const wp = homeAhead ? pts[i - 1].wpHome! : 1 - pts[i - 1].wpHome!;
    if (wp > 0.5) favoured += pts[i].gameSec - pts[i - 1].gameSec;
    low = Math.min(low, wp);
  }
  const share = favoured / Math.max(1, last.gameSec - pts[0].gameSec);
  const text =
    low < 0.25
      ? `${lead.abbr} came back from ${Math.round(low * 100)}%`
      : share >= 0.85
        ? `${lead.abbr} all the way`
        : share >= 0.6
          ? `${lead.abbr} most of it`
          : 'Back and forth';
  return { text, long: `${lead.abbr} was favoured for ${Math.round(share * 100)}% of the game; its lowest win chance was ${Math.round(low * 100)}%.` };
}
