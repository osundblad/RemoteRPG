import { describe, expect, it } from 'vitest';
import { Stroke, Wall, WallKind } from '../../core/models';
import {
  doorAt,
  strokeAt,
  strokesToErase,
  strokesTouching,
  wallAt,
  wallsTouching,
  wallsToErase,
} from './hit-tests';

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

  it('takes a wall that bends along its bends, not along the line between its ends', () => {
    const bent: Wall = { ...wall('b', 'WALL', 0, 0, 100, 100), bends: [100, 0] };
    const cross = wall('c', 'WALL', 50, -20, 50, 20);

    expect(wallAt([bent], { x: 98, y: 50 }, 6, () => 0)?.id).toBe('b');
    expect(wallAt([bent], { x: 50, y: 50 }, 6, () => 0)).toBeUndefined();
    expect(wallsTouching([bent], { left: 90, top: 40, right: 110, bottom: 60 })).toEqual([bent]);
    expect(wallsTouching([bent], { left: 40, top: 40, right: 60, bottom: 60 })).toEqual([]);

    const [whole] = wallsToErase([bent], { x: 98, y: 50 }, 6, false, new Set());
    expect(whole.segments).toHaveLength(2);
    // Cut by the wall that crosses it, not at its bend
    const [piece] = wallsToErase([bent, cross], { x: 98, y: 50 }, 6, true, new Set());
    expect(piece.segments.map((l) => [l.x1, l.y1, l.x2, l.y2])).toEqual([
      [50, 0, 100, 0],
      [100, 0, 100, 100],
    ]);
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

  describe('strokeAt and strokesTouching', () => {
    const gms = stroke('gm', [0, 0, 100, 0], false, 4);
    const players = stroke('player', [0, 50, 100, 50], true, 20);
    const dot = stroke('dot', [300, 300], true, 6);

    it('finds the nearest drawing within reach of its edge, of those the viewer may change', () => {
      expect(strokeAt([gms, players], { x: 50, y: 6 }, 6, true)?.id).toBe('gm');
      // Within the width of a wide one.
      expect(strokeAt([gms, players], { x: 50, y: 64 }, 6, true)?.id).toBe('player');
      expect(strokeAt([gms, players], { x: 50, y: 30 }, 6, true)).toBeUndefined();
      // A player: only drawings made by players, though the GM's is nearer (38 from the player's edge).
      expect(strokeAt([gms, players], { x: 50, y: 2 }, 40, false)?.id).toBe('player');
    });

    it('finds the drawings with any part in a box, a dot too, of those the viewer may change', () => {
      const rect = { left: 40, top: -10, right: 60, bottom: 10 };
      expect(strokesTouching([gms, players, dot], rect, true).map((s) => s.id)).toEqual(['gm']);
      expect(strokesTouching([gms, players, dot], rect, false)).toEqual([]);
      const all = { left: -10, top: -10, right: 400, bottom: 400 };
      expect(strokesTouching([gms, players, dot], all, false).map((s) => s.id)).toEqual([
        'player',
        'dot',
      ]);
    });
  });

  describe('wallsTouching', () => {
    const rect = { left: 100, top: 100, right: 200, bottom: 200 };
    const ids = (walls: Wall[]) => wallsTouching(walls, rect).map((w) => w.id);

    it('finds the walls, doors and windows with any part in the box', () => {
      expect(
        ids([
          wall('inside', 'WALL', 120, 120, 180, 120),
          wall('across', 'DOOR', 0, 150, 300, 150),
          wall('one end in', 'WINDOW', 150, 150, 400, 400),
          // Across the corner at (100, 100), through (110, 110).
          wall('diagonal through', 'WALL', 50, 170, 170, 50),
          wall('on its edge', 'WALL', 100, 0, 100, 300),
        ]),
      ).toEqual(['inside', 'across', 'one end in', 'diagonal through', 'on its edge']);
    });

    it('leaves out those that pass by', () => {
      expect(
        ids([
          wall('above', 'WALL', 0, 50, 300, 50),
          // Its line passes the corner at (100, 100) on the outside.
          wall('past the corner', 'WALL', 0, 120, 120, 0),
          wall('beside', 'DOOR', 250, 0, 250, 300),
        ]),
      ).toEqual([]);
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
      expect(taken[0].segments[0]).toBe(walls[0]);
    });

    it('with Shift takes only the stretch of the nearest plain wall between the walls crossing it', () => {
      const taken = wallsToErase(walls, { x: 160, y: 2 }, 8, true, new Set());
      expect(taken).toHaveLength(1);
      expect(taken[0].wall.id).toBe('long');
      expect(taken[0].segments[0]).toMatchObject({ x1: 100, y1: 0, x2: 200, y2: 0 });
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
