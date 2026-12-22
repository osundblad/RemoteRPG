import { describe, expect, it } from 'vitest';
import type { MapObject } from '../core/models';
import { crossesItself, inPolygon, signedArea } from './floor-geometry';
import { circleSegments } from './geometry';
import type { Point } from '../core/point';
import { roomOutline } from './room-outline';

interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
const line = (x1: number, y1: number, x2: number, y2: number): Line => ({ x1, y1, x2, y2 });
const box = (x1: number, y1: number, x2: number, y2: number): Line[] => [
  line(x1, y1, x2, y1),
  line(x2, y1, x2, y2),
  line(x2, y2, x1, y2),
  line(x1, y2, x1, y1),
];

/** The outline's corners in an order that does not depend on where it starts or which way it runs. */
const corners = (outline: Point[] | null) => outline && outline.map((p) => `${p.x},${p.y}`).sort();
const area = (outline: Point[] | null) => outline && Math.abs(signedArea(outline));

describe('roomOutline', () => {
  it('is the walls of a room, from anywhere in it', () => {
    const room = box(0, 0, 350, 210);
    for (const p of [
      { x: 1, y: 1 },
      { x: 175, y: 100 },
      { x: 349, y: 209 },
    ]) {
      expect(corners(roomOutline(p, room))).toEqual(['0,0', '0,210', '350,0', '350,210']);
    }
    expect(roomOutline({ x: -5, y: 100 }, room)).toBeNull();
  });

  it('is not found in an open room, or without walls', () => {
    expect(roomOutline({ x: 100, y: 100 }, box(0, 0, 350, 210).slice(1))).toBeNull();
    expect(roomOutline({ x: 100, y: 100 }, [])).toBeNull();
    // A gap of a whole square, as of a doorway without a door.
    const gap = [line(0, 0, 140, 0), line(210, 0, 350, 0), ...box(0, 0, 350, 210).slice(1)];
    expect(roomOutline({ x: 100, y: 100 }, gap)).toBeNull();
  });

  it('has a door (a wall like any other here) close it', () => {
    const walls = [
      line(0, 0, 140, 0),
      line(140, 0, 210, 0),
      line(210, 0, 350, 0),
      ...box(0, 0, 350, 210).slice(1),
    ];
    expect(corners(roomOutline({ x: 100, y: 100 }, walls))).toEqual([
      '0,0',
      '0,210',
      '350,0',
      '350,210',
    ]);
  });

  it('is one of the rooms that a wall between them divides, met in a T or crossed', () => {
    const tee = [...box(0, 0, 350, 210), line(140, 0, 140, 210)];
    expect(corners(roomOutline({ x: 10, y: 10 }, tee))).toEqual([
      '0,0',
      '0,210',
      '140,0',
      '140,210',
    ]);
    expect(area(roomOutline({ x: 300, y: 10 }, tee))).toBe(210 * 210);
    const crossed = [...box(0, 0, 350, 210), line(140, -70, 140, 300), line(-50, 70, 400, 70)];
    expect(corners(roomOutline({ x: 10, y: 10 }, crossed))).toEqual([
      '0,0',
      '0,70',
      '140,0',
      '140,70',
    ]);
    expect(area(roomOutline({ x: 300, y: 200 }, crossed))).toBe(210 * 140);
  });

  it('closes small gaps, between ends and to a wall, drawn to the grid', () => {
    const walls = [
      line(0, 0, 348, 2),
      line(350, 0, 350, 206),
      line(350, 210, 3, 210),
      line(0, 210, 0, 4),
    ];
    expect(corners(roomOutline({ x: 100, y: 100 }, walls))).toEqual([
      '0,0',
      '0,210',
      '350,0',
      '350,210',
    ]);
    const tee = [...box(0, 0, 350, 210), line(140, 5, 140, 205)];
    expect(area(roomOutline({ x: 10, y: 100 }, tee))).toBeLessThan(140 * 210 + 800);
  });

  it('runs under walls that end in the room, and what stands free in it or on a stalk', () => {
    const room = box(0, 0, 700, 700);
    const whole = ['0,0', '0,700', '700,0', '700,700'];
    expect(corners(roomOutline({ x: 10, y: 10 }, [...room, line(0, 350, 350, 350)]))).toEqual(
      whole,
    );
    const pillar = [...room, ...box(280, 280, 420, 420)];
    expect(corners(roomOutline({ x: 10, y: 10 }, pillar))).toEqual(whole);
    expect(corners(roomOutline({ x: 10, y: 10 }, [...pillar, line(0, 350, 280, 350)]))).toEqual(
      whole,
    );
    // In the pillar it is the pillar's.
    expect(area(roomOutline({ x: 350, y: 350 }, pillar))).toBe(140 * 140);
  });

  it('follows slanting and round walls', () => {
    const ring = circleSegments(350, 350, 280, 35);
    const outline = roomOutline({ x: 350, y: 350 }, ring)!;
    expect(outline.length).toBe(ring.length);
    expect(area(outline)! / (Math.PI * 280 * 280)).toBeCloseTo(1, 1);
    const slant = [
      line(0, 0, 210, 0),
      line(210, 0, 350, 140),
      line(350, 140, 0, 350),
      line(0, 350, 0, 0),
    ];
    expect(corners(roomOutline({ x: 50, y: 50 }, slant))).toEqual([
      '0,0',
      '0,350',
      '210,0',
      '350,140',
    ]);
  });

  it('is taken coarser when it has more corners than a floor may have', () => {
    const at = (i: number) => ({
      x: 3500 + Math.cos((i * Math.PI) / 250) * 3400,
      y: 3500 + Math.sin((i * Math.PI) / 250) * 3400,
    });
    const ring = Array.from({ length: 500 }, (_, i) =>
      line(at(i).x, at(i).y, at(i + 1).x, at(i + 1).y),
    );
    const outline = roomOutline({ x: 3500, y: 3500 }, ring)!;
    expect(outline.length).toBeLessThanOrEqual(200);
    expect(area(outline)! / (Math.PI * 3400 * 3400)).toBeCloseTo(1, 1);
  });

  describe('with objects that block the view', () => {
    const object = (extra: Partial<MapObject>): MapObject =>
      ({
        x: 350,
        y: 105,
        width: 1,
        height: 3,
        rotation: 0,
        round: false,
        blocksVision: true,
        visionLimit: null,
        ...extra,
      }) as MapObject;

    it('counts them where the walls alone close nothing, as with the obstacles of an imported map', () => {
      const open = box(0, 0, 350, 210).filter((_, i) => i !== 1);
      expect(roomOutline({ x: 100, y: 100 }, open)).toBeNull();
      const outline = roomOutline({ x: 100, y: 100 }, open, [object({})])!;
      expect(corners(outline)).toEqual(['0,0', '0,210', '315,0', '315,210']);
      const turned = roomOutline({ x: 100, y: 100 }, open, [
        object({ width: 3, height: 1, rotation: 90 }),
      ]);
      expect(area(turned)).toBeCloseTo(area(outline)!, 3);
      expect(roomOutline({ x: 100, y: 100 }, open, [object({ blocksVision: false })])).toBeNull();
      expect(roomOutline({ x: 100, y: 100 }, open, [object({ visionLimit: 1 })])).toBeNull();
    });

    it('runs under them where the walls close the room', () => {
      const bookcase = object({ x: 0, round: true, width: 2, height: 2 });
      expect(area(roomOutline({ x: 200, y: 100 }, box(0, 0, 350, 210), [bookcase]))).toBe(
        350 * 210,
      );
    });
  });

  it('is quick among as many walls as a map may have', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const walls = Array.from({ length: 2000 }, () => {
      const x = random() * 7000;
      const y = random() * 7000;
      const a = random() * Math.PI;
      return line(x, y, x + Math.cos(a) * 300, y + Math.sin(a) * 300);
    });
    const started = performance.now();
    for (let i = 0; i < 5; i++) {
      const p = { x: random() * 7000, y: random() * 7000 };
      const outline = roomOutline(p, walls);
      if (outline) {
        expect(inPolygon(outline, p)).toBe(true);
        expect(crossesItself(outline)).toBe(false);
      }
    }
    expect((performance.now() - started) / 5).toBeLessThan(2000);
  });
});
