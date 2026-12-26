// The live numbers: the stats that say how a team is actually playing, not just yards, in the same head-to-head
// shape as the team stats. The first four show; the rest sit behind "more". Every stat name explains itself on a tap.
// In a replay they are the whole tab, since only they stop where it is: all of them show, and the punts join them.
import { useEffect, useState } from 'preact/hooks';
import { getCalibration, type Calibration } from '../espn/api';
import type { Game } from '../espn/model';
import { teamNumbers, type TeamNumbers } from '../stats/live';
import { puntAvg, puntsOf } from '../stats/punts';
import { num, pct, signed, yardText } from '../format';
import { Compare, type AvgCtx, type Line } from './TeamStats';
import { vsAverage, type StatKey } from '../stats/baselines';

type Better = 'high' | 'low' | 'none';

interface Row {
  term: string;
  a: string;
  h: string;
  av: number | null;
  hv: number | null;
  better: Better;
}

// Rows whose numbers aren't sizes: a bar would say more than the number does.
const NO_BAR = new Set(['EPA / play', 'Early-down pass rate', 'Avg drive start', 'Avg 3rd-down distance', 'Turnovers (win % given away)']);

// The rows that have a league average.
const STAT: Record<string, StatKey> = {
  'Success rate': 'successRate',
  'EPA / play': 'epaPerPlay',
  'Explosive plays': 'explosives',
  'Points / drive': 'pointsPerDrive',
  'Early-down pass rate': 'earlyDownPassRate',
  'Avg 3rd-down distance': 'avgThirdDistance',
  'Avg drive start': 'avgStart',
};

/** `opens`: whether the column heads open their team's page (not in a replay: the page lists this game's result). */
export function Numbers({ g, epReady, avg, opens }: { g: Game; epReady: boolean; avg?: AvgCtx; opens: boolean }) {
  const [cal, setCal] = useState<Calibration | null>(null);
  useEffect(() => {
    if (epReady) getCalibration().then(setCal);
  }, [epReady]);
  const A = teamNumbers(g, g.away);
  const H = teamNumbers(g, g.home);
  if (!A.plays && !H.plays) return <p class="empty">Numbers appear after the first snap.</p>;

  const rows: Row[] = [
    row('Success rate', A, H, (t) => t.successRate, pct, 'high'),
    ...(epReady ? [row('EPA / play', A, H, (t) => t.epaPerPlay, (x) => signed(x, 2), 'high')] : []),
    row('Explosive plays', A, H, (t) => t.explosives, (x) => (x == null ? '–' : String(x)), 'high'),
    row('Points / drive', A, H, (t) => (t.drives ? t.pointsPerDrive : null), (x) => num(x, 2), 'high'),
    row('Early-down pass rate', A, H, (t) => t.earlyDownPassRate, pct, 'none'),
    row('Avg 3rd-down distance', A, H, (t) => (t.thirdDowns ? t.avgThirdDistance : null), (x) => num(x, 1), 'low'),
    {
      ...row('Turnovers (win % given away)', A, H, (t) => t.turnoverWpCost, () => '', 'low'),
      a: A.turnovers ? `${A.turnovers} · ${pct(A.turnoverWpCost)}` : '0',
      h: H.turnovers ? `${H.turnovers} · ${pct(H.turnoverWpCost)}` : '0',
    },
    row('Avg drive start', A, H, (t) => t.avgStart, (x) => (x == null ? '–' : yardText(x)), 'high'),
  ];
  const mark = (term: string, v: number | null) => (avg && STAT[term] ? vsAverage(avg.base, avg.id, 'team', STAT[term], v, avg.final) : null);
  const lines: Line[] = rows.map((r) => ({
    key: r.term,
    label: r.term,
    away: r.a,
    home: r.h,
    av: r.av,
    hv: r.hv,
    win: winner(r),
    bar: r.av != null && r.hv != null && !NO_BAR.has(r.term),
    est: r.term === 'EPA / play',
    am: mark(r.term, r.av),
    hm: mark(r.term, r.hv),
  }));
  if (g.truncated) lines.push(puntsLine(g));
  return (
    <>
      <Compare g={g} lines={lines} shown={g.truncated ? lines.length : 4} heads={opens ? undefined : [g.away.abbr, g.home.abbr]} tips />
      {epReady && cal && (
        <p class="sec-note">
          EPA is estimated live. Checked on {cal.games} games: within {cal.mae.toFixed(2)} of nflverse's by the final{halftime(cal)}.
        </p>
      )}
    </>
  );
}

function puntsLine(g: Game): Line {
  const [a, h] = [puntsOf(g, g.away.id), puntsOf(g, g.home.id)];
  return { key: 'punts', label: 'Punts', away: String(a.n), home: String(h.n), av: a.n, hv: h.n, win: null, bar: true, asub: puntAvg(a), hsub: puntAvg(h) };
}

function halftime(c: Calibration): string {
  const h = c.byCut?.find((x) => x.cut === 'Q2');
  return h ? `, ${h.mae.toFixed(2)} at halftime` : '';
}

function row(term: string, A: TeamNumbers, H: TeamNumbers, f: (t: TeamNumbers) => number | null, fmt: (x: number | null) => string, better: Better): Row {
  const av = f(A);
  const hv = f(H);
  return { term, a: fmt(av), h: fmt(hv), av, hv, better };
}

function winner(r: Row): 'a' | 'h' | null {
  if (r.better === 'none' || r.av == null || r.hv == null || r.av === r.hv) return null;
  const aWins = r.better === 'high' ? r.av > r.hv : r.av < r.hv;
  return aWins ? 'a' : 'h';
}
