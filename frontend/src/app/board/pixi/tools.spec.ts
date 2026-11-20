import { describe, expect, it } from 'vitest';
import {
  ctrlSnapTarget,
  isChainTool,
  isDoorTool,
  isLineTool,
  isWallTool,
  snapsToGridByDefault,
  Tool,
  wallKindOfTool,
} from './tools';

const ALL: Tool[] = [
  'select',
  'pen',
  'line',
  'grid-line',
  'eraser',
  'wall',
  'circle-wall',
  'door',
  'secret',
  'window',
  'wall-eraser',
  'note',
];

/** The tools for which {@code test} holds. */
function where(test: (tool: Tool) => boolean): Tool[] {
  return ALL.filter(test);
}

describe('tools', () => {
  it('snaps every segment tool to the grid by default except Line', () => {
    expect(where((tool) => !snapsToGridByDefault(tool))).toEqual(['line']);
  });

  it('snaps walls, doors and windows to wall ends with Ctrl, and lines to line ends', () => {
    expect(where((tool) => ctrlSnapTarget(tool) === 'wall')).toEqual([
      'wall',
      'circle-wall',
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
    expect(where(isWallTool)).toEqual(['wall', 'circle-wall', 'door', 'secret', 'window']);
    expect(where(isChainTool)).toEqual([
      'line',
      'grid-line',
      'wall',
      'circle-wall',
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
});
