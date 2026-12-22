import { beforeAll, describe, expect, it } from 'vitest';
import { EFFECT_GENERATOR, effectPixels } from './effects';
import {
  drawPart,
  ObjectGenerator,
  PicturePart,
  PX_PER_SQUARE,
  Settings,
  SettingValue,
  shade,
  mixColors,
} from './object-generator';
import { random } from './noise';
import { GENERATORS } from './objects-archive';
import { TABLES } from './tables';
import {
  firstDifference,
  pathPoints,
  placedPoints,
  recordingContext,
} from '../../testing/recording-context';
import { useStatuePartImages } from '../../testing/statue-part-images';
import { STATUE_PARTS } from './statue-parts';

// jsdom loads no pictures: the statue parts are stand-ins, which the recording context takes like any picture.
beforeAll(() => {
  useStatuePartImages(new Map(STATUE_PARTS.map((p) => [p.id, { stand: p.id } as never])));
});

/** Beyond this many combinations, a spread of them is drawn, to keep the tests quick. */
const MAX_COMBINATIONS = 250;

/**
 * Generators whose objects take long to draw: drawn with a smaller spread of combinations, and from a lighter design
 * than their defaults where there is one. EZ-Tree's trees have thousands of leaves, each a few curves; Limestone
 * stairs are textured pixel by pixel, a few hundred milliseconds a flight with coverage, so that a fifth of 250
 * combinations took most of the stairs' time (each option is still drawn on its own as well). So did the trees' and the
 * furniture's, grown branch by branch and with their cloths' folds. A field in {@code skip} is left as it is: choosing
 * an EZ-Tree preset by itself changes nothing drawn (it sets the other fields; ez-trees.spec.ts draws each).
 */
const HEAVY: Partial<
  Record<string, { defaults?: Settings; combinations: number; skip?: string[] }>
> = {
  ezTree: { defaults: { leafCount: 2 }, combinations: 30, skip: ['preset'] },
  stairs: { combinations: 60 },
  tree: { combinations: 40 },
  furniture: { combinations: 120 },
};

/**
 * Every combination of the generator's select options and checkboxes, from its defaults; for a generator with many,
 * each option on its own ({@code designs}) and a fixed spread of the combinations ({@code spread}). Also each number at
 * its smallest and largest.
 */
function combinations(generator: ObjectGenerator): { designs: Settings[]; spread: Settings[] } {
  // Effects are textured pixel by pixel: small ones keep the test quick.
  const heavy = HEAVY[generator.id];
  const defaults: Settings = {
    ...generator.defaults,
    ...(generator.id === 'effect' ? { size: 1 } : {}),
    ...heavy?.defaults,
  };
  const singles: Settings[] = [];
  const extremes: Settings[] = [];
  /** The choices of each select and checkbox. */
  const choices: { key: string; values: SettingValue[] }[] = [];
  for (const field of generator.fields.filter((f) => !heavy?.skip?.includes(f.key))) {
    if (field.type === 'select') {
      singles.push(...field.options.map((o) => ({ ...defaults, [field.key]: o.value })));
      choices.push({ key: field.key, values: field.options.map((o) => o.value) });
    } else if (field.type === 'checkbox') {
      singles.push({ ...defaults, [field.key]: !defaults[field.key] });
      choices.push({ key: field.key, values: [true, false] });
    } else if (field.type !== 'color' && field.type !== 'text') {
      extremes.push(
        { ...defaults, [field.key]: field.min },
        { ...defaults, [field.key]: field.max },
      );
    }
  }
  const most = heavy?.combinations ?? MAX_COMBINATIONS;
  const count = choices.reduce((n, c) => n * c.values.length, 1);
  if (count <= most) {
    let all: Settings[] = [defaults];
    for (const { key, values } of choices) {
      all = all.flatMap((s) => values.map((value) => ({ ...s, [key]: value })));
    }
    return { designs: [...all, ...extremes], spread: [] };
  }
  // Too many to list: a fixed spread of them, each choice picked at random (listing them all would not fit in memory).
  const pick = random(1);
  const spread = Array.from(
    { length: most },
    () =>
      Object.fromEntries([
        ...Object.entries(defaults),
        ...choices.map(({ key, values }) => [key, values[Math.floor(pick() * values.length)]]),
      ]) as Settings,
  );
  return { designs: [...singles, ...extremes], spread };
}

function draw(
  generator: ObjectGenerator,
  settings: Settings,
  seed: number,
  part: PicturePart = 'ground',
) {
  const spec = generator.spec(settings, seed);
  const recording = recordingContext(spec.width * PX_PER_SQUARE, spec.height * PX_PER_SQUARE);
  drawPart(generator, part, recording.ctx, settings, seed);
  return { spec, ...recording };
}

/**
 * Where the drawing goes on its canvas, moved and turned as it is. A table's lights are left as they are in their own
 * coordinates: their glow fades out past the table's edge.
 */
function pointsOf(
  generator: ObjectGenerator,
  settings: Settings,
  calls: { name: string; args: unknown[] }[],
): { x: number; y: number }[] {
  const table = generator.id === 'table' || settings['kind'] === 'table';
  return table && settings['lighting'] !== 'none' ? pathPoints(calls) : placedPoints(calls);
}

/** The pictures the object has: beneath the tokens, over them, or both. */
function partsOf(generator: ObjectGenerator, settings: Settings): PicturePart[] {
  const spec = generator.spec(settings);
  return [
    ...(spec.image ? ['ground' as const] : []),
    ...(spec.overhead ? ['overhead' as const] : []),
  ];
}

// The tables too, which the Furniture tab draws: every combination of theirs, rather than a spread of all furniture's.
describe.each([...GENERATORS, TABLES].map((g) => [g.label, g] as const))(
  'the %s generator',
  (_, generator) => {
    it('describes objects the server takes, for every choice of its options', () => {
      const { designs, spread } = combinations(generator);
      for (const settings of [...designs, ...spread]) {
        const spec = generator.spec(settings);
        expect(spec.name.length).toBeGreaterThan(0);
        expect(spec.name.length).toBeLessThanOrEqual(50);
        expect(spec.width).toBeGreaterThanOrEqual(0.1);
        expect(spec.width).toBeLessThanOrEqual(50);
        expect(spec.height).toBeGreaterThanOrEqual(0.1);
        expect(spec.height).toBeLessThanOrEqual(50);
        expect(spec.color).toMatch(/^#[0-9a-f]{6}$/);
        expect(spec.opacity).toBeGreaterThanOrEqual(0.1);
        expect(spec.opacity).toBeLessThanOrEqual(1);
        if (spec.round) {
          expect(spec.height).toBe(spec.width);
        }
        // Only a generator that draws a picture over the tokens says it has one.
        expect(!spec.overhead || !!generator.drawOverhead).toBe(true);
        expect(spec.visionLimit === null || (spec.visionLimit >= 0 && spec.visionLimit <= 10)).toBe(
          true,
        );
      }
    });

    it('draws every choice of its options, each picture on its canvas, the same for the same seed', () => {
      const { designs, spread } = combinations(generator);
      for (const [i, settings] of [...designs, ...spread].entries()) {
        const parts = partsOf(generator, settings);
        if (parts.length === 0) {
          expect(draw(generator, settings, 11).calls).toEqual([]);
          continue;
        }
        for (const part of parts) {
          const first = draw(generator, settings, 11, part);
          expect(first.calls.length).toBeGreaterThan(0);
          if (i < designs.length) {
            // Drawn again: each option, not their spread, whose drawings use the same options. Compared call by call
            // rather than with toEqual, which took most of this test's time over millions of calls; a difference shows
            // the first call that differs.
            const again = draw(generator, settings, 11, part).calls;
            const at = firstDifference(first.calls, again);
            expect(at === -1 ? null : { at, first: first.calls[at], again: again[at] }).toBeNull();
          }
          const w = first.spec.width * PX_PER_SQUARE;
          const h = first.spec.height * PX_PER_SQUARE;
          // Checked as one list, which is far quicker than an expectation per point.
          const off = pointsOf(generator, settings, first.calls).filter(
            (p) => p.x < -1 || p.x > w + 1 || p.y < -1 || p.y > h + 1,
          );
          expect(off).toEqual([]);
        }
      }
      // Every option of a generator is drawn twice, and a spread of them together once: some seconds on CI, slower
      // still with coverage.
    }, 180_000);

    it('draws another design for another seed', () => {
      const settings = { ...generator.defaults, effect: 'fog' };
      expect(draw(generator, settings, 1).calls).not.toEqual(draw(generator, settings, 2).calls);
    });

    it('keeps sizes within its bounds whatever is stored', () => {
      const spec = generator.spec({ ...generator.defaults, size: 999, width: -3, height: 'x' });
      // The smallest a generator makes: a stool of under a third of a square.
      expect(spec.width).toBeGreaterThanOrEqual(0.3);
      expect(spec.width).toBeLessThanOrEqual(30);
      expect(spec.height).toBeLessThanOrEqual(30);
    });
  },
);

describe('effects', () => {
  it('makes darkness the board darkness: no picture, black, see-through, with the vision inside', () => {
    expect(EFFECT_GENERATOR.spec({ effect: 'darkness', size: 6, visionLimit: 2 })).toMatchObject({
      name: 'Darkness',
      image: false,
      color: '#000000',
      opacity: 0.6,
      round: true,
      width: 6,
      visionLimit: 2,
      blocksVision: false,
    });
    expect(EFFECT_GENERATOR.spec({ effect: 'fog', size: 6, blocksVision: true })).toMatchObject({
      image: true,
      visionLimit: null,
      blocksVision: true,
    });
    expect(EFFECT_GENERATOR.spec({ effect: 'fire', blocksVision: true }).blocksVision).toBe(false);
  });

  it('textures a disc: see-through in the corners, dense in the middle', () => {
    for (const effect of ['fog', 'smoke', 'poison', 'fire']) {
      const pixels = effectPixels(effect, 40, 5);
      const alpha = (x: number, y: number) => pixels[(y * 40 + x) * 4 + 3];

      expect(pixels).toHaveLength(40 * 40 * 4);
      expect(alpha(0, 0)).toBe(0);
      expect(alpha(39, 39)).toBe(0);
      expect(alpha(20, 20)).toBeGreaterThan(100);
    }
  });

  it('draws large effects small and scales them up', () => {
    const { calls } = draw(EFFECT_GENERATOR, { effect: 'smoke', size: 20 }, 3);

    expect(calls.find((c) => c.name === 'createImageData')?.args).toEqual([400, 400]);
    expect(calls.find((c) => c.name === 'drawImage')?.args.slice(1)).toEqual([
      0,
      0,
      400,
      400,
      0,
      0,
      20 * PX_PER_SQUARE,
      20 * PX_PER_SQUARE,
    ]);
  });
});

describe('colors', () => {
  it('lightens, darkens and mixes', () => {
    expect(shade('#808080', 1)).toBe('#ffffff');
    expect(shade('#808080', -1)).toBe('#000000');
    expect(shade('#808080', 0)).toBe('#808080');
    expect(mixColors('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});
