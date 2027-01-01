import { describe, expect, it } from 'vitest';
import {
  ctrlSnapTarget,
  isChainTool,
  isDoorTool,
  isEraser,
  isLineTool,
  isWallEraser,
  isWallTool,
  otherEraser,
  snapsToGridByDefault,
  templateShapeOf,
  Tool,
  wallKindOfTool,
} from './tools';
import { toolDisplay } from '../tool-buttons';

const ALL: Tool[] = [
  'select',
  'pen',
  'line',
  'grid-line',
  'eraser',
  'part-eraser',
  'wall',
  'freehand-wall',
  'circle-wall',
  'room-wall',
  'door',
  'secret',
  'window',
  'wall-eraser',
  'wall-part-eraser',
  'note',
];

/** The tools for which {@code test} holds. */
function where(test: (tool: Tool) => boolean): Tool[] {
  return ALL.filter(test);
}

describe('tools', () => {
  it('pairs the erasers of whole drawings and walls with those of parts, both ways', () => {
    expect(where(isEraser)).toEqual(['eraser', 'part-eraser', 'wall-eraser', 'wall-part-eraser']);
    expect(ALL.filter(isEraser).map(otherEraser)).toEqual([
      'part-eraser',
      'eraser',
      'wall-part-eraser',
      'wall-eraser',
    ]);
    expect(ALL.filter(isEraser).filter(isWallEraser)).toEqual(['wall-eraser', 'wall-part-eraser']);
  });

  it('snaps every segment tool to the grid by default except Line, and no freehand wall', () => {
    expect(where((tool) => !snapsToGridByDefault(tool))).toEqual(['line', 'freehand-wall']);
  });

  it('snaps walls, doors and windows to wall ends with Ctrl, and lines to line ends', () => {
    expect(where((tool) => ctrlSnapTarget(tool) === 'wall')).toEqual([
      'wall',
      'freehand-wall',
      'circle-wall',
      'room-wall',
      'door',
      'secret',
      'window',
    ]);
    expect(ctrlSnapTarget('line')).toBe('line');
    expect(ctrlSnapTarget('grid-line')).toBe('line');
  });

  it('knows the line, door, wall and chain tools', () => {
    expect(where(isLineTool)).toEqual(['line', 'grid-line']);
    expect(where(isDoorTool)).toEqual(['door', 'secret', 'window']);
    expect(where(isWallTool)).toEqual([
      'wall',
      'freehand-wall',
      'circle-wall',
      'room-wall',
      'door',
      'secret',
      'window',
    ]);
    expect(where(isChainTool)).toEqual([
      'line',
      'grid-line',
      'wall',
      'circle-wall',
      'room-wall',
      'door',
      'secret',
      'window',
    ]);
  });

  it('places the kind of wall the tool is for, else a plain wall', () => {
    expect(wallKindOfTool('door')).toBe('DOOR');
    expect(wallKindOfTool('secret')).toBe('SECRET_DOOR');
    expect(wallKindOfTool('window')).toBe('WINDOW');
    expect(wallKindOfTool('wall')).toBe('WALL');
    expect(wallKindOfTool('circle-wall')).toBe('WALL');
  });

  it('names the shape of area template each template tool places, and none for the others', () => {
    expect(templateShapeOf('circle-area')).toBe('CIRCLE');
    expect(templateShapeOf('cone-area')).toBe('CONE');
    expect(templateShapeOf('square-area')).toBe('SQUARE');
    expect(templateShapeOf('line-area')).toBe('LINE');
    expect(where((tool) => templateShapeOf(tool) !== null)).toEqual([]);
    expect(templateShapeOf('ruler')).toBeNull();
    // The top bar names the shape in hand.
    expect(toolDisplay('cone-area')).toEqual({ label: 'Cone', icon: 'area-cone', color: null });
    expect(toolDisplay('line-area').label).toBe('Line area (lightning bolt)');
  });
});
