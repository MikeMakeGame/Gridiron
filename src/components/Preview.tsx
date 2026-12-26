// The game page before kickoff: where to watch it, who ESPN's model favours, who is hurt, how the two teams have played
// this season and their last five results. The score bar above already says who, when and the records.
import type { Game } from '../espn/model';
import type { EspnSummary } from '../espn/types';
import { forecast, hurt, lastFive, seasonRows, whereText, type Hurt } from '../stats/preview';
import { favourite } from '../stats/wpstory';
import { fillClass, teamVars } from '../format';
import { Compare } from './TeamStats';
import { teamTap } from './teamTap';

const RESULT = { W: 'won', L: 'lost', T: 'tied' };

export function Preview({ g, data }: { g: Game; data: EspnSummary | null }) {
  const rows = seasonRows(g);
  const form = [g.away, g.home].map((t) => ({ t, games: lastFive(data, t.id) }));
  const anyForm = form.some((f) => f.games.length > 0);
  const news = [g.away, g.home].map((t) => ({ t, ...hurt(data, t.id) }));
  const anyNews = news.some((n) => n.out.length + n.doubt.length > 0);
  const where = whereText(data);
  const wpHome = forecast(data, g);
  if (!rows.length && !anyForm && !anyNews && wpHome == null) {
    return (
      <div class="lastplay">
        <div class="lp-label">{g.state === 'off' ? 'Not played' : 'Kickoff'}</div>
        <div class="lp-text">
          {g.clockText} · {g.away.abbr} {g.away.record} at {g.home.abbr} {g.home.record}
        </div>
      </div>
    );
  }
  return (
    <div class="preview">
      {where && <p class="pre-where">{where}</p>}
      {wpHome != null && (
        <div class="jump-row is-wp">
          <span class="jump-text">
            <span class="sec-label">ESPN's forecast</span>
            <span class="sec-head">{favourite(g, wpHome)} to win</span>
          </span>
          <span class="sb-wp" aria-hidden="true">
            <span class="sb-wp-away" style={{ ...teamVars(g.away), width: `${(1 - wpHome) * 100}%` }} />
            <span class="sb-wp-home" style={{ ...teamVars(g.home), width: `${wpHome * 100}%` }} />
          </span>
        </div>
      )}
      {anyNews && (
        <>
          <h3 class="sub-title">Injury news</h3>
          {news.map(({ t, out, doubt }) => (
            <div class="form-row is-hurt" key={t.id}>
              <span class={`kp-team${fillClass(t)}`} style={teamVars(t)} {...teamTap(t.abbr)}>
                {t.abbr}
              </span>
              <div class="hurt">
                <HurtList label="Out" list={out} />
                <HurtList label="In doubt" list={doubt} />
                {!out.length && !doubt.length && 'None listed'}
              </div>
            </div>
          ))}
        </>
      )}
      {rows.length > 0 && (
        <>
          <h3 class="sub-title">Season, per game</h3>
          <Compare g={g} lines={rows.map((r) => ({ ...r, bar: true }))} />
        </>
      )}
      {anyForm && (
        <>
          <h3 class="sub-title">
            Last five <small>newest first</small>
          </h3>
          {form.map(({ t, games }) => (
            <div class="form-row is-form" key={t.id}>
              <span class={`kp-team${fillClass(t)}`} style={teamVars(t)} {...teamTap(t.abbr)}>
                {t.abbr}
              </span>
              <ol class="form-games">
                {games.map((p, i) => (
                  <li key={i} class={`form-game is-${p.result.toLowerCase()}`}>
                    <b aria-label={RESULT[p.result]}>{p.result}</b>
                    <span>{p.score}</span>
                    <small>
                      {p.opponent}
                      {p.overtime && ' OT'}
                    </small>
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

function HurtList({ label, list }: { label: string; list: Hurt[] }) {
  if (!list.length) return null;
  return (
    <p class={label === 'Out' ? 'is-out' : ''}>
      <span class="hurt-k">{label}</span>{' '}
      {list.map((p, i) => (
        <span key={p.name}>
          {i > 0 && ', '}
          <b>{p.name}</b> {p.what}
        </span>
      ))}
    </p>
  );
}
