// A tap on a team opens its page. Spread on any element that shows a team: `<span {...teamTap(t.abbr)}>`. It works
// inside a tile or a row that is itself tappable (the scoreboard's tiles open their game, a Story row marks its play):
// the tap on the team stays with the team, and the rest of the tile keeps its own.
import { goTeam } from '../route';
import { teamByAbbr, teamHash } from '../espn/teams';

export function teamTap(abbr: string) {
  const t = teamByAbbr(abbr);
  if (!t) return {}; // not one of the 32 (an all-star game, a slot not decided yet): nothing to open
  const open = (e: MouseEvent | KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey) window.open(teamHash(t.abbreviation), '_blank', 'noopener');
    else goTeam(t.abbreviation);
  };
  return {
    'data-team': t.abbreviation,
    role: 'link' as const,
    tabIndex: 0,
    title: `${t.displayName}: season and records`,
    onClick: open,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Enter') open(e);
    },
  };
}
