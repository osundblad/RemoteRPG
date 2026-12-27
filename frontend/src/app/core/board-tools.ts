import type { IconName } from '../ui/icons';
import type { MapState, SessionSettings } from './models';

/**
 * A section of the board a campaign may go without ("Tools on the board"). Each campaign has its own set, which its
 * GMs change on the board or the Campaign page; a new one starts with its creator's defaults (see ToolDefaults). Play,
 * Map, PCs/NPCs and Dice are always there, so they are none of these.
 */
export type BoardTool =
  'DRAW' | 'WALLS' | 'FLOORS' | 'NOTES' | 'HANDOUTS' | 'CLOCKS' | 'SHEET' | 'OBJECTS' | 'TRAVEL';

/** Every tool, in the order they are listed. */
export const ALL_TOOLS: readonly BoardTool[] = [
  'DRAW',
  'WALLS',
  'FLOORS',
  'NOTES',
  'HANDOUTS',
  'CLOCKS',
  'SHEET',
  'OBJECTS',
  'TRAVEL',
];

/**
 * What a campaign has whose tools are not said (by an older server, or before the board loaded): every tool but travel
 * maps, which are in beta and only there once turned on. As the server's.
 */
export const TOOLS_WHEN_UNSAID: readonly BoardTool[] = ALL_TOOLS.filter((t) => t !== 'TRAVEL');

/** What a new campaign starts with while its creator has chosen no defaults of their own. */
export const FIRST_DEFAULTS: readonly BoardTool[] = ['DRAW'];

/** Which panel's icons a tool's section is among. */
export type ToolSide = 'left' | 'right';

/** How a tool is shown: its section's name and icon, what it is for, and the panel it is in. */
export interface ToolInfo {
  label: string;
  icon: IconName;
  purpose: string;
  side: ToolSide;
}

/** How each tool is shown, in the "+" menus and the checklists. */
export const TOOL_INFO: Record<BoardTool, ToolInfo> = {
  DRAW: {
    label: 'Draw',
    icon: 'draw',
    purpose: 'Pens, lines and shapes on the map, for you and players you let draw.',
    side: 'left',
  },
  WALLS: {
    label: 'Walls',
    icon: 'walls',
    purpose: 'Walls, doors and windows that block what the PCs see under fog of war.',
    side: 'left',
  },
  FLOORS: {
    label: 'Floors',
    icon: 'floor-tiles',
    purpose: 'Floors laid on the map, for rooms and buildings.',
    side: 'left',
  },
  NOTES: {
    label: 'Notes',
    icon: 'note',
    purpose: 'Notes on the map, kept to yourself or revealed to the players.',
    side: 'left',
  },
  HANDOUTS: {
    label: 'Handouts',
    icon: 'handout',
    purpose: 'Texts and pictures you hand out to the players.',
    side: 'left',
  },
  CLOCKS: {
    label: 'Clocks',
    icon: 'clocks',
    purpose: 'Clocks that fill as time runs out or progress is made.',
    side: 'left',
  },
  SHEET: {
    label: 'Sheet',
    icon: 'sheet',
    purpose: 'Character sheets for PCs and NPCs, with rolls from their stats and skills.',
    side: 'left',
  },
  OBJECTS: {
    label: 'Objects',
    icon: 'objects',
    purpose: 'Furniture, chests and other things to put on the map.',
    side: 'right',
  },
  TRAVEL: {
    label: 'Travel maps (beta)',
    icon: 'hex-flat',
    purpose:
      'Lands of hexes that the whole party travels over as one. Make one with the + beside the map tabs.',
    side: 'left',
  },
};

/** The tools a campaign has. */
export function campaignTools(
  settings: Pick<SessionSettings, 'tools'> | null | undefined,
): readonly BoardTool[] {
  return settings?.tools ?? TOOLS_WHEN_UNSAID;
}

/** Whether a campaign has the tool. */
export function hasTool(
  settings: Pick<SessionSettings, 'tools'> | null | undefined,
  tool: BoardTool,
): boolean {
  return campaignTools(settings).includes(tool);
}

/** The tools of these, in their listed order, without repeats and without names of no tool. */
export function inToolOrder(tools: Iterable<string>): BoardTool[] {
  const given = new Set<string>(tools);
  return ALL_TOOLS.filter((tool) => given.has(tool));
}

/** The tools' names in words, in their listed order: "Draw, Walls and Sheet"; "no tools" for none. */
export function toolNames(tools: Iterable<BoardTool>): string {
  const labels = inToolOrder(tools).map((tool) => TOOL_INFO[tool].label);
  if (!labels.length) {
    return 'no tools';
  }
  return labels.length === 1
    ? labels[0]
    : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/**
 * The tools a map's content needs, for a map imported from a file: Walls for walls, doors and windows, Floors, Notes and
 * Objects for theirs, Travel maps for a land. As the server does for a campaign made from a file.
 */
export function mapContentTools(
  map: Pick<MapState, 'walls' | 'notes' | 'objects'> & {
    floors?: readonly unknown[];
    travel?: unknown;
  },
): BoardTool[] {
  const tools: BoardTool[] = [];
  if (map.walls.length) {
    tools.push('WALLS');
  }
  if (map.floors?.length) {
    tools.push('FLOORS');
  }
  if (map.notes.length) {
    tools.push('NOTES');
  }
  if (map.objects.length) {
    tools.push('OBJECTS');
  }
  if (map.travel) {
    tools.push('TRAVEL');
  }
  return tools;
}
