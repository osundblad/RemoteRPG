import { describe, expect, it } from 'vitest';
import {
  alwaysClosed,
  BOUNDARY_DEFAULTS,
  designOf,
  fewestPoints,
  MAX_FEATURES,
  usableBase,
  usableDesign,
} from './design';

const base = {
  material: 'grass',
  patch: 'dirt',
  patchAmount: 0.4,
  widthSquares: 30,
  heightSquares: 20,
  seed: 77,
};
const line = (...xy: number[]) => ({
  points: Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] })),
});

describe('a background design as kept', () => {
  it('is read back as it was written', () => {
    const design = {
      version: 1 as const,
      base,
      features: [
        {
          id: 'r1',
          name: 'The king’s road',
          seed: 3,
          kind: 'road' as const,
          material: 'cobblestones',
          width: 2,
          verge: 0.5,
          roughness: 0.3,
          curve: {
            closed: false,
            mode: 'bezier' as const,
            points: [
              { x: 0, y: 1, out: { x: 1, y: 0 } },
              { x: 5, y: 2, in: { x: -1, y: 0 }, width: 3 },
            ],
          },
        },
        {
          id: 'l1',
          name: '',
          seed: 4,
          hidden: true,
          kind: 'lake' as const,
          shallows: 1,
          bank: 'sand',
          bankWidth: 0.5,
          roughness: 0.4,
          curve: { closed: true, mode: 'smooth' as const, ...line(28, 2, 33, 4, 29, 8) },
        },
      ],
    };
    expect(usableDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
    expect(usableDesign(designOf(base))).toEqual(designOf(base));
  });

  it('is none when it is no design, or of another version', () => {
    expect(usableDesign(null)).toBeNull();
    expect(usableDesign([1])).toBeNull();
    expect(usableDesign({ base })).toBeNull();
    expect(usableDesign({ version: 2, base, features: [] })).toBeNull();
  });

  it('takes the defaults where the ground is wrong or missing', () => {
    expect(
      usableBase({
        material: 'cheese',
        patch: 'moss',
        patchAmount: 5,
        widthSquares: 900,
        seed: -4,
      }),
    ).toEqual({
      material: 'grass',
      patch: null,
      patchAmount: 0.95,
      widthSquares: 80,
      heightSquares: 20,
      seed: 0,
    });
    expect(usableBase(undefined)).toMatchObject({ material: 'grass', widthSquares: 30, seed: 1 });
  });

  it('leaves out features it does not know, or with too few points, and fills in what they lack', () => {
    const design = usableDesign({
      version: 1,
      base,
      features: [
        { kind: 'castle', curve: line(0, 0, 1, 1) },
        { kind: 'road', curve: line(0, 0) },
        { kind: 'lake', curve: line(0, 0, 4, 0) },
        {
          kind: 'river',
          curve: { ...line(0, 0, 9, 9, Number.NaN, 2), closed: 'yes', mode: 'wavy' },
        },
        { kind: 'area', id: 'a', curve: line(0, 0, 4, 0, 4, 4) },
        { kind: 'boundary', id: 'a', style: 'moat', curve: line(-500, 0, 4, 9000) },
        'nothing',
      ],
    })!;
    expect(design.features.map((f) => f.kind)).toEqual(['river', 'area', 'boundary']);
    const [river, area, wall] = design.features;
    expect(river).toMatchObject({
      id: 'feature-4',
      name: '',
      width: 2,
      shallows: 0.5,
      // A muddy bank, unless none is chosen.
      bank: 'mud',
      bankWidth: 0.4,
      curve: {
        closed: false,
        mode: 'smooth',
        points: [
          { x: 0, y: 0 },
          { x: 9, y: 9 },
        ],
      },
    });
    // An area is always round, whatever it says; ids stay apart.
    expect(area.curve.closed).toBe(true);
    expect(area.id).toBe('a');
    expect(wall.id).toBe('a+');
    expect(wall).toMatchObject({ style: 'stone-wall', width: 0.4, height: 0.5 });
    // Points far outside are brought in.
    expect(wall.curve.points).toEqual([
      { x: -80, y: 0 },
      { x: 4, y: 160 },
    ]);
  });

  it("keeps the patches' size when it is not their usual one, within its limits", () => {
    expect(usableBase({ ...base, patchSize: 0.5 })).toMatchObject({ patchSize: 0.5 });
    expect(usableBase({ ...base, patchSize: 1 })).not.toHaveProperty('patchSize');
    expect(usableBase(base)).not.toHaveProperty('patchSize');
    expect(usableBase({ ...base, patchSize: 99 })).toMatchObject({ patchSize: 4 });
    expect(usableBase({ ...base, patchSize: 0.01 })).toMatchObject({ patchSize: 0.25 });
  });

  it('keeps shadows turned off, and nothing of them when they are on', () => {
    expect(usableBase({ ...base, shadows: false })).toMatchObject({ shadows: false });
    expect(usableBase({ ...base, shadows: true })).not.toHaveProperty('shadows');
    expect(usableBase(base)).not.toHaveProperty('shadows');
  });

  it('keeps a bank chosen as none, and gives one not chosen yet mud', () => {
    const [none, unset] = usableDesign({
      version: 1,
      base,
      features: [
        { kind: 'lake', bank: null, curve: line(0, 0, 4, 0, 2, 3) },
        { kind: 'lake', curve: line(0, 0, 4, 0, 2, 3) },
      ],
    })!.features;
    expect(none).toMatchObject({ bank: null });
    expect(unset).toMatchObject({ bank: 'mud' });
  });

  it('knows a palisade, and what a new one is like', () => {
    const [kept] = usableDesign({
      version: 1,
      base,
      features: [{ kind: 'boundary', style: 'palisade', curve: line(0, 0, 4, 0) }],
    })!.features;
    expect(kept).toMatchObject({ kind: 'boundary', style: 'palisade' });
    expect(BOUNDARY_DEFAULTS.palisade).toEqual({ width: 0.35, height: 1.2 });
  });

  it('keeps no more features than it may', () => {
    const many = Array.from({ length: MAX_FEATURES + 5 }, () => ({
      kind: 'road',
      curve: line(0, 0, 1, 1),
    }));
    expect(usableDesign({ version: 1, base, features: many })!.features).toHaveLength(MAX_FEATURES);
  });

  it('knows which features always go round, and the fewest points each needs', () => {
    expect(alwaysClosed('lake')).toBe(true);
    expect(alwaysClosed('area')).toBe(true);
    expect(alwaysClosed('road')).toBe(false);
    expect(fewestPoints(true)).toBe(3);
    expect(fewestPoints(false)).toBe(2);
  });
});
