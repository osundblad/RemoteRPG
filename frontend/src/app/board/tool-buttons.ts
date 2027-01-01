import { TokenSnap } from '../core/models';
import { IconName } from '../ui/icons';
import { SegmentOption } from '../ui/segmented-control';
import { isDoorTool } from './pixi/tools';
import { catchesWallEnds, ctrlSnapTarget, snapsToGridByDefault, Tool } from './pixi-board';

/**
 * The board's tools as the toolbar offers them: each tool's button (its label, icon, title and the few words of how to
 * use it) by section, the GM's choices of where tokens go, and how a tool is shown outside the toolbar (the header's
 * tool, the eraser a held key swaps to).
 */

/** A button that picks a board tool. */
export interface ToolButton<T extends string = Tool> {
  tool: T;
  label: string;
  icon: IconName;
  title: string;
  /** How to use the tool, in a few words, shown under the tool row while it is picked. */
  hint: string;
}

/** The modifier keys of a line, wall or door tool, in parentheses, worded from the board's own snapping rules. */
export function modifierHint(tool: Tool, plural: string): string {
  const angle = `horizontal, vertical and 45° ${plural}`;
  const ctrl = `Ctrl to snap to the end of a ${ctrlSnapTarget(tool)}`;
  const where = isDoorTool(tool)
    ? 'on the end of a wall nearby, or anywhere along one drawn freehand'
    : 'on the end of a wall nearby';
  const catches = catchesWallEnds(tool) ? `an end catches ${where}; ` : '';
  return snapsToGridByDefault(tool)
    ? `(${catches}hold Alt for free placement, Alt and Shift for free ${angle}, ${ctrl})`
    : `(hold Alt to snap to the grid, Shift for ${angle}, ${ctrl})`;
}

/** The tools that draw; the erasers are added after them. */
export const DRAW_BUTTONS: readonly ToolButton[] = [
  {
    tool: 'pen',
    label: 'Draw',
    icon: 'draw',
    title: 'Draw freehand on the board',
    hint: 'drag on the board to draw freehand.',
  },
  {
    tool: 'line',
    label: 'Line',
    icon: 'line',
    title: `Straight lines: click to drop connected segments; press Escape or your end-line key (Space by default) to finish ${modifierHint('line', 'lines')}`,
    hint: 'click to drop connected segments; Escape ends the line.',
  },
  {
    tool: 'grid-line',
    label: 'Grid line',
    icon: 'grid-line',
    title: `Grid lines: click to drop connected straight segments that snap to the grid like walls; press Escape or your end-line key (Space by default) to finish ${modifierHint('grid-line', 'lines')}`,
    hint: 'like Line, with the ends snapped to the grid.',
  },
];

/** The draw section's tools: those that draw, then the erasers, which tell a player they erase players' drawings. */
/** Selecting drawings made, to change them; first in the Draw section. A player's: only drawings made by players. */
export function lineSelectButton(isGm: boolean): ToolButton {
  const which = isGm ? 'a drawing' : "a player's drawing";
  return {
    tool: 'line-select',
    label: 'Select lines',
    icon: 'line-select',
    title: `Select lines: click ${which} to select it, Ctrl+click (Cmd+click on a Mac) to add or take away more, or drag a box to select all it touches (Ctrl/Cmd+drag to add them); drag a selected one to move them all (by half squares; hold Alt to move freely); turn them with your turn keys (Q and E by default, 15°; with Shift a quarter turn); copy them with Ctrl+C and paste copies at the pointer with Ctrl+V; pick a color or width below to change them, or press Delete to remove them (Ctrl+Z undoes each)`,
    hint: 'click lines or drag a box (Ctrl/Cmd adds); drag them to move; pick their look, or press Delete.',
  };
}

export function drawButtonsFor(isGm: boolean): readonly ToolButton[] {
  return [
    lineSelectButton(isGm),
    ...DRAW_BUTTONS,
    {
      tool: 'eraser',
      label: 'Erase drawings',
      icon: 'eraser',
      title:
        (isGm ? 'Click a drawing to erase it' : 'Click a drawing made by a player to erase it') +
        '; hold Shift for Erase parts. While drawing, hold your end-line key (Space by default) to erase until you let go, with or without Shift',
      hint: isGm
        ? 'click a drawing to erase it; Shift erases parts.'
        : "click a player's drawing to erase it; Shift erases parts.",
    },
    {
      tool: 'part-eraser',
      label: 'Erase parts',
      icon: 'part-eraser',
      title:
        'Drag over the parts of ' +
        (isGm ? 'drawings' : "players' drawings") +
        ' to erase; the rest of them stays. Lines are cut across their whole width. Hold Shift for Erase drawings',
      hint: isGm
        ? 'drag over the parts of drawings to erase; Shift erases whole ones.'
        : "drag over the parts of players' drawings to erase; Shift erases whole ones.",
    },
  ];
}

/** The tools that build walls and doors; the wall erasers are added after them. */
export const WALL_BUTTONS: readonly ToolButton[] = [
  {
    tool: 'wall',
    label: 'Wall',
    icon: 'wall',
    title: `Wall: click to drop connected wall segments that block vision; press Escape or your end-wall key (Space by default) to finish ${modifierHint('wall', 'walls')}. Each segment can be erased on its own`,
    hint: 'click to drop connected wall segments; Escape ends the wall.',
  },
  {
    tool: 'freehand-wall',
    label: 'Freehand wall',
    icon: 'freehand-wall',
    title:
      'Freehand wall: drag to draw a wall that bends as you like, for caves and ruins; let go to finish, press Escape to drop it. Only its ends catch, on the end of a wall, along a wall or on its own start, which closes it (hold Alt to leave them free). Its shaking is smoothed and its loops are taken away. It is one wall, selected and moved as one. Small rings mark the ends of walls that meet no other',
    hint: 'drag to draw; an end near a wall or its own start joins it, Alt leaves it free. Small rings mark loose ends.',
  },
  {
    tool: 'room-wall',
    label: 'Rectangle room',
    icon: 'room-wall',
    title: `Rectangle room: click one corner, then the opposite one, to wall in a room. Press Escape or your end-wall key (Space by default) to cancel (hold Alt for free placement, Ctrl to snap to the end of a wall). Its four sides are wall segments that can be erased on their own, and a door or window placed on one takes the place of the wall under it`,
    hint: 'click one corner, then the opposite one.',
  },
  {
    tool: 'circle-wall',
    label: 'Circle wall',
    icon: 'circle-wall',
    title: `Circle wall: click the center, then a point on the edge; hold Shift for an ellipse, whose second point is a corner of the box it fits in. Press Escape or your end-wall key (Space by default) to cancel (hold Alt for free placement, Ctrl to snap to the end of a wall). The ring is made of wall segments that can be erased on their own, e.g. for a doorway`,
    hint: 'click the center, then a point on the edge; Shift for an ellipse.',
  },
  {
    tool: 'door',
    label: 'Door',
    icon: 'door',
    title: `Door: click where it starts and where it ends; press Escape or your end-wall key (Space by default) to cancel ${modifierHint('door', 'doors')}. Players see it once it is explored; click it with Move to open or close it`,
    hint: 'click where it starts and where it ends.',
  },
  {
    tool: 'secret',
    label: 'Secret door',
    icon: 'secret-door',
    title: `Secret door: click where it starts and where it ends, like a door ${modifierHint('secret', 'doors')}; it is drawn dashed. Hidden from players until you click it with Move to reveal it; it then works as a door but stays dashed, and Ctrl+click (Cmd+click on a Mac) hides it again`,
    hint: 'like a door, hidden from players until you click it with Move.',
  },
  {
    tool: 'window',
    label: 'Window',
    icon: 'window',
    title: `Window: click where it starts and where it ends, like a door ${modifierHint('window', 'windows')}. Players see it once it is explored; click it with Move to open it (vision passes through) or close its shutters (vision is blocked)`,
    hint: 'like a door; open, it lets vision through.',
  },
];

export const WALL_ERASER: ToolButton = {
  tool: 'wall-eraser',
  label: 'Erase walls',
  icon: 'eraser',
  title:
    'Click a wall or door to erase it; hold Shift for Erase wall parts. While building walls or doors, hold your end-wall key (Space by default) to erase until you let go, with or without Shift',
  hint: 'click a wall or door to erase it; Shift erases parts of walls.',
};

export const WALL_SELECT: ToolButton = {
  tool: 'wall-select',
  label: 'Select walls',
  icon: 'wall-select',
  title:
    'Select walls: click a wall, door or window to select it, Ctrl+click (Cmd+click on a Mac) to add or take away more, or drag a box to select all it touches (Ctrl/Cmd+drag to add them); drag a selected one to move them all (by half squares; hold Alt to move freely); turn them with your turn keys (Q and E by default, 15°; with Shift a quarter turn); copy them with Ctrl+C and paste copies at the pointer with Ctrl+V; pick a thickness, ends or color above to change them, or press Delete to remove them (Ctrl+Z undoes each)',
  hint: 'click walls or drag a box (Ctrl/Cmd adds); drag them to move; pick their look, or press Delete.',
};

export const WALL_PART_ERASER: ToolButton = {
  tool: 'wall-part-eraser',
  label: 'Erase wall parts',
  icon: 'part-eraser',
  title:
    'Click a wall to erase the stretch between the walls crossing it, or drag over the parts of walls to erase, each marked in its own color (hold Alt to erase whole half squares); the rest of them stays, and doors and windows are left alone. Hold Shift for Erase walls',
  hint: 'click a stretch between crossing walls, or drag over the parts to erase; Alt for half squares, Shift for whole walls.',
};

/** The words of the tips that tell of half squares, and what they say on a hex map. */
const HEX_PHRASES: readonly (readonly [string, string])[] = [
  ['(by half squares; hold Alt to move freely)', '(by whole hexes; hold Alt to move freely)'],
  ['(hold Alt to erase whole half squares)', '(hold Alt to erase whole halves of hex sides)'],
  ['Alt for half squares', 'Alt for halves of hex sides'],
];

/**
 * A tool as a hex map has it: its tips tell of whole hexes and hex sides where they tell of half squares, as selected
 * walls and drawings move by whole hexes there and the part eraser's Alt takes half a hex side at a time.
 */
export function onHexes(button: ToolButton): ToolButton {
  const words = (text: string) =>
    HEX_PHRASES.reduce((said, [squares, hexes]) => said.replace(squares, hexes), text);
  return { ...button, title: words(button.title), hint: words(button.hint) };
}

/** The tools that lay floors, and the one that edits them. */
export const FLOOR_BUTTONS: readonly ToolButton[] = [
  {
    tool: 'floor-rect',
    label: 'Rectangular floor',
    icon: 'floor-rect',
    title:
      'Rectangular floor: click one corner, then the opposite one. Press Escape to cancel (hold Alt for free placement, Ctrl to snap to the end of a wall or a corner of a floor)',
    hint: 'click one corner, then the opposite one.',
  },
  {
    tool: 'floor',
    label: 'Floor',
    icon: 'floor-polygon',
    title:
      'Floor: click its corners; it closes where its outline meets itself, and lines drawn before that go. Double-click, Enter or your end-line key (Space by default) closes it, Backspace takes back a corner, Escape drops it (hold Alt for free placement, Alt and Shift for free horizontal, vertical and 45° lines, Ctrl to snap to the end of a wall or a corner of a floor)',
    hint: 'click its corners; it closes where it meets itself. Backspace takes one back.',
  },
  {
    tool: 'floor-fill',
    label: 'Fill a room',
    icon: 'floor-fill',
    title:
      'Fill a room: click in a room closed by walls and doors (open or not), and the floor takes its shape',
    hint: 'click in a room closed by walls and doors.',
  },
  {
    tool: 'floor-edit',
    label: 'Edit floors',
    icon: 'floor-edit',
    title:
      'Edit floors: click a floor to select it, drag its corners, the middle of a side for a new corner, or inside it to move it; Delete takes away the corner pressed last',
    hint: 'drag corners, the middle of a side for a new one, or inside to move. Delete removes the corner pressed last.',
  },
];

export const NOTE_BUTTON: ToolButton = {
  tool: 'note',
  label: 'Add note',
  icon: 'note',
  title:
    'Add note: click the board to drop a note. Notes stay hidden from players until you reveal them',
  hint: 'click the board to drop a note; players see it once you reveal it.',
};

/**
 * The area templates of the Play section, in the order shown, the line of fire first: each takes up the ruler's drag in
 * its shape. Their titles say how each is placed; what they share (Escape, who sees them) is said once, by the row.
 */
export const TEMPLATE_BUTTONS: readonly ToolButton[] = [
  {
    tool: 'line-of-fire',
    label: 'Line of fire',
    icon: 'line-of-fire',
    title:
      'Line of fire: drag from the shooter to the target. It names the target and counts the PCs and NPCs in the way, and marks the walls it crosses that you know of',
    hint: 'drag from the shooter to the target.',
  },
  {
    tool: 'circle-area',
    label: 'Circle',
    icon: 'area-circle',
    title:
      'Circle: drag from its center, on a corner of the grid, out to its radius. Pressed on a PC or NPC, it is round its middle and reaches its size beyond its edge',
    hint: 'drag from the center to the radius.',
  },
  {
    tool: 'cone-area',
    label: 'Cone',
    icon: 'area-cone',
    title:
      'Cone: drag from its point, on a corner of the grid or the middle of a side, toward where it reaches. Pressed on a PC or NPC, it starts on its edge, the way you drag',
    hint: 'drag from its point to where it reaches.',
  },
  {
    tool: 'square-area',
    label: 'Square',
    icon: 'area-square',
    title: 'Square: drag from one corner to the opposite one',
    hint: 'drag from corner to corner.',
  },
  {
    tool: 'line-area',
    label: 'Line area (lightning bolt)',
    icon: 'area-line',
    title:
      'Line area (lightning bolt): a square wide, dragged from where it starts to where it reaches. Pressed on a PC or NPC, it starts on its edge, the way you drag',
    hint: 'drag from where it starts to where it reaches.',
  },
];

/**
 * The GM's choices of where everybody's tokens land on the map shown, in the Map panel's Grid group, in a few words: the
 * setting is the map's, picked when the map is made ready rather than all session. Tokens follow the pointer freely while dragged whichever is picked; it limits only
 * where they land.
 */
export const SNAP_CHOICES: readonly SegmentOption<TokenSnap>[] = [
  {
    value: 'FREE',
    label: 'Free placement',
    text: 'Free',
    title:
      'Free placement: tokens land wherever they are let go (hold Alt while dragging to land one on half squares)',
  },
  {
    value: 'HALF',
    label: 'Half grid',
    text: 'Half',
    title:
      "Half grid: everybody's tokens land on half squares, the middle, a corner or an edge of a square; they move freely while dragged, and a ring shows where they will land",
  },
  {
    value: 'GRID',
    label: 'Grid',
    text: 'Grid',
    title:
      "Grid: everybody's tokens land in the middle of a square; they move freely while dragged, and a ring shows where they will land",
  },
];

/**
 * The placement choices on a hex map: no Half, as a hex has no half steps (a map on Half lands tokens as on Grid).
 */
export const HEX_SNAP_CHOICES: readonly SegmentOption<TokenSnap>[] = [
  {
    value: 'FREE',
    label: 'Free placement',
    text: 'Free',
    title:
      'Free placement: tokens land wherever they are let go (hold Alt while dragging to land one in a hex)',
  },
  {
    value: 'GRID',
    label: 'Grid',
    text: 'Grid',
    title:
      "Grid: everybody's tokens land in the middle of a hex, a big one where hexes meet; they move freely while dragged, and a ring shows where they will land",
  },
];

/**
 * The area templates on a hex map: no Square, which does not fit hexes, and the circle and cone starting where hexes
 * meet or in a hex's middle.
 */
export const HEX_TEMPLATE_BUTTONS: readonly ToolButton[] = TEMPLATE_BUTTONS.filter(
  (button) => button.tool !== 'square-area',
).map((button) => {
  switch (button.tool) {
    case 'circle-area':
      return {
        ...button,
        title:
          "Circle: drag from its center, in a hex's middle or where hexes meet, out to its radius; it takes the hexes the ruler counts within it. Pressed on a PC or NPC, it reaches its size beyond the hexes it stands on",
      };
    case 'cone-area':
      return {
        ...button,
        title:
          "Cone: drag from its point, in a hex's middle or where hexes meet, toward where it reaches; it takes the hexes at least half inside it, and 60° fits hexes best. Pressed on a PC or NPC, it starts on its edge, the way you drag",
      };
    case 'line-area':
      return {
        ...button,
        title:
          'Line area (lightning bolt): a hex wide, dragged from where it starts to where it reaches; it takes the hexes at least half inside it. Pressed on a PC or NPC, it starts on its edge, the way you drag',
      };
    default:
      return button;
  }
});

export const DRAW_TOOLS: readonly Tool[] = DRAW_BUTTONS.map((b) => b.tool);
export const WALL_TOOLS: readonly Tool[] = WALL_BUTTONS.map((b) => b.tool);
/** The tools a floor is drawn with. */
export const FLOOR_DRAW_TOOLS: readonly Tool[] = FLOOR_BUTTONS.map((b) => b.tool).filter(
  (tool) => tool !== 'floor-edit',
);

/** How a tool is shown outside the toolbar, and which color it puts on the board, if any. */
export interface ToolDisplay {
  label: string;
  icon: IconName;
  color: 'pen' | 'wall' | null;
}

const MOVE_DISPLAY: ToolDisplay = { label: 'Move', icon: 'pointer', color: null };
/** The GM's other Move, on a map with walls: the same tool, whose drags the walls stop. */
export const MOVE_WALLS_STOP_DISPLAY: ToolDisplay = {
  label: 'Move, walls stop',
  icon: 'pointer-wall',
  color: null,
};

export function toolDisplay(tool: Tool): ToolDisplay {
  if (tool === 'ruler') {
    return { label: 'Ruler', icon: 'ruler', color: null };
  }
  if (tool === 'eraser') {
    return { label: 'Erase drawings', icon: 'eraser', color: null };
  }
  if (tool === 'part-eraser') {
    return { label: 'Erase parts', icon: 'part-eraser', color: null };
  }
  const button = [
    lineSelectButton(true),
    ...DRAW_BUTTONS,
    ...WALL_BUTTONS,
    WALL_ERASER,
    WALL_PART_ERASER,
    WALL_SELECT,
    ...FLOOR_BUTTONS,
    NOTE_BUTTON,
    ...TEMPLATE_BUTTONS,
  ].find((b) => b.tool === tool);
  if (!button) {
    return MOVE_DISPLAY;
  }
  const color = DRAW_TOOLS.includes(tool) ? 'pen' : WALL_TOOLS.includes(tool) ? 'wall' : null;
  return { label: button.label, icon: button.icon, color };
}

/** The eraser that holding the end-line key swaps to from {@code tool}, or null outside the draw and wall tools. */
export function heldEraserFor(tool: Tool, canDraw: boolean, seesAsGm: boolean): Tool | null {
  if (DRAW_TOOLS.includes(tool) && canDraw) {
    return 'eraser';
  }
  if (WALL_TOOLS.includes(tool) && seesAsGm) {
    return 'wall-eraser';
  }
  return null;
}

/** What the Move button's title says of where tokens land, for each token snap. */
export const SNAP_HINTS: Record<TokenSnap, string> = {
  FREE: 'Hold Alt while dragging to land on half squares.',
  HALF: 'Tokens land on half squares on this map, as the GM set it; a ring shows where.',
  GRID: 'Tokens land in the middle of squares on this map, as the GM set it; a ring shows where.',
};

/** {@link SNAP_HINTS} on a hex map, where there is no Half and Alt lands a token in a hex. */
export const HEX_SNAP_HINTS: Record<TokenSnap, string> = {
  FREE: 'Hold Alt while dragging to land in a hex.',
  HALF: 'Tokens land in the middle of hexes on this map, as the GM set it; a ring shows where.',
  GRID: 'Tokens land in the middle of hexes on this map, as the GM set it; a ring shows where.',
};

/** The tool grids have four buttons a row (see {@code .compact button}). */
export const TOOL_COLUMNS = 4;
