import { Limits } from '../../core/limits';
import { IconName } from '../../ui/icons';

/** What the Limits page calls a limit. */
export interface LimitText {
  readonly name: string;
  /** What it limits, in a sentence, where the name alone does not say it. */
  readonly about?: string;
  /** Other words somebody may search for it by. */
  readonly also?: string;
}

export type LimitKey = keyof Limits;

/** The limits in the groups the page shows them in, each group's in the order they are shown. */
export const LIMIT_GROUPS: readonly {
  readonly name: string;
  readonly icon: IconName;
  readonly limits: Readonly<Partial<Record<LimitKey, LimitText>>>;
}[] = [
  {
    name: 'Names and texts',
    icon: 'text',
    limits: {
      displayNameLength: {
        name: "A person's name",
        about: 'The name of a user, or of a guest in a campaign.',
        also: 'player display nickname',
      },
      campaignNameLength: { name: "A campaign's name" },
      mapNameLength: { name: "A map's name" },
      tokenNameLength: { name: "A token's name", also: 'PC NPC character label' },
      objectNameLength: { name: "An object's name" },
      floorNameLength: { name: "A floor's name" },
      partyNameLength: { name: "The party's name on a travel map" },
      titleLength: {
        name: 'A title',
        about:
          "A note's or a handout's title, and the name of a clock or of a site on a travel map.",
      },
      descriptionLength: { name: 'A description', about: 'Of a token, a creature or an object.' },
      noteTextLength: {
        name: "A note's or a handout's text",
        about: "Each of its two texts: for the players, and for the GM. A travel map's sites too.",
      },
      sessionNoteLength: {
        name: "A planned session's note",
        also: 'schedule calendar',
      },
      diceLength: { name: 'A roll as it is typed', about: 'Such as 3D6+2.', also: 'dice' },
      creatureNameLength: { name: "A creature's name" },
      creatureFormLength: { name: "A creature's form", also: 'yaml text monster' },
      tableNameLength: {
        name: "A random table's name",
        about: 'Of a table project, a table or a form.',
        also: 'generator',
      },
      projectDescriptionLength: { name: "A table project's description", also: 'generator' },
      pictureNameLength: { name: "A picture's name", also: 'image' },
      labelLength: { name: "A label's name", about: 'In the image library.' },
    },
  },
  {
    name: 'In a campaign',
    icon: 'people',
    limits: {
      membersPerCampaign: {
        name: 'People in a campaign',
        about: 'The GMs count too.',
        also: 'players members participants guests join',
      },
      mapsPerCampaign: { name: 'Maps in a campaign' },
      handoutsPerCampaign: { name: 'Handouts in a campaign' },
      clocksPerCampaign: { name: 'Clocks in a campaign' },
      creaturesPerCampaign: { name: 'Creatures in a campaign', also: 'monsters' },
    },
  },
  {
    name: 'Random tables',
    icon: 'random-tables',
    limits: {
      projectsPerUser: { name: 'Table projects for each user', also: 'generator' },
      tablesPerProject: { name: 'Tables in a project', also: 'generator' },
      formsPerProject: {
        name: 'Forms in a project',
        about: 'Hit location tables count too.',
        also: 'generator',
      },
      projectBytes: {
        name: "A project's tables and forms together",
        about: 'The size of their texts.',
        also: 'size upload generator',
      },
      campaignTableBytes: {
        name: "Tables of a campaign's projects together",
        about:
          'The size of their texts, without the forms; short rows count for more. Above it, sheets show – for the values that roll a table, also in campaigns there already are. A project whose tables are larger cannot be rolled on.',
        also: 'size derived values linked generator memory',
      },
      tableRows: {
        name: "A random table's rows",
        about: 'With those of its sub-tables.',
        also: 'generator entries',
      },
    },
  },
  {
    name: 'On a map',
    icon: 'map',
    limits: {
      mapSquares: {
        name: "A map's width and height",
        about: 'In squares, each way.',
        also: 'size',
      },
      travelMapHexes: {
        name: "A travel map's width and height",
        about: 'In hexes, each way.',
        also: 'size hexagons land',
      },
      tokensPerMap: { name: 'Tokens on a map', also: 'PC NPC' },
      tokensPerPlayer: { name: "A player's own tokens on a map" },
      objectsPerMap: { name: 'Objects on a map' },
      lightsPerMap: {
        name: 'Lights on a map',
        about: 'The tokens and objects with a light, lit or not.',
        also: 'lamps torches',
      },
      darknessPerMap: { name: 'Areas of darkness on a map', also: 'dark objects' },
      lightsTimesDarkness: {
        name: 'Lights times darkness on a map',
        about:
          'The number of lights multiplied by the number of areas of darkness. ' +
          'At 1,000, a map with 100 lights can have 10 areas.',
        also: 'lamps torches slow',
      },
      wallsPerMap: { name: 'Walls on a map', about: 'Doors and windows count too.' },
      floorsPerMap: { name: 'Floors on a map' },
      notesPerMap: { name: 'Notes on a map' },
      sitesPerMap: { name: 'Sites on a travel map', also: 'towns places land' },
      drawingsPerMap: { name: 'Drawings on a map', also: 'strokes pen' },
      playerDrawingsPerMap: {
        name: "The players' drawings on a map",
        about: 'Those of all players together.',
        also: 'strokes pen',
      },
    },
  },
  {
    name: 'Image library',
    icon: 'image',
    limits: {
      labelsInLibrary: { name: 'Labels in the library' },
      libraryPicturesPerChange: {
        name: 'Pictures changed at once',
        about: 'Labeled, moved to the trash, put back or deleted.',
      },
      libraryPicturesPerDownload: { name: 'Pictures downloaded at once', also: 'zip' },
    },
  },
  {
    name: 'Files',
    icon: 'import',
    limits: {
      uploadBytes: {
        name: 'Any file uploaded',
        about: 'Campaign and map files may be larger, up to the most allowed.',
        also: 'size upload zip',
      },
      libraryPictureBytes: { name: 'A picture for the image library', also: 'size upload' },
      playerPictureBytes: { name: 'A picture a player uploads', also: 'size upload' },
    },
  },
];

/** What each limit is called. */
export const LIMIT_TEXTS = Object.assign({}, ...LIMIT_GROUPS.map((g) => g.limits)) as Readonly<
  Record<LimitKey, LimitText>
>;

/** Limits that another keeps from mattering above it: a picture is a file, a player's token a token on the map. */
export const WITHIN: Readonly<Partial<Record<LimitKey, LimitKey>>> = {
  libraryPictureBytes: 'uploadBytes',
  playerPictureBytes: 'uploadBytes',
  tokensPerPlayer: 'tokensPerMap',
  darknessPerMap: 'objectsPerMap',
  playerDrawingsPerMap: 'drawingsPerMap',
};

/** What a limit is counted in, after its number; nothing for a number of things, which its name tells. */
export function unitOf(key: LimitKey): '' | 'characters' | 'MB' {
  return key.endsWith('Bytes') ? 'MB' : key.endsWith('Length') ? 'characters' : '';
}

/** Whether the limit is found by {@code query}: each of its words is in the name, the explanation or the key. */
export function limitFound(key: LimitKey, query: string): boolean {
  const { name, about, also } = LIMIT_TEXTS[key];
  const text = `${name} ${about ?? ''} ${also ?? ''} ${key}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
