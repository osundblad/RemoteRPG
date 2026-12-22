import { describe, expect, it } from 'vitest';
import { objectBounds, objectOutline, objectRect, rotatedHalfExtents } from './object-footprint';

const S = 70;

describe('rotatedHalfExtents', () => {
  it('is half the box around an object as it is turned', () => {
    expect(rotatedHalfExtents({ width: 2, height: 1, rotation: 0 }, S)).toEqual({
      halfWidth: 70,
      halfHeight: 35,
    });
    const turned = rotatedHalfExtents({ width: 2, height: 1, rotation: 90 }, S);
    expect(turned.halfWidth).toBeCloseTo(35);
    expect(turned.halfHeight).toBeCloseTo(70);
  });
});

describe('objectBounds', () => {
  const square = 70;
  const house = { x: 700, y: 350, width: 4, height: 2, rotation: 0, round: false };

  it('is the rectangle when not turned, and swaps its sides at a quarter turn', () => {
    expect(objectBounds(house, square)).toEqual({ left: 560, top: 280, right: 840, bottom: 420 });
    const sideways = objectBounds({ ...house, rotation: 90 }, square);
    expect(sideways.left).toBeCloseTo(630);
    expect(sideways.top).toBeCloseTo(210);
    expect(sideways.right).toBeCloseTo(770);
    expect(sideways.bottom).toBeCloseTo(490);
  });

  it('holds every corner of a house turned any way', () => {
    const turned = { ...house, rotation: 30 };
    const bounds = objectBounds(turned, square);
    const half = Math.hypot(140, 70);
    expect(bounds.right - 700).toBeLessThanOrEqual(half);
    expect(bounds.right - 700).toBeCloseTo(
      140 * Math.cos(Math.PI / 6) + 70 * Math.sin(Math.PI / 6),
    );
    expect(bounds.bottom - 350).toBeCloseTo(
      140 * Math.sin(Math.PI / 6) + 70 * Math.cos(Math.PI / 6),
    );
  });

  it('is the square around the disc of a round object', () => {
    expect(
      objectBounds({ x: 0, y: 0, width: 3, height: 1, rotation: 45, round: true }, square),
    ).toEqual({
      left: -105,
      top: -105,
      right: 105,
      bottom: 105,
    });
  });

  it('is the box of rotatedHalfExtents around the center for an object that is not round', () => {
    const turned = { ...house, rotation: 30 };
    const { halfWidth, halfHeight } = rotatedHalfExtents(turned, square);
    expect(objectBounds(turned, square)).toEqual({
      left: 700 - halfWidth,
      top: 350 - halfHeight,
      right: 700 + halfWidth,
      bottom: 350 + halfHeight,
    });
  });
});

describe('objectRect', () => {
  it('is the box the object covers, turned', () => {
    expect(objectRect({ x: 0, y: 0, width: 2, height: 1, rotation: 0 })).toEqual({
      x: -S,
      y: -S / 2,
      width: 2 * S,
      height: S,
    });
    const turned = objectRect({ x: 0, y: 0, width: 2, height: 1, rotation: 90 });
    expect(turned.width).toBeCloseTo(S);
    expect(turned.height).toBeCloseTo(2 * S);
  });
});

describe('objectOutline', () => {
  const table = { x: 140, y: 70, width: 2, height: 1, rotation: 0, round: false };

  it('is the corners of the rectangle, in order round it', () => {
    expect(objectOutline(table, S)).toEqual([
      { x: 70, y: 35 },
      { x: 210, y: 35 },
      { x: 210, y: 105 },
      { x: 70, y: 105 },
    ]);
  });

  it('turns the corners about the center', () => {
    const corners = objectOutline({ ...table, rotation: 90 }, S);
    expect(corners).toHaveLength(4);
    expect(corners[0].x).toBeCloseTo(175);
    expect(corners[0].y).toBeCloseTo(0);
    expect(corners[2].x).toBeCloseTo(105);
    expect(corners[2].y).toBeCloseTo(140);
  });

  it('takes a round object as a disc of 24 corners, its width across', () => {
    const disc = objectOutline({ ...table, round: true }, S);
    expect(disc).toHaveLength(24);
    for (const p of disc) {
      expect(Math.hypot(p.x - 140, p.y - 70)).toBeCloseTo(70);
    }
  });
});
