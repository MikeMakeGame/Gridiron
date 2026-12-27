// One team's season: its record, every game as a strip (tap one to open it), what's next, its division, how it plays
// against the league average, and its leaders. Everything is asked for once when the page opens, again on a tap of
// the pill, and once an hour while the page stays open; nothing here follows a game live (one that's on now is a tap
// away, and its own page does). Each part loads, fails and recovers on its own.
import type { ComponentChildren } from 'preact';
import { useEffect, useErrorBoundary, useState } from 'preact/hooks';
import { getBaselines } from '../espn/api';
import { getLeaders, getSchedule, getStandings, getTeamSeasons, getTeamStats } from '../espn/teamApi';
import { asEvent, finalsOf, nextUp, placeOf, played, strip, type Clinch, type LeaderGroup, type Standings, type StandRow, type TeamGame, type TeamSchedule } from '../espn/team';
import { soloTeam, teamByAbbr, teamHash } from '../espn/teams';
import type { TeamInfo } from '../espn/model';
import type { Baselines } from '../stats/baselines';
import { ROWS_SHOWN, seasonRows, type TeamSeasons } from '../stats/teamseason';
import { useBaseline } from '../hooks/useBaseline';
import { usePoll, type PollState } from '../hooks/usePoll';
import { useKeys } from '../hooks/useKeys';
import { fillClass, smallLogo, teamVars } from '../format';
import { goTeam, leaveTeam, linkTo } from '../route';
import { BaselineSwitch } from './Baseline';
import { Fresh } from './Fresh';
import { Logo } from './Logo';
import { Footer, GameCard } from './Scoreboard';
import { Compare, type Line } from './TeamStats';
import './team.css';

const once = () => null; // no next fetch: the pill asks again, coming back after a while does, and an open page does once an hour

export function TeamPage({ abbr }: { abbr: string }) {
  // Asked for here, above the one team, so stepping through a division doesn't ask again.
  const standings = usePoll('standings', getStandings, once);
  const [base, setBase] = useState<Baselines | null>(null);
  const [seasons, setSeasons] = useState<TeamSeasons | null>(null);
  useEffect(() => {
    getBaselines().then(setBase);
    getTeamSeasons().then(setSeasons);
  }, []);
  useKeys({ Escape: leaveTeam });

  const t = teamByAbbr(abbr);
  useEffect(() => {
    document.title = `${t?.displayName ?? 'No such team'} · Gridiron`;
    return () => {
      document.title = 'Gridiron';
    };
  }, [t]);
  if (!t) {
    return (
      <div class="app view-team">
        <p class="error">No team goes by “{abbr}”.</p>
        <Dock />
      </div>
    );
  }
  return <Team key={abbr} team={soloTeam(t)} standings={standings} base={base} seasons={seasons} />;
}

function Team({ team, standings, base, seasons }: { team: TeamInfo; standings: PollState<Standings>; base: Baselines | null; seasons: TeamSeasons | null }) {
  const { abbr } = team;
  const schedule = usePoll(`${abbr}:schedule`, (s) => getSchedule(abbr, s), once);
  const place = standings.data ? placeOf(standings.data, abbr) : null;
  const row = place?.row ?? null;
  // ESPN has no season stats for a team until it has played (it answers 404), so there's nothing to ask before that.
  const started = (row != null && played(row) > 0) || (schedule.data != null && finalsOf(schedule.data) > 0);
  const stats = usePoll(`${abbr}:stats`, (s) => getTeamStats(abbr, s), once, started);
  const leaders = usePoll(`${abbr}:leaders`, (s) => getLeaders(abbr, s), once, started);
  const [baseId, pickBase] = useBaseline(base);

  const reads: PollState<unknown>[] = started ? [schedule, standings, stats, leaders] : [schedule, standings];
  const times = reads.map((r) => r.lastOk).filter((x): x is number => x != null);
  const failed = reads.find((r) => r.error);
  // Before the first game a season-long number has nothing in it; the averages still belong to past seasons.
  const nfl = seasons && seasons.season === standings.data?.season ? (seasons.teams[abbr] ?? null) : null;

  return (
    <div class="app view-team">
      <header class={`tm-head${fillClass(team)}`} style={teamVars(team)}>
        <Logo src={smallLogo(team.logo, 128)} abbr={abbr} size={56} on={team.fill?.logo} />
        <h1 class="tm-name">{team.name}</h1>
        <p class="tm-place">{place ? [place.text, CLINCH_TEXT[row!.clinch ?? 'none']].filter(Boolean).join(' · ') : ' '}</p>
        <span class="tm-record">
          {row?.overall}
          {row && <span class="sr"> record</span>}
        </span>
      </header>

      <Part>{() => (row ? <Records r={row} /> : <Waiting poll={standings} what="the standings" />)}</Part>

      <Part>
        {() => (
          <>
            <h2 class="sub-title">{schedule.data ? `${schedule.data.season} season` : 'Season'}</h2>
            {schedule.data ? <Season s={schedule.data} /> : <Waiting poll={schedule} what="the schedule" />}
          </>
        )}
      </Part>

      <Part>{() => schedule.data && <Next s={schedule.data} abbr={abbr} clinch={row?.clinch ?? null} standings={standings.data} />}</Part>

      <Part>{() => place && <DivisionTable name={place.division.name} rows={place.division.rows} here={abbr} />}</Part>

      <Part>
        {() => (
          <>
            <h2 class="sub-title">How they play</h2>
            {started ? (
              <HowTheyPlay
                team={team}
                rows={seasonRows(stats.data, nfl, { base, id: baseId, leaguePoints: standings.data?.leaguePoints ?? null })}
                waiting={stats.data ? null : <Waiting poll={stats} what="the season stats" />}
                note={nfl ? `Success rate, EPA, drives and explosive plays: nflverse, through ${nfl.games} game${nfl.games === 1 ? '' : 's'}. The rest: ESPN.` : null}
              >
                <BaselineSwitch base={base} id={baseId} onPick={pickBase} />
              </HowTheyPlay>
            ) : (
              schedule.data && <p class="tm-none">Numbers start after their first game.</p>
            )}
          </>
        )}
      </Part>

      <Part>
        {() =>
          started && (
            <>
              <h2 class="sub-title">Leaders</h2>
              {leaders.data ? <Leaders groups={leaders.data} /> : <Waiting poll={leaders} what="the leaders" />}
            </>
          )
        }
      </Part>

      <Footer />
      <Dock>
        <Fresh
          live={false}
          lastOk={times.length ? Math.min(...times) : null}
          polling={reads.some((r) => r.polling)}
          error={failed?.error ?? null}
          retryAt={reads.find((r) => r.retryAt)?.retryAt ?? null}
          onRefresh={() => reads.forEach((r) => r.refresh())}
        />
      </Dock>
    </div>
  );
}

const CLINCH_TEXT: Record<Clinch | 'none', string> = {
  division: 'Division won',
  playoffs: 'In the playoffs',
  out: 'Eliminated',
  none: '',
};

/** One part of the page with its own safety net: data that breaks it leaves the rest of the page standing. */
function Part({ children }: { children: () => ComponentChildren }) {
  const [error, reset] = useErrorBoundary((e) => console.error('Gridiron: part of the team page crashed', e));
  return (
    <section class="tm-part">
      {error ? (
        <>
          <p class="tm-none">Something in ESPN’s data broke this part.</p>
          <button class="week-next" onClick={reset}>
            Try again
          </button>
        </>
      ) : (
        // Built inside a child, since a boundary can't catch what throws in its own render.
        <Body render={children} />
      )}
    </section>
  );
}

const Body = ({ render }: { render: () => ComponentChildren }) => <>{render()}</>;

function Waiting({ poll, what }: { poll: PollState<unknown>; what: string }) {
  return poll.error ? (
    <p class="tm-none is-error" role="status">
      Couldn’t load {what}: {poll.error}.
    </p>
  ) : (
    <p class="tm-none">Loading {what}…</p>
  );
}

function Records({ r }: { r: StandRow }) {
  const diff = r.pointsFor - r.pointsAgainst;
  const cells: [string, string][] = [
    ['Division', r.division],
    ['Conference', r.conference],
    ['Home', r.home],
    ['Away', r.road],
    ['Streak', r.streak],
    ['Points for', String(r.pointsFor)],
    ['Against', String(r.pointsAgainst)],
    ['Difference', diff > 0 ? `+${diff}` : diff < 0 ? `−${-diff}` : '0'],
  ];
  return (
    <dl class="tm-recs">
      {cells.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v || '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

const day = (iso: string, long = false) =>
  new Date(iso).toLocaleDateString(undefined, long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'numeric', day: 'numeric' });

const RESULT: Record<string, string> = { W: 'won', L: 'lost', T: 'tied' };

/** A playoff round, short enough for a cell. */
const ROUND: [RegExp, string][] = [[/wild card/i, 'WC'], [/division/i, 'DIV'], [/conference/i, 'CONF'], [/super bowl/i, 'SB']];
const cellWeek = (g: TeamGame) => (g.seasonType === 2 ? String(g.week) : (ROUND.find(([re]) => re.test(g.weekText))?.[1] ?? g.weekText));

function Season({ s }: { s: TeamSchedule }) {
  const cells = strip(s);
  if (!cells.length) return <p class="tm-none">The schedule isn’t out yet.</p>;
  const out = s.leftOut;
  return (
    <>
      <ol class="tm-strip">
        {cells.map((c) =>
          c.type === 'bye' ? (
            <li key="bye" class="tm-cell is-bye">
              <span class="tm-wk">{c.week}</span>
              <span class="tm-opp">Bye</span>
            </li>
          ) : (
            <li key={c.game.id}>
              <Cell g={c.game} />
            </li>
          ),
        )}
      </ol>
      {out > 0 && <p class="tm-none">{out === 1 ? 'One game is missing here: ESPN’s entry for it can’t be read.' : `${out} games are missing here: ESPN’s entries for them can’t be read.`}</p>}
    </>
  );
}

function Cell({ g }: { g: TeamGame }) {
  const opp = teamByAbbr(g.opp);
  const at = g.home || g.neutral ? '' : '@';
  const score = g.us != null && g.them != null ? `${g.us}–${g.them}` : null;
  const under =
    g.state === 'off' ? 'Off' : g.state === 'in' ? <b>Live</b> : g.result ? (
      <>
        <b>{g.result}</b> {score}
      </>
    ) : g.timeSet ? (
      day(g.date)
    ) : (
      'TBD'
    );
  const words = [
    g.weekText,
    `${at ? 'at' : 'against'} ${opp?.displayName ?? g.opp}`,
    g.result && score ? `${RESULT[g.result]} ${score}${g.overtime ? ' in overtime' : ''}` : g.state === 'in' ? 'on now' : g.state === 'off' ? 'postponed or canceled' : g.timeSet ? day(g.date, true) : 'date not set',
  ].join(', ');
  const cls = `tm-cell${g.result ? ` is-${g.result.toLowerCase()}` : ` is-${g.state}`}`;
  const inside = (
    <>
      <span class="tm-wk">{cellWeek(g)}</span>
      {opp && <Logo src={smallLogo(opp.logo!)} abbr={g.opp} size={24} />}
      <span class="tm-opp">
        {at}
        {g.opp}
      </span>
      <span class="tm-res">{under}</span>
    </>
  );
  // The offline copy holds one week's games; the others have no page to open there.
  if (g.frozen === false) return <div class={cls} title={words}>{inside}</div>;
  return (
    <a class={cls} href={`#/g/${g.id}`} onClick={linkTo(g.id)} title={words} aria-label={words}>
      {inside}
    </a>
  );
}

function Next({ s, abbr, clinch, standings }: { s: TeamSchedule; abbr: string; clinch: Clinch | null; standings: Standings | null }) {
  const n = nextUp(s, Date.now(), clinch);
  if (n.kind === 'none') return s.games.length ? <p class="tm-none">{n.text}</p> : null;
  const { game } = n;
  const when = game.timeSet ? ` · ${day(game.date, true)}` : '';
  const title = n.kind === 'live' ? 'Playing now' : n.bye != null ? `On a bye · back in ${game.weekText}${when}` : `Next · ${game.weekText}${when}`;
  const record = (a: string) => (standings ? (placeOf(standings, a)?.row.overall ?? '') : '');
  return (
    <>
      <h2 class="sub-title">{title}</h2>
      <div inert={game.frozen === false}>
        <GameCard e={asEvent(game, abbr, record)} wide />
      </div>
    </>
  );
}

function DivisionTable({ name, rows, here }: { name: string; rows: StandRow[]; here: string }) {
  return (
    <>
      <h2 class="sub-title">{name}</h2>
      <div class="tm-div">
        <div class="tm-div-head" aria-hidden="true">
          <span />
          <span>W-L</span>
          <span>GB</span>
          <span>Div</span>
          <span>Streak</span>
        </div>
        {rows.map((r) => {
          const raw = teamByAbbr(r.abbr);
          if (!raw) return null;
          const t = soloTeam(raw);
          return (
            <a
              key={r.abbr}
              class={`tm-div-row${r.abbr === here ? ' is-here' : ''}`}
              href={teamHash(r.abbr)}
              aria-current={r.abbr === here ? 'page' : undefined}
              aria-label={`${t.name}, ${r.overall}, ${r.gamesBehind === '-' ? 'leading' : `${r.gamesBehind} games behind`}, ${r.division} in the division`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                goTeam(r.abbr, true);
              }}
            >
              <span class={`tm-div-team${fillClass(t)}`} style={teamVars(t)}>
                <Logo src={smallLogo(t.logo)} abbr={t.abbr} size={26} on={t.fill?.logo} />
                <span class="abbr">{t.abbr}</span>
                {r.clinch && <small>{r.clinch === 'division' ? 'Won' : r.clinch === 'playoffs' ? 'In' : 'Out'}</small>}
              </span>
              <b>{r.overall}</b>
              <span>{r.gamesBehind === '-' ? '–' : r.gamesBehind}</span>
              <span>{r.division || '–'}</span>
              <span>{r.streak || '–'}</span>
            </a>
          );
        })}
      </div>
    </>
  );
}

function HowTheyPlay({ team, rows, waiting, note, children }: { team: TeamInfo; rows: ReturnType<typeof seasonRows>; waiting: ComponentChildren; note: string | null; children: ComponentChildren }) {
  if (!rows.length) return <>{waiting}</>;
  const lines: Line[] = rows.map((r) => ({
    key: r.key, label: r.label, away: r.offText, home: r.defText, av: r.off, hv: r.def, win: null, bar: r.bar, am: r.offMark, hm: r.defMark,
  }));
  return (
    <>
      {children}
      <Compare g={{ away: team, home: team }} lines={lines} shown={ROWS_SHOWN} heads={['Offense', 'Defense']} tips />
      {waiting}
      <p class="sec-note">
        Regular season. Defense is what opponents do against them; green is good for this team on both sides.{note ? ` ${note}` : ''}
      </p>
    </>
  );
}

function Leaders({ groups }: { groups: LeaderGroup[] }) {
  if (!groups.length) return <p class="tm-none">ESPN lists no leaders yet.</p>;
  return (
    <dl class="tm-leaders">
      {groups.map((g) => (
        <div key={g.title} class="tm-lead-group">
          <dt>{g.title}</dt>
          {g.leaders.map((l) => (
            <dd key={l.id}>
              <span class="tm-lead-name">
                {l.name} {l.position && <small>{l.position}</small>}
              </span>
              <b>{l.value}</b>
              <span class="tm-lead-line">{l.line}</span>
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

function Dock({ children }: { children?: ComponentChildren }) {
  return (
    <div class="dock">
      <nav class="dock-row" aria-label="Team">
        <button class="dock-back" onClick={leaveTeam}>
          Back
        </button>
        <span class="dock-right">{children}</span>
      </nav>
    </div>
  );
}
