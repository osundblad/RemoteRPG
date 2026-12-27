// The step-by-step guides at the root of the source (guides/), built into the guides' own chunk.
import backgroundGenerator from '../../../../../guides/background-generator.md' with {
  loader: 'text',
};
import campaignFiles from '../../../../../guides/campaign-files.md' with { loader: 'text' };
import characters from '../../../../../guides/characters.md' with { loader: 'text' };
import dice from '../../../../../guides/dice.md' with { loader: 'text' };
import drawing from '../../../../../guides/drawing.md' with { loader: 'text' };
import dysonHatching from '../../../../../guides/dyson-hatching.md' with { loader: 'text' };
import firstGame from '../../../../../guides/first-game.md' with { loader: 'text' };
import hexMapPicture from '../../../../../guides/hex-map-picture.md' with { loader: 'text' };
import hitPoints from '../../../../../guides/hit-points.md' with { loader: 'text' };
import initiative from '../../../../../guides/initiative.md' with { loader: 'text' };
import joinAndPlay from '../../../../../guides/join-and-play.md' with { loader: 'text' };
import lightAndDarkness from '../../../../../guides/light-and-darkness.md' with { loader: 'text' };
import objectGenerator from '../../../../../guides/object-generator.md' with { loader: 'text' };
import objects from '../../../../../guides/objects.md' with { loader: 'text' };
import peopleAndRoles from '../../../../../guides/people-and-roles.md' with { loader: 'text' };
import playerView from '../../../../../guides/player-view.md' with { loader: 'text' };
import randomTables from '../../../../../guides/random-tables.md' with { loader: 'text' };
import severalMaps from '../../../../../guides/several-maps.md' with { loader: 'text' };
import startAGame from '../../../../../guides/start-a-game.md' with { loader: 'text' };
import states from '../../../../../guides/states.md' with { loader: 'text' };
import travelMaps from '../../../../../guides/travel-maps.md' with { loader: 'text' };
import wallsAndFog from '../../../../../guides/walls-and-fog.md' with { loader: 'text' };
import { LinkResolver } from '../markdown-guide';

/** Who a guide is for: Game Masters, or players. */
export type GuideTrack = 'gm' | 'player';

/** What a Game Master's guide is about: its group on the guides' page. */
export type GuideGroup = 'first' | 'map' | 'play' | 'characters' | 'campaign';

/** The groups of the Game Masters' guides, in the order the guides' page shows them. */
export const GUIDE_GROUPS: readonly { id: GuideGroup; title: string }[] = [
  { id: 'first', title: 'First steps' },
  { id: 'map', title: 'Your map' },
  { id: 'play', title: 'Running the game' },
  { id: 'characters', title: 'Characters' },
  { id: 'campaign', title: 'Your campaign' },
];

/** A step-by-step guide: one topic on a page of its own. */
export interface GuideEntry {
  /** Its name in the address (`#/guide/first-game`) and its file's (`guides/first-game.md`). */
  id: string;
  /** The same as the `# Title` its file starts with. */
  title: string;
  /** The guide to follow before this one, or null for one to start with. */
  parent: string | null;
  /** Its place in the suggested order ("Step 2 of 21"), or null for one outside it (the players'). */
  order: number | null;
  track: GuideTrack;
  /** Its group on the guides' page, or null for the players' guide, which has a list of its own. */
  group: GuideGroup | null;
  markdown: string;
  /** What it gets the reader: the sentence its text starts with, after the title. */
  goal: string;
  /** What the reader can do once this one is done, when it is a milestone. */
  milestone?: string;
}

/**
 * Every guide, in the suggested order. The guides' page shows them in their groups, each guide under the one it needs
 * (Hit points under Characters). One that needs a guide of another group needs one of the first steps, as the page
 * says, so no need goes unseen.
 */
export const GUIDES: readonly GuideEntry[] = [
  guide('first', 'start-a-game', 'Start a game and invite your players', null, 1, startAGame),
  {
    ...guide('first', 'first-game', 'Tokens and a background', 'start-a-game', 2, firstGame),
    milestone: 'You can play now',
  },
  guide('map', 'drawing', 'Draw on the map', 'first-game', 3, drawing),
  guide('map', 'several-maps', 'Several maps', 'first-game', 4, severalMaps),
  guide('map', 'objects', 'Put objects on the map', 'first-game', 5, objects),
  guide('map', 'walls-and-fog', 'Walls, doors and fog of war', 'first-game', 6, wallsAndFog),
  guide('map', 'player-view', 'See what the players see', 'walls-and-fog', 7, playerView),
  guide(
    'map',
    'object-generator',
    'Make objects with the object generator',
    'objects',
    8,
    objectGenerator,
  ),
  guide(
    'map',
    'background-generator',
    'Make a background with the generator',
    'first-game',
    9,
    backgroundGenerator,
  ),
  guide('characters', 'characters', 'Characters: sheets and stats', 'first-game', 10, characters),
  guide('characters', 'hit-points', 'Hit points', 'characters', 11, hitPoints),
  guide('play', 'initiative', 'Initiative and fights', 'first-game', 12, initiative),
  guide('play', 'states', 'States', 'first-game', 13, states),
  guide('play', 'dice', 'Roll dice', 'first-game', 14, dice),
  guide('play', 'random-tables', 'Random tables', 'dice', 15, randomTables),
  guide('map', 'light-and-darkness', 'Light and darkness', 'walls-and-fog', 16, lightAndDarkness),
  guide('map', 'dyson-hatching', 'Dyson hatching', 'walls-and-fog', 17, dysonHatching),
  guide(
    'campaign',
    'people-and-roles',
    'Co-GMs, players and guests',
    'start-a-game',
    18,
    peopleAndRoles,
  ),
  guide(
    'campaign',
    'campaign-files',
    'Save and share a campaign',
    'start-a-game',
    19,
    campaignFiles,
  ),
  guide('map', 'hex-map-picture', 'Use a hex map picture', 'first-game', 20, hexMapPicture),
  guide('map', 'travel-maps', 'Travel across a land', 'first-game', 21, travelMaps),
  {
    ...guide(null, 'join-and-play', 'Join a game and play', null, null, joinAndPlay),
    track: 'player',
  },
];

function guide(
  group: GuideGroup | null,
  id: string,
  title: string,
  parent: string | null,
  order: number | null,
  markdown: string,
): GuideEntry {
  return { id, title, parent, order, track: 'gm', group, markdown, goal: goalOf(markdown) };
}

/** The first paragraph after the title, on one line. */
function goalOf(markdown: string): string {
  return (markdown.split(/\n\s*\n/)[1] ?? '').replace(/\s+/g, ' ').trim();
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

/** The guides of the group that need no other guide of it, in the suggested order: the tops of its map. */
export function topsOf(group: GuideGroup): GuideEntry[] {
  return byOrder(GUIDES.filter((g) => g.group === group && guideById(g.parent)?.group !== group));
}

/** The guide before this one in the suggested order, if any. */
export function previousOf(id: string): GuideEntry | undefined {
  return neighborOf(id, -1);
}

/** The guide after this one in the suggested order, if any. */
export function nextOf(id: string): GuideEntry | undefined {
  return neighborOf(id, 1);
}

function neighborOf(id: string, by: 1 | -1): GuideEntry | undefined {
  const order = guideById(id)?.order;
  return order ? GUIDES.find((g) => g.order === order + by) : undefined;
}

/** "Step 2 of 21": the guide's place in the suggested order, or null for one outside it. */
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
