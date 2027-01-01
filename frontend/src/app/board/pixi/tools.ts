import { TemplateShape, WallKind } from '../../core/models';

export type Tool =
  | 'select'
  | 'ruler'
  | 'line-of-fire'
  | 'circle-area'
  | 'cone-area'
  | 'square-area'
  | 'line-area'
  | 'line-select'
  | 'pen'
  | 'line'
  | 'grid-line'
  | 'eraser'
  | 'part-eraser'
  | 'wall'
  | 'freehand-wall'
  | 'circle-wall'
  | 'room-wall'
  | 'door'
  | 'secret'
  | 'window'
  | 'wall-eraser'
  | 'wall-part-eraser'
  | 'wall-select'
  | 'floor'
  | 'floor-rect'
  | 'floor-fill'
  | 'floor-edit'
  | 'note'
  // Painting the land of a travel map, with the brush the Paint section has.
  | 'land'
  // Marking hexes of a travel map as explored or not, and putting a site in one.
  | 'explore'
  | 'unexplore'
  | 'site'
  // Lining the grid up with the map's picture: a click tells where the middle of one of its squares or hexes is.
  | 'line-up'
  // Joining two places with stairs: a click on their foot, then one on their top.
  | 'stairs';

/** The area template tools, by the shape each places. */
const TEMPLATE_TOOLS: Partial<Record<Tool, TemplateShape>> = {
  'line-of-fire': 'LINE_OF_FIRE',
  'circle-area': 'CIRCLE',
  'cone-area': 'CONE',
  'square-area': 'SQUARE',
  'line-area': 'LINE',
};

/** The shape of area template a tool places, or null for a tool that places none. */
export function templateShapeOf(tool: Tool): TemplateShape | null {
  return TEMPLATE_TOOLS[tool] ?? null;
}

/** Whether a line, wall or door point snaps to the grid unless Alt is held; Line is the other way round, and a freehand wall never does. */
export function snapsToGridByDefault(tool: Tool): boolean {
  return tool !== 'line' && tool !== 'freehand-wall';
}

/** What Ctrl snaps a line, wall or door point to: the end of a drawn line, or of a wall or door. */
export function ctrlSnapTarget(tool: Tool): 'line' | 'wall' {
  return tool === 'wall' ||
    tool === 'freehand-wall' ||
    tool === 'circle-wall' ||
    tool === 'room-wall' ||
    tool === 'door' ||
    tool === 'secret' ||
    tool === 'window'
    ? 'wall'
    : 'line';
}

/**
 * Tools whose segments are placed click by click from an anchor: walls and lines as chains, doors one at a time,
 * circle walls from the center to a point on the edge, and rectangle rooms from one corner to the other.
 */
export function isChainTool(tool: Tool): boolean {
  return (
    tool === 'wall' ||
    tool === 'circle-wall' ||
    tool === 'room-wall' ||
    isLineTool(tool) ||
    isDoorTool(tool)
  );
}

/** The straight-line drawing tools: a free line, and one snapped to the grid. */
export function isLineTool(tool: Tool): boolean {
  return tool === 'line' || tool === 'grid-line';
}

/** Tools that place a single segment: doors, secret doors and windows. */
export function isDoorTool(tool: Tool): boolean {
  return tool === 'door' || tool === 'secret' || tool === 'window';
}

/**
 * Tools whose points catch on the ends of walls and doors without a key, where such an end is nearer than the grid's
 * point: straight walls and doors. Not rooms and circles, as a corner or a center off the grid takes all of them off it.
 */
export function catchesWallEnds(tool: Tool): boolean {
  return tool === 'wall' || isDoorTool(tool);
}

/** The tools only the game master has, that place walls, circle walls, rooms, doors and windows. */
export function isWallTool(tool: Tool): boolean {
  return (
    tool === 'wall' ||
    tool === 'freehand-wall' ||
    tool === 'circle-wall' ||
    tool === 'room-wall' ||
    isDoorTool(tool)
  );
}

/** The tools only the game master has, that lay floors and edit them. */
export function isFloorTool(tool: Tool): boolean {
  return (
    tool === 'floor' || tool === 'floor-rect' || tool === 'floor-fill' || tool === 'floor-edit'
  );
}

/** The kind of wall the tool places: a door, secret door or window, or else a plain wall. */
export function wallKindOfTool(tool: Tool): WallKind {
  switch (tool) {
    case 'door':
      return 'DOOR';
    case 'secret':
      return 'SECRET_DOOR';
    case 'window':
      return 'WINDOW';
    default:
      return 'WALL';
  }
}

/** The tools that erase: drawings or walls, whole or in part. */
export type EraserTool = 'eraser' | 'part-eraser' | 'wall-eraser' | 'wall-part-eraser';

/** The eraser each eraser becomes while Shift is held: the one that erases the same in part, or whole. */
const OTHER_ERASER: Record<EraserTool, EraserTool> = {
  eraser: 'part-eraser',
  'part-eraser': 'eraser',
  'wall-eraser': 'wall-part-eraser',
  'wall-part-eraser': 'wall-eraser',
};

export function isEraser(tool: Tool): tool is EraserTool {
  return tool in OTHER_ERASER;
}

/** The eraser that {@code tool} becomes while Shift is held. */
export function otherEraser(tool: EraserTool): EraserTool {
  return OTHER_ERASER[tool];
}

/** The erasers only the game master has, of walls, doors and windows. */
export function isWallEraser(tool: EraserTool): boolean {
  return tool === 'wall-eraser' || tool === 'wall-part-eraser';
}
