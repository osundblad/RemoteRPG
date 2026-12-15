import { describe, expect, it } from 'vitest';
import { Floor, Stroke, Wall } from '../../core/models';
import { hexCorners, hexSideMiddles } from '../../core/hexes';
import { circleOf, lockAngle, nearestLineEnd, snapToWallGrid, WALL_SNAP } from './segment-points';

const walls: Wall[] = [
  {
    id: 'w',
    kind: 'WALL',
    x1: 0,
    y1: 0,
    x2: 140,
    y2: 0,
    doorOpen: false,
    revealed: false,
    color: null,
  },
];
const strokes: Stroke[] = [
  {
    id: 's',
    color: '#000000',
    width: 4,
    points: [300, 300, 310, 320, 400, 300],
    playerDrawn: false,
    authorParticipantId: null,
  },
];

describe('segment points', () => {
  describe('snapToWallGrid', () => {
    it('puts a point on the nearest half-square corner', () => {
      expect(WALL_SNAP).toBe(35);
      expect(snapToWallGrid({ x: 50, y: 20 }, false)).toEqual({ x: 35, y: 35 });
      expect(snapToWallGrid({ x: 53, y: 106 }, false)).toEqual({ x: 70, y: 105 });
    });

    it('placed freely, only rounds to whole board pixels', () => {
      expect(snapToWallGrid({ x: 50.4, y: 20.6 }, true)).toEqual({ x: 50, y: 21 });
    });

    it('on a hex map puts a point on the nearest corner or side middle of a hex, freely only rounds', () => {
      const corner = hexCorners('HEX_FLAT', { q: 2, r: 2 })[3];
      expect(snapToWallGrid({ x: corner.x + 4, y: corner.y - 3 }, false, 'HEX_FLAT')).toEqual(
        corner,
      );
      const middle = hexSideMiddles('HEX_POINTY', { q: 1, r: 4 })[0];
      expect(snapToWallGrid({ x: middle.x, y: middle.y + 5 }, false, 'HEX_POINTY')).toEqual(middle);
      expect(snapToWallGrid({ x: 50.4, y: 20.6 }, true, 'HEX_FLAT')).toEqual({ x: 50, y: 21 });
    });
  });

  describe('lockAngle', () => {
    it('keeps a segment horizontal, vertical or at 45 degrees', () => {
      expect(lockAngle({ x: 0, y: 0 }, { x: 100, y: 8 })).toEqual({ x: 100, y: 0 });
      expect(lockAngle({ x: 0, y: 0 }, { x: -6, y: 90 })).toEqual({ x: 0, y: 90 });
      const diagonal = lockAngle({ x: 10, y: 10 }, { x: 110, y: 100 });
      expect(diagonal.x - 10).toBe(diagonal.y - 10);
    });
  });

  describe('nearestLineEnd', () => {
    it('is a wall’s end or a floor’s corner for a floor', () => {
      const board = {
        walls: [{ x1: 0, y1: 0, x2: 140, y2: 0 } as Wall],
        strokes: [],
        floors: [{ points: [300, 300, 400, 300, 400, 400] } as unknown as Floor],
      };
      expect(nearestLineEnd('floor', board, { x: 135, y: 6 }, 12, null)).toEqual({ x: 140, y: 0 });
      expect(nearestLineEnd('floor', board, { x: 401, y: 396 }, 12, null)).toEqual({
        x: 400,
        y: 400,
      });
      expect(nearestLineEnd('wall', board, { x: 401, y: 396 }, 12, null)).toBeNull();
    });

    it('snaps a wall point to the nearest end of a wall within reach', () => {
      const board = { walls, strokes };
      expect(nearestLineEnd('wall', board, { x: 135, y: 6 }, 12, null)).toEqual({ x: 140, y: 0 });
      expect(nearestLineEnd('wall', board, { x: 70, y: 0 }, 12, null)).toBeNull();
    });

    it('snaps a line point to the first or last point of a drawing, not one in between', () => {
      const board = { walls, strokes };
      expect(nearestLineEnd('line', board, { x: 398, y: 305 }, 12, null)).toEqual({
        x: 400,
        y: 300,
      });
      expect(nearestLineEnd('line', board, { x: 310, y: 318 }, 12, null)).toBeNull();
      expect(nearestLineEnd('line', board, { x: 135, y: 6 }, 12, null)).toBeNull();
    });

    it('never snaps back onto the point being drawn from', () => {
      const board = { walls, strokes };
      expect(nearestLineEnd('wall', board, { x: 135, y: 6 }, 12, { x: 140, y: 0 })).toBeNull();
    });
  });

  describe('circleOf', () => {
    it('rings the centre through the edge point', () => {
      const ring = circleOf({ x: 100, y: 100 }, { x: 240, y: 100 });
      expect(ring.length).toBeGreaterThan(0);
      ring.forEach((s) => expect(Math.hypot(s.x1 - 100, s.y1 - 100)).toBeCloseTo(140));
    });
  });
});
