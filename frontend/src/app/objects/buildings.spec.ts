import { describe, expect, it } from 'vitest';
import { BUILDINGS, ROOFS, roofShapeOf, WALLS } from './buildings';
import { HouseShape } from './generated-house';
import { logGaps, LOG_WOOD, roofHoles } from './generated-roof';
import { insideObject } from '../board/geometry';
import { designText, rectangle } from './building-design';
import { pathPoints, placedPoints, recordingContext } from '../../testing/recording-context';
import { PX_PER_SQUARE, Settings } from './object-generator';

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);

/** The middle of a hole and how far its edge reaches from it. */
function extent(hole: { x: number; y: number }[]) {
  const x = hole.reduce((t, p) => t + p.x, 0) / hole.length;
  const y = hole.reduce((t, p) => t + p.y, 0) / hole.length;
  return { x, y, r: Math.max(...hole.map((p) => Math.hypot(p.x - x, p.y - y))) };
}

describe('roofHoles', () => {
  const length = 8 * PX_PER_SQUARE;
  const breadth = 5 * PX_PER_SQUARE;
  const eave = 10;

  it('is the same for the same seed and different for others', () => {
    expect(roofHoles(length, breadth, eave, 5)).toEqual(roofHoles(length, breadth, eave, 5));
    expect(roofHoles(length, breadth, eave, 6)).not.toEqual(roofHoles(length, breadth, eave, 5));
  });

  it('makes a random number of holes, more on a big roof, at least one on a small one', () => {
    const counts = SEEDS.map((seed) => roofHoles(length, breadth, eave, seed).length);
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...counts)).toBeLessThanOrEqual(4);
    expect(new Set(counts).size).toBeGreaterThan(1);
    const small = SEEDS.map(
      (seed) => roofHoles(2 * PX_PER_SQUARE, 2 * PX_PER_SQUARE, eave, seed).length,
    );
    expect(small.every((n) => n === 1)).toBe(true);
  });

  it('makes holes of different sizes, within the eaves, none overlapping another', () => {
    const sizes = new Set<number>();
    for (const seed of SEEDS) {
      const holes = roofHoles(length, breadth, eave, seed);
      for (const hole of holes) {
        sizes.add(Math.round(extent(hole).r / 10));
        for (const p of hole) {
          expect(p.x).toBeGreaterThanOrEqual(eave);
          expect(p.x).toBeLessThanOrEqual(length - eave);
          expect(p.y).toBeGreaterThanOrEqual(eave);
          expect(p.y).toBeLessThanOrEqual(breadth - eave);
        }
      }
      holes.forEach((a, i) =>
        holes.slice(i + 1).forEach((b) => {
          const ea = extent(a);
          const eb = extent(b);
          expect(Math.hypot(ea.x - eb.x, ea.y - eb.y)).toBeGreaterThan((ea.r + eb.r) * 0.8);
        }),
      );
    }
    expect(sizes.size).toBeGreaterThan(3);
  });

  it('gives a hole a ragged edge rather than a smooth one', () => {
    const [hole] = roofHoles(length, breadth, eave, 3);
    const c = extent(hole);
    const radii = hole.map((p) => Math.hypot(p.x - c.x, p.y - c.y));
    // Neighbouring points of a ragged edge differ in reach by more than a smooth curve's would.
    const jumps = radii.slice(1).map((r, i) => Math.abs(r - radii[i]));
    expect(Math.max(...jumps)).toBeGreaterThan(PX_PER_SQUARE * 0.02);
  });
});

describe('a fallen-in roof', () => {
  it('draws its beams, splinters and debris within the picture, at every size', () => {
    for (const [width, height] of [
      [2, 2],
      [4, 2],
      [16, 3],
      [4, 16],
    ]) {
      for (const roof of Object.keys(ROOFS)) {
        for (const seed of [1, 5, 11, 23]) {
          const settings = { ...BUILDINGS.defaults, roof, condition: 'ruined', width, height };
          const w = width * PX_PER_SQUARE;
          const h = height * PX_PER_SQUARE;
          const { ctx, calls } = recordingContext(w, h);
          BUILDINGS.draw(ctx, settings, seed);
          const off = pathPoints(calls).filter(
            (p) => p.x < -1 || p.x > w + 1 || p.y < -1 || p.y > h + 1,
          );
          expect(off, `${roof} ${width}×${height} seed ${seed}`).toEqual([]);
        }
      }
    }
  });
});

describe("the shape of a building's roof", () => {
  const draw = (settings: Settings) => {
    const { ctx, calls } = recordingContext(4 * PX_PER_SQUARE, 3 * PX_PER_SQUARE);
    BUILDINGS.draw(ctx, settings, 3);
    return calls;
  };
  const { roofShape: _, ...before } = BUILDINGS.defaults;

  it('is hipped, gable, shed or pyramid hip, hipped unless changed, offered while the roof shows', () => {
    const field = BUILDINGS.fields.find((f) => f.key === 'roofShape')!;
    expect(field.type === 'select' ? field.options.map((o) => o.label) : []).toEqual([
      'Hipped',
      'Gable (saddle)',
      'Shed',
      'Pyramid hip',
    ]);
    expect(BUILDINGS.defaults['roofShape']).toBe('hipped');
    expect(field.showIf!({ ...BUILDINGS.defaults, view: 'layered' })).toBe(true);
    expect(field.showIf!({ ...BUILDINGS.defaults, view: 'inside' })).toBe(false);
  });

  it("draws a generated house's roof in each shape its own way", () => {
    const drawings = ['hipped', 'gable', 'shed', 'pyramid'].map((roofShape) =>
      JSON.stringify(draw({ ...BUILDINGS.defaults, roofShape })),
    );
    expect(new Set(drawings).size).toBe(4);
  });

  it('keeps the roof a building had before there was a choice: gable on a generated house, hipped on a designed one', () => {
    expect(roofShapeOf(before)).toBe('gable');
    expect(draw(before)).toEqual(draw({ ...before, roofShape: 'gable' }));
    expect(roofShapeOf({ ...before, design: designText(rectangle(4, 3)) })).toBe('hipped');
    expect(roofShapeOf({ ...before, roofShape: 'pyramid' })).toBe('pyramid');
    expect(roofShapeOf({ ...before, roofShape: 'toString' })).toBe('gable');
  });

  it('roofs a house in logs, or in logs with grass held by a log along each eave', () => {
    expect(ROOFS['logs'].label).toBe('Logs');
    expect(ROOFS['sod'].label).toBe('Logs with grass');
    const fills = (settings: Settings) => draw(settings).filter((c) => c.name === 'fill').length;
    const logs = { ...BUILDINGS.defaults, roof: 'logs' };
    const sod = { ...BUILDINGS.defaults, roof: 'sod' };
    expect(draw(sod)).not.toEqual(draw(logs));
    // Each eave's log a beam with its shadow: four on a hipped roof, two on a gable one.
    expect(fills(sod)).toBeGreaterThan(fills(logs));
    expect(fills(sod)).toBeGreaterThan(fills({ ...sod, roofShape: 'gable' }));
  });
});

describe('a ruined roof of logs', () => {
  const house = (more: Partial<HouseShape> = {}): HouseShape => ({
    w: 6 * PX_PER_SQUARE,
    h: 4 * PX_PER_SQUARE,
    length: 6 * PX_PER_SQUARE,
    breadth: 4 * PX_PER_SQUARE,
    at: (u, v) => ({ x: u, y: v }),
    margin: PX_PER_SQUARE * 0.12,
    walls: WALLS['wood'],
    roof: ROOFS['logs'],
    roofKind: 'logs',
    roofShape: 'gable',
    condition: 'ruined',
    chimneys: 1,
    seed: 3,
    ink: 2.8,
    ...more,
  });
  const draw = (part: typeof BUILDINGS.draw, settings: Settings) => {
    const { ctx, calls } = recordingContext(4 * PX_PER_SQUARE, 3 * PX_PER_SQUARE);
    part(ctx, settings, 3);
    return calls;
  };
  /** The outlines of logs drawn whole: the pieces fallen to the floor (and a sod roof's logs along its eaves). */
  const logs = (calls: { name: string; args: unknown[] }[]) =>
    calls.filter((c) => c.name === 'set strokeStyle' && c.args[0] === LOG_WOOD.ink).length;

  it('loses one to three pieces of logs, within its eaves, rather than falling in', () => {
    const eave = PX_PER_SQUARE * 0.12 * 0.6;
    const tooth = PX_PER_SQUARE * 0.08;
    for (const seed of SEEDS) {
      for (const roofShape of ['hipped', 'gable', 'shed', 'pyramid'] as const) {
        const gaps = logGaps(house({ seed, roofShape }));
        expect(gaps.length).toBeGreaterThanOrEqual(1);
        expect(gaps.length).toBeLessThanOrEqual(3);
        for (const gap of gaps) {
          expect(gap.length).toBeGreaterThanOrEqual(PX_PER_SQUARE * 0.7);
          expect(gap.length).toBeLessThanOrEqual(PX_PER_SQUARE * 2);
          for (const p of gap.outline) {
            expect(p.x).toBeGreaterThanOrEqual(eave - tooth);
            expect(p.x).toBeLessThanOrEqual(6 * PX_PER_SQUARE - eave + tooth);
            expect(p.y).toBeGreaterThanOrEqual(eave - tooth);
            expect(p.y).toBeLessThanOrEqual(4 * PX_PER_SQUARE - eave + tooth);
          }
        }
      }
    }
    expect(logGaps(house({ condition: 'weathered' }))).toEqual([]);
    expect(logGaps(house({ roofKind: 'tiles' }))).toEqual([]);
    expect(logGaps(house({ roofKind: 'sod' })).length).toBeGreaterThan(0);
  });

  it('drops them on the floor, beneath the tokens, not over them', () => {
    const ruin = { ...BUILDINGS.defaults, roof: 'logs', condition: 'ruined', view: 'layered' };
    expect(logs(draw(BUILDINGS.draw, ruin))).toBeGreaterThan(0);
    expect(logs(draw(BUILDINGS.drawOverhead!, ruin))).toBe(0);
    expect(logs(draw(BUILDINGS.draw, { ...ruin, view: 'inside' }))).toBeGreaterThan(0);
    expect(logs(draw(BUILDINGS.draw, { ...ruin, condition: 'weathered' }))).toBe(0);
    expect(logs(draw(BUILDINGS.draw, { ...ruin, roof: 'thatch' }))).toBe(0);
  });

  it('gives an old sod roof a small bush or two, and a kept one none', () => {
    const sod = { ...BUILDINGS.defaults, roof: 'sod' };
    const kept = draw(BUILDINGS.draw, sod).length;
    expect(draw(BUILDINGS.draw, { ...sod, condition: 'weathered' }).length).toBeGreaterThan(kept);
    const logRoof = { ...BUILDINGS.defaults, roof: 'logs' };
    expect(draw(BUILDINGS.draw, { ...logRoof, condition: 'weathered' }).length).toBe(
      draw(BUILDINGS.draw, logRoof).length,
    );
  });
});

describe('a house with its roof over the tokens', () => {
  const layered: Settings = { ...BUILDINGS.defaults, view: 'layered' };
  const calls = (draw: typeof BUILDINGS.draw, settings: Settings, seed = 3) => {
    const { ctx, calls } = recordingContext(4 * PX_PER_SQUARE, 3 * PX_PER_SQUARE);
    draw(ctx, settings, seed);
    return calls;
  };

  it('has the inside beneath the tokens and the roof over them, and leaves the walls to the map', () => {
    const spec = BUILDINGS.spec(layered);
    expect(spec).toMatchObject({ image: true, overhead: true, blocksVision: false });
    expect(spec.color).toBe(BUILDINGS.spec({ ...layered, view: 'inside' }).color);
    expect(BUILDINGS.spec({ ...layered, view: 'roof' })).toMatchObject({
      image: true,
      overhead: false,
      blocksVision: true,
    });
  });

  it('draws the inside beneath the tokens, as the inside view does', () => {
    expect(calls(BUILDINGS.draw, { ...layered, padding: 0 })).toEqual(
      calls(BUILDINGS.draw, { ...layered, view: 'inside' }),
    );
  });

  it('draws the roof over the tokens, chimneys and smoke included, the same for the same seed', () => {
    const drawRoof = BUILDINGS.drawOverhead!;
    const roof = calls(drawRoof, layered);
    expect(roof.length).toBeGreaterThan(0);
    expect(calls(drawRoof, layered)).toEqual(roof);
    expect(roof).not.toEqual(calls(BUILDINGS.draw, layered));
    expect(calls(drawRoof, { ...layered, chimneys: 0 }).length).toBeLessThan(roof.length);
    expect(calls(drawRoof, { ...layered, smoke: true }).length).toBeGreaterThan(roof.length);
  });
});

describe('the padding of a house with its roof over the tokens', () => {
  const designed = { design: designText(rectangle(4, 3)) };
  const house = (more: Settings = {}): Settings => ({
    ...BUILDINGS.defaults,
    view: 'layered',
    ...more,
  });

  it('is a square unless changed, from none to five, and offered only for that view', () => {
    const field = BUILDINGS.fields.find((f) => f.key === 'padding')!;
    expect(field).toMatchObject({ type: 'number', min: 0, max: 5 });
    expect(BUILDINGS.defaults['padding']).toBe(1);
    for (const more of [{}, designed] as Settings[]) {
      expect(field.showIf!(house(more))).toBe(true);
      expect(field.showIf!(house({ ...more, view: 'inside' }))).toBe(false);
      expect(field.showIf!(house({ ...more, view: 'roof' }))).toBe(false);
    }
  });

  it.each([
    ['generated', {}],
    ['designed', designed],
  ] as [string, Settings][])('makes a %s house reach that far past itself', (_, more) => {
    for (const padding of [0, 0.5, 1, 5]) {
      const settings = house({ ...more, padding });
      const spec = BUILDINGS.spec(settings);
      expect([spec.width, spec.height]).toEqual([4 + 2 * padding, 3 + 2 * padding]);
      // Both pictures show it in the middle: none of it in the padding.
      for (const draw of [BUILDINGS.draw, BUILDINGS.drawOverhead!]) {
        const { ctx, calls } = recordingContext(
          spec.width * PX_PER_SQUARE,
          spec.height * PX_PER_SQUARE,
        );
        draw(ctx, settings, 3);
        const points = placedPoints(calls);
        const [left, top] = [padding * PX_PER_SQUARE, padding * PX_PER_SQUARE];
        const off = points.filter(
          (p) =>
            p.x < left - 1 ||
            p.y < top - 1 ||
            p.x > left + 4 * PX_PER_SQUARE + 1 ||
            p.y > top + 3 * PX_PER_SQUARE + 1,
        );
        expect(calls.find((c) => c.name === 'translate')!.args).toEqual([left, top]);
        expect(off, `padding ${padding}`).toEqual([]);
      }
    }
    // Kept within its bounds, and a square for a house saved before there was one.
    expect(BUILDINGS.spec(house({ ...more, padding: 50 })).width).toBe(14);
    const { padding: _padding, ...before } = house(more);
    expect(BUILDINGS.spec(before).width).toBe(6);
  });

  it.each(['inside', 'roof'])(
    'is none for the view %s, which has no roof to see through',
    (view) => {
      for (const more of [{}, designed] as Settings[]) {
        expect(BUILDINGS.spec(house({ ...more, view, padding: 5 }))).toMatchObject({
          width: 4,
          height: 3,
        });
      }
    },
  );

  it('leaves the map walls where they were, round the middle', () => {
    for (const more of [{}, designed] as Settings[]) {
      expect(BUILDINGS.walls!(house({ ...more, padding: 5 }), 3)).toEqual(
        BUILDINGS.walls!(house({ ...more, padding: 0 }), 3),
      );
    }
  });

  it('has the roof see-through for a token that close, and not for one further off', () => {
    const { width, height } = BUILDINGS.spec(house());
    const footprint = { x: 0, y: 0, width, height, rotation: 0, round: false };
    // The house's right side is two squares from its middle.
    expect(insideObject(footprint, 2.9, 0, 1)).toBe(true);
    expect(insideObject(footprint, 3.1, 0, 1)).toBe(false);
  });
});

describe('the map walls a house brings', () => {
  const inside: Settings = { ...BUILDINGS.defaults, view: 'inside', width: 4, height: 3 };
  const length = (w: { x1: number; y1: number; x2: number; y2: number }) =>
    Math.hypot(w.x2 - w.x1, w.y2 - w.y1);

  it('brings none seen from outside, where the whole house blocks the view', () => {
    expect(BUILDINGS.walls!({ ...inside, view: 'roof' }, 3)).toEqual([]);
  });

  it('runs all round the middle of its walls, inside the picture, the same for the same seed', () => {
    for (const view of ['inside', 'layered']) {
      for (const seed of SEEDS.slice(0, 10)) {
        const walls = BUILDINGS.walls!({ ...inside, view }, seed);
        expect(BUILDINGS.walls!({ ...inside, view }, seed)).toEqual(walls);
        const points = walls.flatMap((w) => [
          { x: w.x1, y: w.y1 },
          { x: w.x2, y: w.y2 },
        ]);
        const halfWidth = Math.max(...points.map((p) => Math.abs(p.x)));
        const halfHeight = Math.max(...points.map((p) => Math.abs(p.y)));
        expect(halfWidth).toBeLessThan(2);
        expect(halfHeight).toBeLessThan(1.5);
        for (const p of points) {
          const onSide =
            Math.abs(Math.abs(p.x) - halfWidth) < 1e-3 ||
            Math.abs(Math.abs(p.y) - halfHeight) < 1e-3;
          expect(onSide, `${view} seed ${seed}: (${p.x}, ${p.y})`).toBe(true);
        }
        // Closed all round: together the pieces are as long as the outline, so nothing is left open or doubled.
        const total = walls.reduce((sum, w) => sum + length(w), 0);
        expect(total).toBeCloseTo(4 * (halfWidth + halfHeight), 2);
      }
    }
  });

  it('has its walls not drawn on the map, as its picture shows them, and its door and windows black', () => {
    const walls = BUILDINGS.walls!(inside, 5);
    expect(new Set(walls.map((w) => w.kind))).toEqual(new Set(['WALL', 'DOOR', 'WINDOW']));
    for (const wall of walls) {
      expect([wall.color, wall.thickness, wall.cap]).toEqual([
        wall.kind === 'WALL' ? '#00000000' : '#000000',
        'THIN',
        'SQUARE',
      ]);
    }
  });

  it('has one door, closed, in the front wall, and windows, open, in the long walls', () => {
    const walls = BUILDINGS.walls!(inside, 5);
    const doors = walls.filter((w) => w.kind === 'DOOR');
    expect(doors).toHaveLength(1);
    expect(doors[0].open).toBe(false);
    expect(doors[0].y1).toBeGreaterThan(0);
    expect(length(doors[0])).toBeCloseTo(0.8);
    const windows = walls.filter((w) => w.kind === 'WINDOW');
    expect(windows.length).toBeGreaterThan(0);
    for (const window of windows) {
      expect(window.open).toBe(true);
      expect(window.y1).toBe(window.y2);
      expect(length(window)).toBeCloseTo(0.5);
    }
    expect(walls.filter((w) => w.kind === 'WALL').every((w) => !w.open)).toBe(true);
  });

  it('leaves a ruin without a door, open where its walls have fallen', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const walls = BUILDINGS.walls!({ ...inside, condition: 'ruined' }, seed);
      expect(walls.some((w) => w.kind === 'DOOR')).toBe(false);
      const kept = BUILDINGS.walls!(inside, seed);
      const total = (list: typeof walls) => list.reduce((sum, w) => sum + length(w), 0);
      expect(total(walls)).toBeLessThan(total(kept) - 0.5);
    }
  });

  it('lies along a house standing on end too, with its door in a long wall', () => {
    const walls = BUILDINGS.walls!({ ...inside, width: 3, height: 6 }, 7);
    const door = walls.find((w) => w.kind === 'DOOR')!;
    // The ridge runs down the picture, so the long walls are on the left and right.
    expect(door.x1).toBe(door.x2);
    for (const w of walls) {
      expect(Math.abs(w.x1)).toBeLessThan(1.5);
      expect(Math.abs(w.y1)).toBeLessThan(3);
    }
  });
});

describe('the door of a house seen from inside', () => {
  /** The corners of every shape filled in the door's wood, as drawn. */
  function doorLeaves(settings: Settings, seed: number) {
    const { ctx, calls } = recordingContext(4 * PX_PER_SQUARE, 3 * PX_PER_SQUARE);
    BUILDINGS.draw(ctx, settings, seed);
    const leaves: { x: number; y: number }[][] = [];
    calls.forEach((call, i) => {
      if (call.name !== 'set fillStyle' || call.args[0] !== '#6b4a2b') {
        return;
      }
      const start = calls
        .slice(0, i)
        .map((c) => c.name)
        .lastIndexOf('beginPath');
      leaves.push(pathPoints(calls.slice(start, i)));
    });
    return leaves;
  }

  it('is drawn closed, within the thickness of the front wall, not standing open into the room', () => {
    const inside: Settings = {
      ...BUILDINGS.defaults,
      view: 'inside',
      walls: 'wood',
      width: 4,
      height: 3,
    };
    // The wooden front wall runs along the bottom, its thickness 0.15 squares inside a margin of 0.12.
    const outer = 3 * PX_PER_SQUARE - 0.12 * PX_PER_SQUARE;
    const inner = outer - 0.15 * PX_PER_SQUARE;
    for (const seed of SEEDS.slice(0, 5)) {
      const leaves = doorLeaves(inside, seed);
      expect(leaves).toHaveLength(1);
      for (const p of leaves[0]) {
        expect(p.y).toBeGreaterThanOrEqual(inner - 1e-6);
        expect(p.y).toBeLessThanOrEqual(outer + 1e-6);
      }
      // As wide as the opening the map's door closes: 0.8 squares, less its frame.
      const xs = leaves[0].map((p) => p.x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.6 * PX_PER_SQUARE);
    }
  });

  it('is gone from a ruin', () => {
    expect(doorLeaves({ ...BUILDINGS.defaults, view: 'inside', condition: 'ruined' }, 3)).toEqual(
      [],
    );
  });
});
