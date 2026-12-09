import { describe, expect, it } from 'vitest';
import {
  along,
  Hand,
  inside,
  isSpiral,
  pathLength,
  PILLAR_PIECES,
  planWalls,
  spiralTurn,
  WIDEST_PILLAR,
  Pt,
  spiralSteps,
  StairPlan,
  stairPlan,
  StairShape,
  straightSteps,
  subPath,
  turnSteps,
  upDownSplit,
} from './stair-shapes';

const SIZES = {
  width: 1,
  length: 2,
  second: 1,
  diameter: 2,
  pillar: 0.15,
  openFrom: 165,
  openTo: 195,
};
/** A spiral open from the right round to the bottom: three quarters of a turn of steps. */
const THREE_QUARTERS = { ...SIZES, openFrom: 90, openTo: 180 };
const SHAPES: StairShape[] = ['straight', 'quarter', 'lTurn', 'spiral'];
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

  it('turns a spiral round its pillar, the steps going round all but its opening', () => {
    const plan = stairPlan('spiral', 'right', SIZES);
    expect(plan.width).toBe(2);
    expect(plan.flight).toBeCloseTo(0.85);
    expect(plan.post).toEqual({ x: 1, y: 1, r: 0.15 });
    expect(spiralSteps(2)).toBe(16);
    // Open from 165 to 195 degrees: a step's room at the bottom, the way in.
    expect(plan.treads).toHaveLength(15);
    expect(plan.treads.some((t) => inside(t.outline, 1, 1.8))).toBe(false);
    // Turning right it is walked clockwise, from the opening's end: the first step just left of it, the last just
    // right.
    expect(middleOf(plan.treads[0].outline).x).toBeLessThan(1);
    expect(middleOf(plan.treads[14].outline).x).toBeGreaterThan(1);
  });

  it('opens where its angles say, clockwise from straight up', () => {
    const plan = stairPlan('spiral', 'right', THREE_QUARTERS);
    expect(plan.treads).toHaveLength(12);
    // From the right round to the bottom: the bottom right is open, the rest is steps.
    expect(plan.treads.some((t) => inside(t.outline, 1.5, 1.5))).toBe(false);
    for (const [x, y] of [
      [0.5, 1.5],
      [0.5, 0.5],
      [1.5, 0.5],
    ]) {
      expect(plan.treads.some((t) => inside(t.outline, x, y))).toBe(true);
    }
    // Walked from the bottom, clockwise round the left and the top, to the right.
    expect(plan.path[0].x).toBeCloseTo(1);
    expect(plan.path[0].y).toBeGreaterThan(1);
    const end = plan.path[plan.path.length - 1];
    expect(end.x).toBeGreaterThan(1);
    expect(end.y).toBeCloseTo(1);
    // The opening may run past straight up.
    const top = stairPlan('spiral', 'right', { ...SIZES, openFrom: 315, openTo: 45 });
    expect(top.treads.some((t) => inside(t.outline, 1, 0.2))).toBe(false);
    expect(top.treads.some((t) => inside(t.outline, 1, 1.8))).toBe(true);
  });

  it('walks a spiral turning left the other way round, over the same steps', () => {
    const right = stairPlan('spiral', 'right', THREE_QUARTERS);
    const left = stairPlan('spiral', 'left', THREE_QUARTERS);
    expect(left.treads.map((t) => t.outline)).toEqual(right.treads.map((t) => t.outline).reverse());
    expect(left.path).toEqual([...right.path].reverse());
    expect(left.entry).toEqual(right.exit);
    expect(left.exit).toEqual(right.entry);
  });

  it('measures how far its steps go round, a whole turn without an opening', () => {
    expect(spiralTurn(90, 180)).toBe(270);
    expect(spiralTurn(165, 195)).toBe(330);
    expect(spiralTurn(315, 45)).toBe(270);
    expect(spiralTurn(0, 360)).toBe(360);
    expect(spiralTurn(200, 200)).toBe(360);
    expect(stairPlan('spiral', 'right', { ...SIZES, openFrom: 0, openTo: 0 }).treads).toHaveLength(
      16,
    );
  });

  it('parts a flight going up and down half way along, the way up the first half', () => {
    expect(upDownSplit(15)).toBe(8);
    expect(upDownSplit(12)).toBe(6);
  });

  it('has more steps to a larger spiral, never fewer than 12 a turn', () => {
    expect(spiralSteps(1)).toBe(12);
    expect(spiralSteps(3)).toBe(24);
    expect(spiralSteps(3) % 4).toBe(0);
    expect(stairPlan('spiral', 'right', { ...THREE_QUARTERS, diameter: 3 }).treads).toHaveLength(
      18,
    );
    // Never fewer than three, however small the turn.
    expect(stairPlan('spiral', 'right', { ...SIZES, openFrom: 10, openTo: 0 }).treads).toHaveLength(
      3,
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
    const none = stairPlan('spiral', 'right', { ...THREE_QUARTERS, pillar: 0 });
    expect(none.post).toBeNull();
    expect(none.flight).toBe(1);
    expect(stairPlan('spiral', 'right', { ...SIZES, pillar: 3 }).post!.r).toBe(WIDEST_PILLAR);
  });

  it('tells the spiral apart', () => {
    expect(SHAPES.filter(isSpiral)).toEqual(['spiral']);
  });

  describe('walls', () => {
    const length = (walls: [Pt, Pt][]) =>
      walls.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0);
    const has = (walls: [Pt, Pt][], a: Pt, b: Pt) =>
      walls.some(([p, q]) => (near(p, a) && near(q, b)) || (near(p, b) && near(q, a)));

    it('runs along both sides of a straight flight, its ends open', () => {
      const walls = planWalls(stairPlan('straight', 'right', SIZES));
      expect(walls).toHaveLength(2);
      expect(has(walls, { x: 0, y: 0 }, { x: 0, y: 2 })).toBe(true);
      expect(has(walls, { x: 1, y: 0 }, { x: 1, y: 2 })).toBe(true);
    });

    it('goes round a quarter turn, open at its foot and where it leaves through the side', () => {
      const walls = planWalls(stairPlan('quarter', 'right', { ...SIZES, length: 3 }));
      // The left side, the top and the right side below the turn, each one wall.
      expect(walls).toHaveLength(3);
      expect(has(walls, { x: 0, y: 0 }, { x: 0, y: 3 })).toBe(true);
      expect(has(walls, { x: 0, y: 0 }, { x: 1, y: 0 })).toBe(true);
      expect(has(walls, { x: 1, y: 1 }, { x: 1, y: 3 })).toBe(true);
    });

    it('goes round an L-turn, its corner cut, open at both ends', () => {
      const walls = planWalls(stairPlan('lTurn', 'right', { ...SIZES, second: 2 }));
      expect(walls).toHaveLength(5);
      expect(has(walls, { x: 0, y: 0.5 }, { x: 0.5, y: 0 })).toBe(true);
      expect(has(walls, { x: 0.5, y: 0 }, { x: 3, y: 0 })).toBe(true);
      expect(has(walls, { x: 1, y: 1 }, { x: 3, y: 1 })).toBe(true);
      expect(length(walls)).toBeCloseTo(1.5 + Math.SQRT1_2 + 2.5 + 2 + 1);
    });

    it('mirrors a left turn’s', () => {
      const left = planWalls(stairPlan('lTurn', 'left', SIZES));
      expect(has(left, { x: 2, y: 0.5 }, { x: 1.5, y: 0 })).toBe(true);
    });

    it('goes round a spiral and its pillar, open at both ends of its steps', () => {
      const plan = stairPlan('spiral', 'right', { ...THREE_QUARTERS, pillar: 0.5 });
      const walls = planWalls(plan);
      // Three quarters of the edge, as the short pieces the steps are drawn with, and the whole pillar.
      expect(length(walls)).toBeCloseTo(0.75 * 2 * Math.PI + 2 * Math.PI * 0.5, 1);
      // The pillar all the way round, past the opening too, as a wall of its own.
      const round = walls.filter(
        ([a, b]) =>
          Math.abs(Math.hypot(a.x - 1, a.y - 1) - 0.5) < 1e-6 &&
          Math.abs(Math.hypot(b.x - 1, b.y - 1) - 0.5) < 1e-6,
      );
      expect(round).toHaveLength(PILLAR_PIECES);
      expect(length(round)).toBeCloseTo(Math.PI, 1);
      // In the open bottom right quarter too.
      expect(round.some(([a]) => a.x > 1.3 && a.y > 1.3)).toBe(true);
      expect(has(walls, ...plan.entry)).toBe(false);
      expect(has(walls, ...plan.exit)).toBe(false);
      // Without a pillar, only the edge.
      const bare = planWalls(stairPlan('spiral', 'right', { ...THREE_QUARTERS, pillar: 0 }));
      expect(length(bare)).toBeCloseTo(0.75 * 2 * Math.PI, 1);
    });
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
