// Evidence log for a live game: polls one summary every 20 s and writes one JSON line per poll
// (what ESPN served, what the page's model made of it). Stops at the final. Usage: npx tsx scripts/live-probe.ts <eventId>
// It keeps ESPN's raw answers too, each new one as .cache/live-<eventId>/<time>.json.gz (about 50 KB each, some 30 MB for
// a whole game): live rows are rougher than a final's, and nothing else saves them. They stay out of git.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildGame } from '../src/espn/model';
import { teamNumbers } from '../src/stats/live';
import { parseRetryAfter } from '../src/hooks/poller';

const id = process.argv[2];
if (!id) throw new Error('usage: live-probe <eventId>');
const ROOT = join(import.meta.dirname, '..');
mkdirSync(join(ROOT, '.cache'), { recursive: true });
const LOG = join(ROOT, '.cache', `live-${id}.jsonl`);
const RAW = join(ROOT, '.cache', `live-${id}`);
mkdirSync(RAW, { recursive: true });
let lastBody = '';
let ep = null;
try {
  ep = JSON.parse(readFileSync(join(ROOT, 'public', 'data', 'ep_table.json'), 'utf8'));
} catch {}

for (;;) {
  const t0 = Date.now();
  let line: Record<string, unknown> = { at: new Date().toISOString() };
  let pause = 20_000;
  try {
    const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${id}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (r.status === 429 || r.status === 503) {
      // Asked to slow down: wait as long as ESPN says (5 minutes when it doesn't say, never over an hour).
      pause = Math.max(20_000, parseRetryAfter(r.headers.get('Retry-After'), Date.now()));
      throw new Error(`ESPN answered ${r.status}; next try in ${Math.round(pause / 1000)} s`);
    }
    if (!r.ok) throw new Error(`ESPN answered ${r.status}`);
    const body = await r.text();
    // Saved before anything reads it: the answer that breaks the model is the one worth having.
    if (body !== lastBody) writeFileSync(join(RAW, `${line.at}.json.gz`.replaceAll(':', '-')), gzipSync(body));
    lastBody = body;
    const s: any = JSON.parse(body);
    const g = buildGame(s, { ep });
    const st = s.header.competitions[0].status;
    line = {
      ...line,
      ms: Date.now() - t0,
      status: st.type.name,
      clock: g.clockText,
      score: `${g.away.abbr} ${g.away.score} - ${g.home.abbr} ${g.home.score}`,
      plays: g.plays.length,
      drives: g.drives.length,
      liveDrive: g.drives.find((d) => d.isLive)?.abbr ?? null,
      hasSituation: !!s.situation,
      situationKeys: s.situation ? Object.keys(s.situation) : [],
      situation: g.situation?.text ?? null,
      timeouts: g.situation ? [g.situation.awayTimeouts, g.situation.homeTimeouts] : null,
      hasCurrentDrive: !!s.drives?.current,
      wpCount: s.winprobability?.length ?? 0,
      lastPlay: g.lastPlay ? { id: g.lastPlay.id, text: g.lastPlay.text.slice(0, 120), wpHome: g.lastPlay.wpHome, epa: g.lastPlay.epa } : null,
      espnLastUpdated: s.meta?.lastUpdatedAt ?? null,
      epaEst: [teamNumbers(g, g.away).epaPerPlay, teamNumbers(g, g.home).epaPerPlay],
    };
    appendFileSync(LOG, JSON.stringify(line) + '\n');
    if (st.type.state === 'post') break;
    // Before kickoff, sleep until 10 minutes out instead of polling.
    const toKick = new Date(s.header.competitions[0].date).getTime() - Date.now() - 10 * 60_000;
    if (st.type.state === 'pre' && toKick > 0) await new Promise((r) => setTimeout(r, toKick));
  } catch (e) {
    appendFileSync(LOG, JSON.stringify({ ...line, error: String(e) }) + '\n');
  }
  await new Promise((r) => setTimeout(r, pause));
}
