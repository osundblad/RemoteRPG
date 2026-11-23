import { WallKind } from '../../core/models';

export type Tool =
  | 'select'
  | 'pen'
  | 'line'
  | 'grid-line'
  | 'eraser'
  | 'part-eraser'
  | 'wall'
  | 'circle-wall'
  | 'door'
  | 'secret'
  | 'window'
  | 'wall-eraser'
  | 'note';

/** Whether a line, wall or door point snaps to the grid unless Alt is held; Line is the other way round. */
export function snapsToGridByDefault(tool: Tool): boolean {
  return tool !== 'line';
}

/** What Ctrl snaps a line, wall or door point to: the end of a drawn line, or of a wall or door. */
export function ctrlSnapTarget(tool: Tool): 'line' | 'wall' {
  return tool === 'wall' ||
    tool === 'circle-wall' ||
    tool === 'door' ||
    tool === 'secret' ||
    tool === 'window'
    ? 'wall'
    : 'line';
}

/**
 * Tools whose segments are placed click by click from an anchor: walls and lines as chains, doors one at a time,
 * and circle walls from the centre to a point on the edge.
 */
export function isChainTool(tool: Tool): boolean {
  return tool === 'wall' || tool === 'circle-wall' || isLineTool(tool) || isDoorTool(tool);
}

/** The straight-line drawing tools: a free line, and one snapped to the grid. */
export function isLineTool(tool: Tool): boolean {
  return tool === 'line' || tool === 'grid-line';
}

/** Tools that place a single segment: doors, secret doors and windows. */
export function isDoorTool(tool: Tool): boolean {
  return tool === 'door' || tool === 'secret' || tool === 'window';
}

/** The tools only the game master has, that place walls, circle walls, doors and windows. */
export function isWallTool(tool: Tool): boolean {
  return tool === 'wall' || tool === 'circle-wall' || isDoorTool(tool);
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
