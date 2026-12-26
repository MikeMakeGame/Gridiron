// A final's score by quarter, away over home as the score bar reads left to right.
import { periodLabel, type Game } from '../espn/model';
import { fillClass, teamVars } from '../format';
import { teamTap } from './teamTap';

let warnedNone = false;

export function LineScore({ g }: { g: Game }) {
  const n = Math.max(g.away.linescores.length, g.home.linescores.length);
  if (!n) {
    if (!warnedNone) console.warn(`Gridiron: ESPN sent no score by quarter for ${g.away.abbr} at ${g.home.abbr}; its table is left out`);
    warnedNone = true;
    return null;
  }
  const periods = Array.from({ length: n }, (_, i) => i);
  const row = (t: Game['away'], other: Game['away']) => (
    <tr class={t.score > other.score ? 'is-winner' : ''}>
      <th scope="row">
        <span class={`kp-team${fillClass(t)}`} style={teamVars(t)} {...teamTap(t.abbr)}>
          {t.abbr}
        </span>
      </th>
      {periods.map((i) => (
        // The side that won the quarter reads brighter.
        <td key={i} class={(t.linescores[i] ?? 0) > (other.linescores[i] ?? 0) ? 'is-top' : ''}>
          {t.linescores[i] ?? '–'}
        </td>
      ))}
      <td class="ls-total">{t.score}</td>
    </tr>
  );
  return (
    <table class="linescore">
      <caption class="sr">Score by quarter</caption>
      <thead>
        <tr>
          <th scope="col">
            <span class="sr">Team</span>
          </th>
          {periods.map((i) => (
            <th key={i} scope="col">
              {periodLabel(i + 1)}
            </th>
          ))}
          <th scope="col">Total</th>
        </tr>
      </thead>
      <tbody>
        {row(g.away, g.home)}
        {row(g.home, g.away)}
      </tbody>
    </table>
  );
}
