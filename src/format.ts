import type { TeamInfo } from './espn/model';
import { lineChroma, shownColor as shown, type LineLift, type Look, type TeamFill } from './espn/colors';

export const pct = (x: number | null | undefined, digits = 0) => (x == null ? '–' : `${(x * 100).toFixed(digits)}%`);
export const num = (x: number | null | undefined, digits = 1) => (x == null ? '–' : x.toFixed(digits));
/** "+1.8", "−0.4", and no sign on what rounds to nothing ("0.00", never "−0.00"). */
export const signed = (x: number | null | undefined, digits = 2) => {
  if (x == null) return '–';
  const n = Math.abs(x).toFixed(digits);
  return `${Number(n) === 0 ? '' : x > 0 ? '+' : '−'}${n}`;
};

/** Every mark on a chart asks for its team's variables on every drag, so each colour's chroma is worked out once. */
const chromas = new Map<string, number | null>();
function chromaOf(hex: string, look: Look, l: number | undefined): number | null {
  const k = `${hex}:${look}:${l ?? ''}`;
  if (!chromas.has(k)) chromas.set(k, lineChroma(hex, look, l));
  return chromas.get(k)!;
}

/**
 * A team's colours as CSS custom properties: `--tc` / `--tc2` for accents (lifted per look in styles.css); when its
 * lines would read as the other team's, `--ta-ln` / `--ta-ld` (the lightness its lines take on night and day); when
 * the lift would show them in another hue, `--ta-cn` / `--ta-cd` (the chroma they take instead); and, when ESPN gave
 * the team a colour, its fill: `--fill`, `--on-fill` (text, picked by contrast) and `--fill2` (the stripe). Every
 * colour decision is in ./espn/colors (`pairHome`, `lineChroma`).
 */
export function teamVars(t: Pick<TeamInfo, 'color' | 'color2'> & { fill?: TeamFill | null; lift?: LineLift | null }): Record<string, string> {
  const v: Record<string, string> = { '--tc': shown(t), '--tc2': t.color2 };
  if (t.lift) {
    v['--ta-ln'] = t.lift.night.toFixed(3);
    v['--ta-ld'] = t.lift.day.toFixed(3);
  }
  const night = chromaOf(shown(t), 'night', t.lift?.night);
  const day = chromaOf(shown(t), 'day', t.lift?.day);
  if (night != null) v['--ta-cn'] = night.toFixed(3);
  if (day != null) v['--ta-cd'] = day.toFixed(3);
  if (t.fill) {
    v['--fill'] = t.fill.bg;
    v['--on-fill'] = t.fill.fg;
    v['--fill2'] = t.fill.accent;
  }
  return v;
}

/** ' has-fill' for an element that wears the team's fill (styles.css keys every fill rule on it), else ''. */
export const fillClass = (t: { fill?: TeamFill | null }): string => (t.fill ? ` has-fill${t.fill.divider ? ' is-split' : ''}` : '');

// ESPN's dark-background logo set (navy and black marks vanish on this page otherwise), resized by ESPN's image
// combiner instead of the 500px PNG; the snapshot bundles its own copies.
export function smallLogo(url: string, px = 64): string {
  const m = url.match(/^https:\/\/a\.espncdn\.com\/i\/teamlogos\/nfl\/500(?:-dark)?\/(?:scoreboard\/)?([a-z]+\.png)$/);
  if (!m) return url;
  if (import.meta.env.MODE === 'snapshot') return `./logos/${m[1]}`;
  return `https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/500-dark/${m[1]}&w=${px}&h=${px}`;
}

/** ESPN's play text with the parts a list can spare left out: the formation (a direct snap included), who snapped and
 *  held a kick, who reported as eligible, and an extra point that was good (a miss is an event of its own). The full
 *  text shows once the play is picked. A live game's newest play starts with a space until ESPN goes over it. */
export function shortPlay(text: string): string {
  return text
    .replace(/^\s*(?:\([^)]*\b(?:Shotgun|No Huddle|formation)\b[^)]*\)\s*|[\w.'-]+(?:,? (?:and )?[\w.'-]+)* reported in as eligible\.\s*|Direct snap to \S+\s+)*/i, '')
    .replace(/, Center-[\w.'-]*[\w'-](?:, Holder-[\w.'-]*[\w'-])?/g, '')
    .replace(/\s+[\w.'-]+ extra point is GOOD\.?/i, '');
}

export function yardText(pos: number): string {
  const p = Math.round(pos);
  if (p === 50) return 'the 50';
  return p < 50 ? `own ${p}` : `opp ${100 - p}`;
}

/** "Sun 10:00 AM". `timeValid`: false when ESPN marks the time as not set; its date is then a placeholder, the day
 *  included, so neither is shown. */
export function kickoffText(iso: string, timeValid = true): string {
  if (!timeValid) return 'Time not set';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

/** The time alone, "10:00 AM", for a tile under a heading that already names the day. */
export function kickoffClock(iso: string, timeValid = true): string {
  return timeValid ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : kickoffText(iso, false);
}

/** The day a game kicks off, as a heading: "Today", "Tomorrow" or "Sunday", then the date. Local time. */
export function dayTitle(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day =
    d.toDateString() === now.toDateString()
      ? 'Today'
      : d.toDateString() === tomorrow.toDateString()
        ? 'Tomorrow'
        : d.toLocaleDateString(undefined, { weekday: 'long' });
  return `${day} · ${date}`;
}

// Win probability for a team, never "100%" or "0%" while the game is still going.
export function wpText(x: number, final = false): string {
  if (!final) {
    if (x > 0.995) return '>99%';
    if (x < 0.005) return '<1%';
  }
  return `${Math.round(x * 100)}%`;
}

/** An age, short: "45s", "3m", "2h". */
export function ageText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`;
}

/** A clip's length as m:ss, rounded to the second first so 59.6 s reads "1:00", never "0:60". */
export function lengthText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function agoText(ms: number): string {
  return `${ageText(ms)} ago`;
}
