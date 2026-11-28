import { describe, expect, it } from 'vitest';
import { Stroke, Wall, WallKind } from '../../core/models';
import { doorAt, strokesToErase, wallAt, wallsToErase } from './hit-tests';

function wall(id: string, kind: WallKind, x1: number, y1: number, x2: number, y2: number): Wall {
  return { id, kind, x1, y1, x2, y2, doorOpen: false, revealed: false, color: null };
}

function stroke(id: string, points: number[], playerDrawn = false, width = 4): Stroke {
  return { id, color: '#ff0000', width, points, playerDrawn, authorParticipantId: null };
}

describe('hit tests', () => {
  describe('doorAt', () => {
    const walls = [
      wall('w', 'WALL', 0, 0, 100, 0),
      wall('d', 'DOOR', 0, 50, 100, 50),
      wall('win', 'WINDOW', 0, 100, 100, 100),
    ];

    it('finds a door or window within reach, never a plain wall', () => {
      expect(doorAt(walls, { x: 50, y: 55 }, 10)?.id).toBe('d');
      expect(doorAt(walls, { x: 50, y: 92 }, 10)?.id).toBe('win');
      expect(doorAt(walls, { x: 50, y: 2 }, 10)).toBeUndefined();
    });

    it('finds nothing out of reach', () => {
      expect(doorAt(walls, { x: 50, y: 70 }, 10)).toBeUndefined();
    });
  });

  describe('wallAt', () => {
    const walls = [
      wall('w', 'WALL', 0, 0, 100, 0),
      wall('d', 'DOOR', 0, 50, 100, 50),
      wall('thick', 'WALL', 0, 100, 100, 100),
    ];
    const halfWidth = (w: Wall) => (w.id === 'thick' ? 15 : 2.5);

    it('finds the nearest wall, door or window within reach of its edge', () => {
      expect(wallAt(walls, { x: 50, y: 4 }, 6, halfWidth)?.id).toBe('w');
      expect(wallAt(walls, { x: 50, y: 45 }, 6, halfWidth)?.id).toBe('d');
      // Within the width of a thick wall, far from its line.
      expect(wallAt(walls, { x: 50, y: 80 }, 6, halfWidth)?.id).toBe('thick');
      // Between two, the nearer.
      expect(wallAt(walls, { x: 50, y: 30 }, 30, halfWidth)?.id).toBe('d');
    });

    it('finds nothing out of reach', () => {
      expect(wallAt(walls, { x: 50, y: 25 }, 6, halfWidth)).toBeUndefined();
      expect(wallAt([], { x: 0, y: 0 }, 6, halfWidth)).toBeUndefined();
    });
  });

  describe('wallsToErase', () => {
    // A long wall crossed by two others at x = 100 and x = 200, and a door beside it.
    const walls = [
      wall('long', 'WALL', 0, 0, 300, 0),
      wall('a', 'WALL', 100, -50, 100, 50),
      wall('b', 'WALL', 200, -50, 200, 50),
      wall('door', 'DOOR', 150, 5, 170, 5),
    ];

    it('takes every wall, door and window within reach, whole', () => {
      const taken = wallsToErase(walls, { x: 160, y: 2 }, 8, false, new Set());
      expect(taken.map(({ wall }) => wall.id)).toEqual(['long', 'door']);
      expect(taken[0].segment).toBe(walls[0]);
    });

    it('with Shift takes only the stretch of the nearest plain wall between the walls crossing it', () => {
      const taken = wallsToErase(walls, { x: 160, y: 2 }, 8, true, new Set());
      expect(taken).toHaveLength(1);
      expect(taken[0].wall.id).toBe('long');
      expect(taken[0].segment).toMatchObject({ x1: 100, y1: 0, x2: 200, y2: 0 });
    });

    it('takes a thick wall anywhere on it, its half-width added to the reach', () => {
      // 20 from the long wall's line: out of reach of a thin line, on a wall 50 thick.
      expect(wallsToErase(walls, { x: 160, y: 20 }, 8, false, new Set())).toEqual([]);
      const taken = wallsToErase(walls, { x: 160, y: 20 }, 8, false, new Set(), (w) =>
        w.id === 'long' ? 25 : 0,
      );
      expect(taken.map(({ wall }) => wall.id)).toEqual(['long']);
    });

    it('passes over the walls asked to be removed already', () => {
      const taken = wallsToErase(walls, { x: 160, y: 2 }, 8, false, new Set(['long']));
      expect(taken.map(({ wall }) => wall.id)).toEqual(['door']);
      expect(wallsToErase(walls, { x: 160, y: 2 }, 8, true, new Set(['long']))).toEqual([]);
    });
  });

  describe('strokesToErase', () => {
    const strokes = [
      stroke('gm', [0, 0, 100, 0]),
      stroke('player', [0, 10, 100, 10], true),
      stroke('far', [0, 100, 100, 100], true),
    ];
    const always = () => true;

    it('takes the drawings the ring touches, counting their width', () => {
      const taken = strokesToErase(strokes, { x: 50, y: 5 }, 4, true, always);
      expect(taken.map((s) => s.id)).toEqual(['gm', 'player']);
      expect(
        strokesToErase(
          [stroke('wide', [0, 20, 100, 20], false, 30)],
          { x: 50, y: 0 },
          6,
          true,
          always,
        ),
      ).toHaveLength(1);
    });

    it('lets players erase only what players drew', () => {
      const taken = strokesToErase(strokes, { x: 50, y: 5 }, 4, false, always);
      expect(taken.map((s) => s.id)).toEqual(['player']);
    });

    it('passes over the drawings the board may not erase', () => {
      const taken = strokesToErase(strokes, { x: 50, y: 5 }, 4, true, (id) => id !== 'gm');
      expect(taken.map((s) => s.id)).toEqual(['player']);
    });
  });
});
