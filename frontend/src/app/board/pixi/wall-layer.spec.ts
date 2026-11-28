import { describe, expect, it } from 'vitest';
import { fakeBoard, renderState, wall } from '../../../testing/pixi-board';
import { WallLayer } from './wall-layer';

function layer(isGm = true) {
  const { board } = fakeBoard({ isGm });
  return { walls: new WallLayer(board.viewer), viewer: board.viewer };
}

/** A wall across the top of the board, 140 pixels long. */
const plain = wall({ id: 'w1' });

describe('WallLayer', () => {
  it('draws the walls only when they, the door thickness or who looks changed', () => {
    const { walls, viewer } = layer();
    const state = renderState({ walls: [plain] });

    expect(walls.sync(state)).toBe(true);
    expect(walls.sync({ ...state })).toBe(false); // the same walls
    expect(walls.sync({ ...state, doorThickness: 24 })).toBe(true);
    viewer.isGm = false;
    expect(walls.sync({ ...state, doorThickness: 24 })).toBe(true);
    expect(walls.sync({ ...state, doorThickness: 24, walls: [...state.walls] })).toBe(true);
  });

  it('draws a wall as a line along it, and nothing without walls', () => {
    const { walls } = layer();

    walls.sync(renderState({ walls: [] }));
    expect(walls.layer.bounds.width).toBe(0);

    walls.sync(renderState({ walls: [plain] }));
    const bounds = walls.layer.bounds;
    expect(bounds.width).toBeGreaterThanOrEqual(140);
    expect(bounds.height).toBeLessThan(10); // a line 5 pixels wide
  });

  it('draws a wall as thick as it is, centred on its line: thin 5, medium and thick as the campaign sets them', () => {
    const { walls } = layer();
    const height = (thickness: 'THIN' | 'MEDIUM' | 'THICK', state = {}) => {
      walls.sync(
        renderState({ walls: [wall({ id: 'w', y1: 100, y2: 100, thickness })], ...state }),
      );
      const bounds = walls.layer.bounds;
      // Centred on the line at y = 100.
      expect(bounds.y + bounds.height / 2).toBeCloseTo(100, 0);
      return bounds.height;
    };

    expect(height('THIN')).toBeCloseTo(5, 0);
    expect(height('MEDIUM')).toBeCloseTo(18, 0);
    expect(height('THICK')).toBeCloseTo(30, 0);
    // The campaign's widths changed: drawn again, as wide.
    expect(height('MEDIUM', { mediumWallThickness: 24 })).toBeCloseTo(24, 0);
    expect(height('THICK', { thickWallThickness: 44 })).toBeCloseTo(44, 0);
  });

  it('draws a hidden secret door as thick as the wall it hides in', () => {
    const { walls } = layer();
    walls.sync(
      renderState({
        walls: [wall({ id: 's', y1: 100, y2: 100, kind: 'SECRET_DOOR', thickness: 'THICK' })],
      }),
    );
    expect(walls.layer.bounds.height).toBeCloseTo(30, 0);
  });

  it('draws a door as a rectangle as thick as the GM chose', () => {
    const { walls } = layer();

    walls.sync(renderState({ walls: [wall({ id: 'd1', kind: 'DOOR' })], doorThickness: 30 }));

    expect(walls.layer.bounds.height).toBeGreaterThanOrEqual(30);
  });

  it('draws every kind of wall, open and closed, without failing', () => {
    const { walls } = layer(false);
    const kinds = ['WALL', 'DOOR', 'SECRET_DOOR', 'WINDOW'] as const;
    const all = kinds.flatMap((kind, i) => [
      wall({ id: `${kind}-shut`, kind, y1: i * 70, y2: i * 70 }),
      wall({
        id: `${kind}-open`,
        kind,
        doorOpen: true,
        revealed: true,
        color: '#3366ff',
        y1: i * 70 + 35,
        y2: i * 70 + 35,
      }),
    ]);

    expect(walls.sync(renderState({ walls: all }))).toBe(true);
    expect(walls.layer.bounds.height).toBeGreaterThan(200);
  });

  it('takes no presses: it only draws', () => {
    expect(layer().walls.layer.eventMode).toBe('none');
  });
});
