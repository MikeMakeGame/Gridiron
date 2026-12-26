// Fills the local ESPN cache (.cache/espn) with the game summaries named on the command line, politely and one at a
// time (./espn-cache: a pause between requests, a stop on 429/503). A game already cached and final costs no request.
//
//   npx tsx scripts/cache-games.ts 401872656 401872657
//
// scripts/make_fixtures.py prints this command with the games it is missing, so a fresh clone can rebuild the test
// fixtures with a dozen requests instead of a whole calibration run.
import { BatchStopped, summary } from './espn-cache';

const ids = process.argv.slice(2);
const bad = ids.filter((id) => !/^\d+$/.test(id));
if (!ids.length || bad.length) {
  console.error(bad.length ? `cache-games: not ESPN event ids: ${bad.join(' ')}` : 'cache-games: name at least one ESPN event id');
  process.exit(2);
}

let failed = 0;
for (const id of ids) {
  try {
    const s = await summary(id);
    const c = s?.header?.competitions?.[0];
    const teams = (c?.competitors ?? []).map((x: { team?: { abbreviation?: string } }) => x.team?.abbreviation ?? '?').join(' / ');
    console.log(`cached ${id}: ${teams || 'unknown teams'}, ${c?.status?.type?.state ?? 'unknown state'}`);
  } catch (e) {
    failed++;
    if (e instanceof BatchStopped) {
      console.error(`cache-games: stopped before ${id}; run again later for the rest`);
      break;
    }
    console.error(`cache-games: ${id} failed: ${e}`);
  }
}
process.exit(failed ? 1 : 0);
