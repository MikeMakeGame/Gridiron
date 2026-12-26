// The app's glyphs: inline SVG in currentColor, so they take the text colour and look the same on every phone
// (emoji differ by OS). Each draws on a 16 x 16 grid.
import type { JSX } from 'preact';

export type IconName = 'clock' | 'ball' | 'turnover' | 'flag' | 'goalpost' | 'play' | 'bolt' | 'sack' | 'zone' | 'stop' | 'field' | 'chart' | 'star' | 'bars' | 'jersey' | 'play-back' | 'play-on';

const PATHS: Record<IconName, JSX.Element> = {
  clock: (
    <>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5" />
      <path d="M8 4.5V8l2.5 1.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </>
  ),
  // A football seen from the side, laces up.
  ball: (
    <>
      <path d="M2.2 8C3.6 4.6 6 3.2 8 3.2s4.4 1.4 5.8 4.8C12.4 11.4 10 12.8 8 12.8S3.6 11.4 2.2 8Z" fill="currentColor" />
      <path d="M6 8h4M6.8 7v2M8 7v2M9.2 7v2" stroke="var(--icon-cut, #000)" stroke-width=".9" stroke-linecap="round" opacity=".7" />
    </>
  ),
  // Two arrows trading places: the ball changed hands.
  turnover: (
    <path
      d="M3 5.5h8.5M9 3l2.5 2.5L9 8M13 10.5H4.5M7 8l-2.5 2.5L7 13"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  ),
  flag: (
    <>
      <path d="M4 14V2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      <path d="M4.6 3h7.4l-1.8 2.75L12 8.5H4.6Z" fill="currentColor" />
    </>
  ),
  goalpost: (
    <path d="M8 14V8.5M3.5 8.5h9M3.5 8.5V2.5M12.5 8.5V2.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
  ),
  play: (
    <>
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path d="M6.4 5.1v5.8L11 8Z" fill="var(--icon-cut, #000)" />
    </>
  ),
  bolt: <path d="M9.2 1.8 4 9h3.4l-.9 5.2L12 7H8.5Z" fill="currentColor" />,
  sack: (
    <>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5" />
      <path d="M5 8h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </>
  ),
  zone: (
    <>
      <rect x="2.25" y="3.25" width="11.5" height="9.5" fill="none" stroke="currentColor" stroke-width="1.5" />
      <rect x="9" y="3.25" width="4.75" height="9.5" fill="currentColor" />
    </>
  ),
  stop: (
    <>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5" />
      <path d="M3.6 12.4 12.4 3.6" stroke="currentColor" stroke-width="1.5" />
    </>
  ),
  // One play back, one play on: an arrow that stops at a wall.
  'play-back': <path d="M13 2.6v10.8L5.4 8ZM2.4 2.6h2.2v10.8H2.4Z" fill="currentColor" />,
  'play-on': <path d="M3 2.6v10.8L10.6 8ZM11.4 2.6h2.2v10.8h-2.2Z" fill="currentColor" />,
  // The game page's five tabs: the field from above, the win-probability line, a star, two sides' bars, a jersey.
  field: (
    <>
      <rect x="1.5" y="3.5" width="13" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.4" />
      <path d="M4.6 3.5v9M8 3.5v9M11.4 3.5v9" stroke="currentColor" stroke-width="1.2" />
    </>
  ),
  chart: (
    <>
      <path d="M1.8 11.2 4.9 7.4l2.6 2.4 3-5.2 3.4 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="10.5" cy="4.5" r="1.9" fill="currentColor" />
    </>
  ),
  star: <path d="m8 1.9 1.9 3.9 4.2.6-3 3 .7 4.2L8 11.6l-3.8 2 .7-4.2-3-3 4.2-.6Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />,
  bars: <path d="M7 4.2H3.6M9 4.2h4.6M7 8H1.8M9 8h2.8M7 11.8H4.8M9 11.8h5.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />,
  jersey: (
    <path
      d="M5.6 2.4 1.8 4.6l1.3 3.2 1.7-.6v6.4h6.4V7.2l1.7.6 1.3-3.2-3.8-2.2C9.9 3.9 6.1 3.9 5.6 2.4Z"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linejoin="round"
    />
  ),
};

export function Icon({ name, size = 16, class: cls, label }: { name: IconName; size?: number; class?: string; label?: string }) {
  return (
    <svg
      class={`icon icon-${name}${cls ? ` ${cls}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
    >
      {PATHS[name]}
    </svg>
  );
}
