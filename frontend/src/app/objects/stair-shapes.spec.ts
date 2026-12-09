import { describe, expect, it } from 'vitest';
import {
  along,
  Hand,
  inside,
  isSpiral,
  pathLength,
  WIDEST_PILLAR,
  Pt,
  spiralSteps,
  StairPlan,
  stairPlan,
  StairShape,
  straightSteps,
  subPath,
  turnSteps,
} from './stair-shapes';

const SIZES = { width: 1, length: 2, second: 1, diameter: 2, pillar: 0.15 };
const SHAPES: StairShape[] = ['straight', 'quarter', 'lTurn', 'spiral', 'spiralThreeQuarter'];
const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;

/** Whether the point lies on the outline's edge. */
function onOutline(outline: Pt[], p: Pt): boolean {
  return outline.some((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
    const l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    return Math.abs(cross) < 1e-6 && dot >= -1e-9 && dot <= l + 1e-9;
  });
}

/** The middle of the outline's corners. */
const middleOf = (outline: Pt[]): Pt => ({
  x: outline.reduce((s, p) => s + p.x, 0) / outline.length,
  y: outline.reduce((s, p) => s + p.y, 0) / outline.length,
});

describe('the shapes of stairs', () => {
  it.each(
    SHAPES.flatMap((shape) => (['right', 'left'] as Hand[]).map((hand) => [shape, hand] as const)),
  )('lays out %s (%s) as steps within its size, each joined to the one before', (shape, hand) => {
    const plan = stairPlan(shape, hand, SIZES);
    expect(plan.treads.length).toBeGreaterThan(2);
    for (const tread of plan.treads) {
      for (const p of tread.outline) {
        expect(p.x).toBeGreaterThanOrEqual(-1e-9);
        expect(p.x).toBeLessThanOrEqual(plan.width + 1e-9);
        expect(p.y).toBeGreaterThanOrEqual(-1e-9);
        expect(p.y).toBeLessThanOrEqual(plan.height + 1e-9);
      }
    }
    expect(plan.treads[0].front).toBeNull();
    plan.treads.slice(1).forEach((tread, i) => {
      // The edge a step shares with the one before lies on both.
      const [a, b] = tread.front!;
      expect(onOutline(tread.outline, a) && onOutline(tread.outline, b)).toBe(true);
      expect(onOutline(plan.treads[i].outline, a) && onOutline(plan.treads[i].outline, b)).toBe(
        true,
      );
    });
  });

  it.each(SHAPES)('walks %s from its first step to its last', (shape) => {
    const plan = stairPlan(shape, 'right', SIZES);
    const first = plan.treads[0].outline;
    const last = plan.treads[plan.treads.length - 1].outline;
    const start = along(plan.path, 0.01).at;
    const end = along(plan.path, pathLength(plan.path) - 0.01).at;
    expect(inside(first, start.x, start.y)).toBe(true);
    expect(inside(last, end.x, end.y)).toBe(true);
  });

  it('runs a straight flight up the picture, three steps a square', () => {
    const plan = stairPlan('straight', 'left', { ...SIZES, width: 2, length: 3 });
    expect(plan).toMatchObject({ width: 2, height: 3, flight: 2, post: null });
    expect(plan.treads).toHaveLength(9);
    expect(plan.path).toEqual([
      { x: 1, y: 3 },
      { x: 1, y: 0 },
    ]);
    // Turning means nothing to it.
    expect(plan).toEqual(stairPlan('straight', 'right', { ...SIZES, width: 2, length: 3 }));
  });

  it('turns a quarter turn round the inner corner at the top, leaving through the side', () => {
    const plan = stairPlan('quarter', 'right', { ...SIZES, width: 1, length: 3 });
    expect(plan).toMatchObject({ width: 1, height: 3, flight: 1 });
    // Six straight steps up to the turn, then four fanning round its inner corner (the right side's middle).
    expect(plan.treads).toHaveLength(straightSteps(2) + turnSteps(1));
    for (const tread of plan.treads.slice(6)) {
      expect(tread.outline[0]).toEqual({ x: 1, y: 1 });
    }
    // The last step's far edge is the right side, above the corner: it is left that way.
    const last = plan.treads[plan.treads.length - 1].outline;
    expect(last.some((p) => near(p, { x: 1, y: 0 }))).toBe(true);
    const end = plan.path[plan.path.length - 1];
    expect(end.x).toBeCloseTo(1);
    expect(end.y).toBeCloseTo(0.5);
  });

  it('turns no shorter than its width', () => {
    const plan = stairPlan('quarter', 'right', { ...SIZES, width: 2, length: 1 });
    expect(plan.height).toBe(2);
    expect(plan.treads).toHaveLength(turnSteps(2));
  });

  it('cuts the outer corner of an L-turn and runs its second flight to the side', () => {
    const plan = stairPlan('lTurn', 'right', { ...SIZES, second: 2 });
    expect(plan).toMatchObject({ width: 3, height: 2, flight: 1 });
    const corners = plan.treads.flatMap((t) => t.outline);
    expect(corners.some((p) => near(p, { x: 0, y: 0 }))).toBe(false);
    expect(corners.some((p) => near(p, { x: 0, y: 0.5 }))).toBe(true);
    expect(plan.treads).toHaveLength(straightSteps(1) + turnSteps(1) + straightSteps(2));
    expect(plan.path[plan.path.length - 1]).toEqual({ x: 3, y: 0.5 });
  });

  it('mirrors a left turn', () => {
    const right = stairPlan('lTurn', 'right', SIZES);
    const left = stairPlan('lTurn', 'left', SIZES);
    expect(left.treads[3].outline).toEqual(
      right.treads[3].outline.map((p) => ({ x: right.width - p.x, y: p.y })),
    );
    expect(left.path[left.path.length - 1].x).toBeCloseTo(0);
  });

  it('turns a whole spiral round its post, a step left out at the bottom where it is entered', () => {
    const plan = stairPlan('spiral', 'right', SIZES);
    expect(plan.width).toBe(2);
    expect(plan.flight).toBeCloseTo(0.85);
    expect(plan.post).toEqual({ x: 1, y: 1, r: 0.15 });
    expect(spiralSteps(2)).toBe(16);
    expect(plan.treads).toHaveLength(15);
    // Straight down from the post, nothing: the way in.
    expect(plan.treads.some((t) => inside(t.outline, 1, 1.8))).toBe(false);
    // The first step is just left of it (turning right, clockwise), the last just right.
    expect(middleOf(plan.treads[0].outline).x).toBeLessThan(1);
    expect(middleOf(plan.treads[14].outline).x).toBeGreaterThan(1);
  });

  it('turns three quarters from the left round the top to the bottom, the bottom left open', () => {
    const plan = stairPlan('spiralThreeQuarter', 'right', SIZES);
    expect(plan.treads).toHaveLength(12);
    expect(plan.treads.some((t) => inside(t.outline, 0.5, 1.5))).toBe(false);
    expect(plan.path[0].x).toBeLessThan(1);
    expect(plan.path[0].y).toBeCloseTo(1);
    const end = plan.path[plan.path.length - 1];
    expect(end.x).toBeCloseTo(1);
    expect(end.y).toBeGreaterThan(1);
    // Turning left, it starts on the right and leaves the bottom right open.
    const left = stairPlan('spiralThreeQuarter', 'left', SIZES);
    expect(left.path[0].x).toBeGreaterThan(1);
    expect(left.treads.some((t) => inside(t.outline, 1.5, 1.5))).toBe(false);
  });

  it('has more steps to a larger spiral, never fewer than 12 a turn', () => {
    expect(spiralSteps(1)).toBe(12);
    expect(spiralSteps(3)).toBe(24);
    expect(spiralSteps(3) % 4).toBe(0);
    expect(stairPlan('spiralThreeQuarter', 'right', { ...SIZES, diameter: 3 }).treads).toHaveLength(
      18,
    );
  });

  it('turns round a pillar as thick as asked, none at 0, leaving its steps room', () => {
    const thick = stairPlan('spiral', 'right', { ...SIZES, pillar: 0.5 });
    expect(thick.post).toEqual({ x: 1, y: 1, r: 0.5 });
    expect(thick.flight).toBeCloseTo(0.5);
    // The steps start at the pillar's side.
    expect(
      Math.hypot(thick.treads[0].outline[0].x - 1, thick.treads[0].outline[0].y - 1),
    ).toBeCloseTo(0.5);
    // The line walked runs half way between the pillar and the edge.
    expect(Math.hypot(thick.path[0].x - 1, thick.path[0].y - 1)).toBeCloseTo(0.75);
    const none = stairPlan('spiralThreeQuarter', 'right', { ...SIZES, pillar: 0 });
    expect(none.post).toBeNull();
    expect(none.flight).toBe(1);
    expect(stairPlan('spiral', 'right', { ...SIZES, pillar: 3 }).post!.r).toBe(WIDEST_PILLAR);
  });

  it('tells the spirals apart', () => {
    expect(SHAPES.filter(isSpiral)).toEqual(['spiral', 'spiralThreeQuarter']);
  });

  describe('lines', () => {
    const line: Pt[] = [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 4 },
    ];

    it('measures them', () => {
      expect(pathLength(line)).toBe(7);
    });

    it('finds a point along them, and which way they run there', () => {
      expect(along(line, 1)).toEqual({ at: { x: 1, y: 0 }, direction: { x: 1, y: 0 } });
      expect(along(line, 5)).toEqual({ at: { x: 3, y: 2 }, direction: { x: 0, y: 1 } });
      expect(along(line, 99).at).toEqual({ x: 3, y: 4 });
    });

    it('takes part of one, backwards when asked', () => {
      expect(subPath(line, 2, 5)).toEqual([
        { x: 2, y: 0 },
        { x: 3, y: 0 },
        { x: 3, y: 2 },
      ]);
      expect(subPath(line, 5, 2)).toEqual([
        { x: 3, y: 2 },
        { x: 3, y: 0 },
        { x: 2, y: 0 },
      ]);
    });

    it('tells inside from outside', () => {
      const square: Pt[] = [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ];
      expect(inside(square, 0.5, 0.5)).toBe(true);
      expect(inside(square, 1.5, 0.5)).toBe(false);
    });
  });

  it('keeps every plan the same for the same sizes', () => {
    const plans: StairPlan[] = SHAPES.map((shape) => stairPlan(shape, 'right', SIZES));
    expect(SHAPES.map((shape) => stairPlan(shape, 'right', SIZES))).toEqual(plans);
  });
});
