// The game page before kickoff: how the two teams have played this season, head to head, and their last five results.
// The score bar above already says who, when and the records.
import type { Game } from '../espn/model';
import type { EspnSummary } from '../espn/types';
import { lastFive, seasonRows } from '../stats/preview';
import { fillClass, teamVars } from '../format';
import { Compare } from './TeamStats';

const RESULT = { W: 'won', L: 'lost', T: 'tied' };

export function Preview({ g, data }: { g: Game; data: EspnSummary | null }) {
  const rows = seasonRows(g);
  const form = [g.away, g.home].map((t) => ({ t, games: lastFive(data, t.id) }));
  const anyForm = form.some((f) => f.games.length > 0);
  if (!rows.length && !anyForm) {
    return (
      <div class="lastplay">
        <div class="lp-label">Kickoff</div>
        <div class="lp-text">
          {g.clockText} · {g.away.abbr} {g.away.record} at {g.home.abbr} {g.home.record}
        </div>
      </div>
    );
  }
  return (
    <div class="preview">
      {rows.length > 0 && (
        <>
          <h3 class="sub-title">Season, per game</h3>
          <Compare g={g} lines={rows.map((r) => ({ ...r, bar: true }))} />
        </>
      )}
      {anyForm && (
        <>
          <h3 class="sub-title">Last five</h3>
          {form.map(({ t, games }) => (
            <div class="form-row" key={t.id}>
              <span class={`kp-team${fillClass(t)}`} style={teamVars(t)}>
                {t.abbr}
              </span>
              <ol class="form-games">
                {games.map((p, i) => (
                  <li key={i} class={`form-game is-${p.result.toLowerCase()}`}>
                    <b aria-label={RESULT[p.result]}>{p.result}</b>
                    <span>{p.opponent}</span>
                    <small>{p.score}</small>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
