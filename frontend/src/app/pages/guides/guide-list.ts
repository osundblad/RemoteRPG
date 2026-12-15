// The step-by-step guides at the root of the source (guides/), built into the guides' own chunk.
import drawing from '../../../../../guides/drawing.md' with { loader: 'text' };
import dysonHatching from '../../../../../guides/dyson-hatching.md' with { loader: 'text' };
import firstGame from '../../../../../guides/first-game.md' with { loader: 'text' };
import hexMapPicture from '../../../../../guides/hex-map-picture.md' with { loader: 'text' };
import startAGame from '../../../../../guides/start-a-game.md' with { loader: 'text' };
import { LinkResolver } from '../markdown-guide';

/** Who a guide is for: Game Masters, or players. */
export type GuideTrack = 'gm' | 'player';

/** A step-by-step guide: one topic on a page of its own, written or still to come. */
export interface GuideEntry {
  /** Its name in the address (`#/guide/first-game`) and its file's (`guides/first-game.md`). */
  id: string;
  /** The same as the `# Title` its file starts with. */
  title: string;
  /** The guide to follow before this one, or null for one to start with. */
  parent: string | null;
  /** Its place in the suggested order ("Step 2 of 18"), or null for one outside it (the players'). */
  order: number | null;
  track: GuideTrack;
  /** Its text, or null while it is still to come. */
  markdown: string | null;
  /** What the reader can do once this one is done, when it is a milestone. */
  milestone?: string;
}

/**
 * Every guide, written or planned, in the suggested order. The map on the guides' page is drawn from their parents:
 * a guide sits under the one it needs (Hit points and Initiative under Characters).
 */
export const GUIDES: readonly GuideEntry[] = [
  guide('start-a-game', 'Start a game and invite your players', null, 1, startAGame),
  {
    ...guide('first-game', 'Tokens and a background', 'start-a-game', 2, firstGame),
    milestone: 'You can play now',
  },
  guide('drawing', 'Draw on the map', 'first-game', 3, drawing),
  guide('objects', 'Put objects on the map', 'first-game', 4),
  guide('walls-and-fog', 'Walls, doors and fog of war', 'first-game', 5),
  guide('object-generator', 'Make objects with the object generator', 'objects', 6),
  guide('background-generator', 'Make a background with the generator', 'first-game', 7),
  guide('characters', 'Characters: sheets and stats', 'first-game', 8),
  guide('hit-points', 'Hit points', 'characters', 9),
  guide('initiative', 'Initiative and fights', 'characters', 10),
  guide('states', 'States', 'first-game', 11),
  guide('dice-and-tables', 'Dice and random tables', 'first-game', 12),
  guide('light-and-darkness', 'Light and darkness', 'walls-and-fog', 13),
  guide('several-maps', 'Several maps', 'first-game', 14),
  guide('player-view', 'See what the players see', 'walls-and-fog', 15),
  guide('dyson-hatching', 'Dyson hatching', 'walls-and-fog', 16, dysonHatching),
  guide('people-and-roles', 'Co-GMs, players and guests', 'start-a-game', 17),
  guide('campaign-files', 'Save and share a campaign', 'start-a-game', 18),
  guide('hex-map-picture', 'Use a hex map picture', 'first-game', 19, hexMapPicture),
  { ...guide('join-and-play', 'Join a game and play', null, null), track: 'player' },
];

function guide(
  id: string,
  title: string,
  parent: string | null,
  order: number | null,
  markdown: string | null = null,
): GuideEntry {
  return { id, title, parent, order, track: 'gm', markdown };
}

/** The address of a guide's page. */
export function guideHref(id: string): string {
  return `#/guide/${id}`;
}

/** The guide with the id, if there is one. */
export function guideById(id: string | null | undefined): GuideEntry | undefined {
  return GUIDES.find((g) => g.id === id);
}

/** The guides that need this one (or, for null, the ones to start with), in the suggested order. */
export function childrenOf(id: string | null, track: GuideTrack = 'gm'): GuideEntry[] {
  return byOrder(GUIDES.filter((g) => g.parent === id && (id !== null || g.track === track)));
}

/** The guides in the suggested order that are written. */
function writtenInOrder(): GuideEntry[] {
  return byOrder(GUIDES.filter((g) => g.order !== null && g.markdown !== null));
}

/** The written guide before this one in the suggested order, if any. */
export function previousOf(id: string): GuideEntry | undefined {
  const written = writtenInOrder();
  const index = written.findIndex((g) => g.id === id);
  return index > 0 ? written[index - 1] : undefined;
}

/** The written guide after this one in the suggested order, if any. */
export function nextOf(id: string): GuideEntry | undefined {
  const written = writtenInOrder();
  const index = written.findIndex((g) => g.id === id);
  return index >= 0 ? written[index + 1] : undefined;
}

/** "Step 2 of 18": the guide's place in the suggested order, or null for one outside it. */
export function stepOf(id: string): string | null {
  const order = guideById(id)?.order;
  const steps = GUIDES.filter((g) => g.order !== null).length;
  return order ? `Step ${order} of ${steps}` : null;
}

function byOrder(guides: GuideEntry[]): GuideEntry[] {
  return [...guides].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
}

/**
 * Where a guide's links lead in the app: to a section of the help (`../USAGE.md#maps` to `#/help#maps`) or to another
 * guide (`drawing.md` to `#/guide/drawing`), as they are written so that they work on GitHub too.
 */
export const guideLink: LinkResolver = (href) => {
  const help = /^\.\.\/USAGE\.md(?:#(.+))?$/.exec(href);
  if (help) {
    return help[1] ? `#/help#${help[1]}` : '#/help';
  }
  const other = /^([a-z0-9-]+)\.md$/.exec(href);
  return other ? guideHref(other[1]) : null;
};
