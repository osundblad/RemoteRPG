/*
 * Golden checksums of everything the object generators and the backgrounds draw, so that refactoring the code behind
 * them (shared math, colors, noise) can be shown to leave every picture as it was. See describe() below.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { renderArea } from '../backgrounds/design-renderer';
import { renderTile } from '../backgrounds/floor-tile';
import { MATERIALS as GROUNDS } from '../backgrounds/materials';
import { bagsPixels, BagLook, PlacedBag } from './bag-picture';
import { emptyDesign, setSquare } from './building-design';
import { ROOFS, WALLS } from './buildings';
import { carpetPixels } from './carpet-pixels';
import { MATERIALS as WOODS, PAINTS } from './chairs';
import { woodPixels } from './wood-texture';
import { roofPicture } from './designed-roof';
import { EFFECTS, effectPixels } from './effects';
import { FoliageKind, sampleFoliage } from './foliage';
import { carpetOf, FURNITURE } from './furniture';
import {
  drawPart,
  ObjectGenerator,
  PicturePart,
  PX_PER_SQUARE,
  Settings,
} from './object-generator';
import { GENERATORS } from './objects-archive';
import { TABLES } from './tables';
import { STATUE_PARTS } from './statue-parts';
import { recordingContext } from '../../testing/recording-context';
import { drawingChecksum, fnv1a, hex, pixelChecksum } from '../../testing/checksum';
import { mathEngineChecksum } from '../../testing/math-engine';
import { useStatuePartImages } from '../../testing/statue-part-images';

// jsdom loads no pictures: the statue parts are stand-ins, which the recording context takes like any picture.
beforeAll(() => {
  useStatuePartImages(new Map(STATUE_PARTS.map((p) => [p.id, { stand: p.id } as never])));
});

/** The seed every design is drawn from. */
const SEED = 4242;

/** Generators drawn from a lighter design than their defaults, to keep the test quick (EZ-Tree's leaves are many). */
const LIGHTER: Partial<Record<string, Settings>> = {
  ezTree: { leafCount: 2 },
  effect: { size: 1 },
};

/** Each choice of a select or checkbox shown with these settings, one at a time. */
function choices(generator: ObjectGenerator, base: Settings): [string, Settings][] {
  const out: [string, Settings][] = [];
  for (const field of generator.fields) {
    if (field.showIf && !field.showIf(base)) {
      continue;
    }
    const values =
      field.type === 'select'
        ? field.options.map((o) => o.value)
        : field.type === 'checkbox'
          ? [!base[field.key]]
          : [];
    for (const value of values) {
      if (value !== base[field.key]) {
        out.push([`${field.key}=${String(value)}`, { ...base, [field.key]: value }]);
      }
    }
  }
  return out;
}

/** Generators drawn from the first choices only: EZ-Tree's presets change nothing once its settings are set. */
const ONE_LEVEL = new Set(['ezTree']);

/**
 * The designs pinned, by the field chosen first: the defaults, each choice shown with them, and each choice shown with
 * one of those (a chair's kinds once the furniture is a chair), each design once.
 */
function groups(generator: ObjectGenerator): Map<string, [string, Settings][]> {
  const defaults = { ...generator.defaults, ...LIGHTER[generator.id] };
  const seen = new Set<string>();
  const out = new Map<string, [string, Settings][]>();
  const add = (group: string, name: string, settings: Settings) => {
    const key = JSON.stringify(Object.entries(settings).sort(([a], [b]) => a.localeCompare(b)));
    if (!seen.has(key)) {
      seen.add(key);
      out.set(group, [...(out.get(group) ?? []), [name, settings]]);
    }
  };
  add('defaults', 'defaults', defaults);
  for (const [name, base] of choices(generator, defaults)) {
    const group = name.split('=')[0];
    add(group, name, base);
    if (!ONE_LEVEL.has(generator.id)) {
      for (const [more, settings] of choices(generator, base)) {
        add(group, `${name} ${more}`, settings);
      }
    }
  }
  return out;
}

/** The checksum of each picture of the design (beneath the tokens, over them), drawn from one seed. */
function checksumOf(generator: ObjectGenerator, settings: Settings): string {
  const spec = generator.spec(settings, SEED);
  const parts: PicturePart[] = [
    ...(spec.image ? ['ground' as const] : []),
    ...(spec.overhead ? ['overhead' as const] : []),
  ];
  return parts
    .map((part) => {
      const r = recordingContext(spec.width * PX_PER_SQUARE, spec.height * PX_PER_SQUARE);
      drawPart(generator, part, r.ctx, settings, SEED);
      return `${part} ${drawingChecksum(r.calls)}`;
    })
    .join(' ');
}

/** The checksums of a generator's designs, one for each field chosen first (see {@link groups}). */
function checksumsOf(generator: ObjectGenerator): Record<string, string> {
  return Object.fromEntries(
    [...groups(generator)].map(([group, designs]) => [
      group,
      drawingChecksum([
        {
          name: group,
          args: designs.map(([name, settings]) => [name, checksumOf(generator, settings)]),
        },
      ]),
    ]),
  );
}

/** A bag of each cloth, lying a little turned, for the bags' pixels. */
const bag = (cloth: BagLook['cloth'], grain: number, wear: number): PlacedBag => ({
  cut: { width: 1.4, height: 1, fill: 1, loose: 0.1, seed: 1 },
  look: { color: '#b0a080', cloth, grain, rumpled: 0.5, wear, seed: 5 },
  x: 60,
  y: 50,
  width: 70,
  height: 50,
  turn: 0.3,
});

/**
 * Five squares by four with a wing of three, so the roof has ridges, hips and a valley, and is large enough for a ruin
 * to fall in.
 */
const FOOTPRINT = [
  ...Array.from({ length: 5 }, (_, c) =>
    Array.from({ length: 4 }, (_, r) => [c + 1, r + 1] as [number, number]),
  ).flat(),
  [6, 1],
  [6, 2],
  [7, 1],
].reduce((d, [c, r]) => setSquare(d, c, r, true), emptyDesign());

/** A crown's foliage sampled every fourth pixel across 120 pixels, each sample's numbers to a thousandth. */
function foliageChecksum(kind: FoliageKind, seed: number): string {
  const clumps = [
    { x: 50, y: 60, r: 30 },
    { x: 75, y: 55, r: 25 },
  ];
  const numbers: number[] = [];
  for (let y = 0; y < 120; y += 4) {
    for (let x = 0; x < 120; x += 4) {
      const s = sampleFoliage(kind, x, y, 60, 50, seed, clumps);
      numbers.push(s.height, s.cover, s.cell, s.pick, s.pick2, s.blend);
    }
  }
  return hex(fnv1a(new TextEncoder().encode(numbers.map((n) => Math.round(n * 1000)).join(','))));
}

/** The pixels pinned: what each pixel-by-pixel picture is made of, small, for a spread of what it can be. */
const PIXELS: Record<string, () => Record<string, string>> = {
  carpets: () =>
    Object.fromEntries(
      choices(FURNITURE, { ...FURNITURE.defaults, kind: 'carpet' }).map(([name, settings]) => {
        const c = carpetOf(settings, 3);
        return [
          name,
          pixelChecksum(carpetPixels(c, Math.round(c.width / 6), Math.round(c.height / 6))),
        ];
      }),
    ),
  wood: () =>
    Object.fromEntries(
      [
        ...Object.entries(WOODS).map(
          ([id, m]) => [id, { material: m.color, paint: null }] as const,
        ),
        [
          'painted',
          { material: WOODS['oak'].color, paint: Object.values(PAINTS)[0].color },
        ] as const,
      ].flatMap(([id, wood]) =>
        [0, 0.6].map((wear) => [
          `${id} wear ${wear}`,
          pixelChecksum(
            woodPixels(
              32,
              24,
              { ...wood, wear, stone: false, gilt: false, seed: 7, grime: wear / 2 },
              'x',
            ),
          ),
        ]),
      ),
    ),
  stoneAndGilt: () => ({
    stone: pixelChecksum(
      woodPixels(
        32,
        24,
        {
          material: '#9a9a9a',
          paint: null,
          wear: 0.3,
          stone: true,
          gilt: false,
          seed: 7,
          grime: 0,
        },
        'y',
      ),
    ),
    gilt: pixelChecksum(
      woodPixels(
        32,
        24,
        {
          material: '#c9a040',
          paint: null,
          wear: 0.3,
          stone: false,
          gilt: true,
          seed: 7,
          grime: 0,
        },
        'y',
      ),
    ),
  }),
  bags: () =>
    Object.fromEntries(
      (['sacking', 'smooth', 'leather'] as const).map((cloth) => [
        cloth,
        pixelChecksum(
          bagsPixels(
            [bag(cloth, 0.6, 0.4), { ...bag(cloth, 0.2, 0), x: 70, turn: -0.4 }],
            120,
            100,
            1,
          ),
        ),
      ]),
    ),
  roofs: () =>
    Object.fromEntries(
      Object.entries(ROOFS).flatMap(([kind, roof]) =>
        (['kept', 'weathered', 'ruined'] as const).flatMap((condition) =>
          [false, true].map((snow) => [
            `${kind} ${condition}${snow ? ' snow' : ''}`,
            pixelChecksum(
              roofPicture(
                FOOTPRINT,
                { walls: WALLS['wood'], condition, seed: 3, roof, roofKind: kind, snow },
                4,
              ).data,
            ),
          ]),
        ),
      ),
    ),
  roofShapes: () =>
    Object.fromEntries(
      (['gable', 'shed', 'pyramid'] as const).flatMap((shape) =>
        ['tiles', 'sod'].map((kind) => [
          `${shape} ${kind}`,
          pixelChecksum(
            roofPicture(
              FOOTPRINT,
              {
                walls: WALLS['wood'],
                condition: 'kept',
                seed: 3,
                roof: ROOFS[kind],
                roofKind: kind,
                roofShape: shape,
                snow: false,
              },
              4,
            ).data,
          ),
        ]),
      ),
    ),
  foliage: () =>
    Object.fromEntries(
      (['leafy', 'pine', 'bush'] as const).map((kind) => [kind, foliageChecksum(kind, 3)]),
    ),
  effects: () =>
    Object.fromEntries(
      Object.keys(EFFECTS).map((effect) => [effect, pixelChecksum(effectPixels(effect, 24, 5))]),
    ),
  backgrounds: () =>
    Object.fromEntries(
      GROUNDS.map((m, i) => {
        const pixels = new Uint8ClampedArray(40 * 30 * 4);
        const patch = GROUNDS[(i + 3) % GROUNDS.length].id;
        renderArea(
          {
            material: m.id,
            patch,
            patchAmount: 0.4,
            widthSquares: 2,
            heightSquares: 1,
            seed: 1234,
          },
          pixels,
          -13,
          7,
          40,
          30,
        );
        return [`${m.id} with ${patch}`, pixelChecksum(pixels)];
      }),
    ),
  floorTiles: () =>
    Object.fromEntries(
      GROUNDS.map((m) => {
        const data = new Uint8ClampedArray(16 * 16 * 4);
        renderTile(m, data, 16, 0, 16);
        return [m.id, pixelChecksum(data)];
      }),
    ),
};

/**
 * The JavaScript engine the generators' pictures below were pinned with (see mathEngineChecksum): Node 25.6.1 on the
 * development Mac. Another engine's Math differs in last bits that some pictures turn on (CI's Node 26 draws other
 * trees), so there they are skipped. When the development computer's Node changes, they are skipped there too: set this
 * to its mathEngineChecksum() (a test expecting anything else shows it), then take the new checksums from the failures.
 */
const PINNED_ENGINE = '456e96ce';
const ENGINE = mathEngineChecksum();

/**
 * What the generators draw, pinned: an object made again from its seed must be the same picture, and refactoring the code
 * that draws it must not change it. A changed checksum is a changed picture: make it on purpose only, and then take the
 * new checksum from the failure.
 */
describe.skipIf(ENGINE !== PINNED_ENGINE)(
  ENGINE === PINNED_ENGINE
    ? 'what the generators draw'
    : `what the generators draw: skipped, pinned with engine ${PINNED_ENGINE} and this is ${ENGINE}`,
  () => {
    it.each([...GENERATORS, TABLES].map((g) => [g.id, g] as const))(
      '%s, each design drawn as it was',
      { timeout: 30_000 },
      (id, generator) => {
        expect(checksumsOf(generator)).toEqual(DRAWINGS[id]);
      },
    );
  },
);

describe('the pictures made pixel by pixel', () => {
  it.each(Object.keys(PIXELS))('%s, each made as it was', (name) => {
    expect(PIXELS[name]()).toEqual(PIXEL_SUMS[name]);
  });
});

/** The checksums of each generator's designs, by the field chosen first (see {@link groups}). */
const DRAWINGS: Record<string, Record<string, string>> = {
  tree: {
    defaults: 'f9fee346',
    type: 'fe7734cd',
    scheme: '0eff7ce9',
    blocksVision: 'd90bd1ac',
    overhead: '3b57c3b9',
  },
  ezTree: {
    defaults: 'c8dd9fb5',
    preset: 'fd9d9116',
    scheme: 'bad10ca3',
    blocksVision: '9a52e7e2',
    overhead: '03fa9383',
    type: 'ffc63d95',
    leafType: '44e3258a',
    billboard: 'c762878b',
  },
  stone: {
    defaults: 'e84b918f',
    rockType: '7fe3b8a7',
    blocksVision: 'a2a86eea',
    overhead: '8ccad039',
    pattern: 'e352fd40',
    wet: 'a6aa2530',
  },
  pond: {
    defaults: 'f8eea880',
    liquid: '289fea6e',
    shape: '3ddb0abb',
    stones: '9b3f44d8',
    plants: '507fb39b',
  },
  stonePool: {
    defaults: 'ddeb2a82',
    shape: 'a0856d10',
    rim: 'd632b812',
    rimWidth: 'dff6fd5d',
    stone: 'f948bd03',
    water: 'c82828fb',
    fountain: 'bd652cdc',
    condition: '389c399b',
    coins: '4163bb2e',
  },
  furniture: {
    defaults: 'b30f68ef',
    kind: 'd8801860',
    shape: '2f667e68',
    lies: '16433e8d',
    color: '5ee71aa3',
    pattern: '3ed6cde5',
    patternColor: '5cafd987',
    fringe: '365a6d36',
    fringeColor: '88fca976',
  },
  statue: {
    defaults: '5e0f4916',
    figure: '35b7087c',
    weapon: '684f9446',
    material: '040c0c45',
    plinth: '7cb461f8',
    plaque: '64ffe74e',
    condition: '304b6971',
    blocksVision: 'ba92d3e9',
  },
  building: {
    defaults: '09fb003e',
    walls: '943a17bc',
    roof: 'fb9af311',
    roofShape: 'efe52207',
    view: 'b847ec2a',
    condition: '8d3c97a5',
    smoke: '8c3bd29a',
    snow: '87ae5eda',
  },
  stairs: {
    defaults: '6d992cbc',
    going: '2b6b95cb',
    shape: 'b8c5fcbb',
    walls: '629d0799',
    material: '0e014c56',
    shadow: 'f7dce0a3',
  },
  effect: {
    defaults: 'ae2d79f1',
    effect: '1c8df1d0',
  },
  misc: {
    defaults: 'd0a6e5b8',
    kind: 'd065797b',
    barrelState: 'a387bdd6',
    wood: '8222bb17',
    hoops: 'b241e4aa',
  },
  table: {
    defaults: '51df7506',
    shape: 'df62ca70',
    wood: 'cb66cba1',
    cloth: 'fa626508',
    things: '75c8f55a',
    lighting: '6e10fec0',
    chairs: '72df6c48',
  },
};

/** The checksums of the pictures made pixel by pixel (see {@link PIXELS}). */
const PIXEL_SUMS: Record<string, Record<string, string>> = {
  carpets: {
    'kind=chair': '49f6974f',
    'kind=table': '49f6974f',
    'kind=bed': '49f6974f',
    'shape=round': 'e4a3725d',
    'lies=corner': '749e62ce',
    'lies=heap': 'dbf51fb2',
    'color=wine': '39ca7f95',
    'color=rust': '922c7176',
    'color=ochre': 'ebd2362f',
    'color=gold': 'cae2770b',
    'color=olive': '88a9c386',
    'color=green': '0b1f62b0',
    'color=teal': '6171c0a4',
    'color=blue': '29fcdf4c',
    'color=navy': '99ef57aa',
    'color=purple': '77a494c1',
    'color=brown': '895e5460',
    'color=grey': '71ea8354',
    'color=cream': 'ad96edbe',
    'color=black': 'de2ec05a',
    'pattern=plain': 'be05d6fa',
    'pattern=band': '00513ffc',
    'pattern=both': '069157bd',
    'patternColor=red': '561334f0',
    'patternColor=wine': 'e900da36',
    'patternColor=rust': '1334f5a4',
    'patternColor=ochre': '47ed76af',
    'patternColor=olive': '68a70021',
    'patternColor=green': 'd470b8ff',
    'patternColor=teal': '1dff40f8',
    'patternColor=blue': 'c969ae48',
    'patternColor=navy': 'e31d8725',
    'patternColor=purple': 'e436da2b',
    'patternColor=brown': '2c056b22',
    'patternColor=grey': '862f0477',
    'patternColor=cream': 'ee6c07bb',
    'patternColor=black': '129256f5',
    'fringe=false': '283c2a9d',
    'fringeColor=red': '49f6974f',
    'fringeColor=wine': '49f6974f',
    'fringeColor=rust': '49f6974f',
    'fringeColor=ochre': '49f6974f',
    'fringeColor=gold': '49f6974f',
    'fringeColor=olive': '49f6974f',
    'fringeColor=green': '49f6974f',
    'fringeColor=teal': '49f6974f',
    'fringeColor=blue': '49f6974f',
    'fringeColor=navy': '49f6974f',
    'fringeColor=purple': '49f6974f',
    'fringeColor=brown': '49f6974f',
    'fringeColor=grey': '49f6974f',
    'fringeColor=black': '49f6974f',
  },
  wood: {
    'oak wear 0': 'c8b3f319',
    'oak wear 0.6': '2dda9de2',
    'walnut wear 0': 'c4f0c4e4',
    'walnut wear 0.6': 'd04fb981',
    'pine wear 0': '0a2e8be3',
    'pine wear 0.6': 'd910f962',
    'weathered wear 0': '1b8fe7be',
    'weathered wear 0.6': '221ef11a',
    'ebony wear 0': '0c5c4c90',
    'ebony wear 0.6': '9392c570',
    'gilt wear 0': '16d22567',
    'gilt wear 0.6': 'c0b504e2',
    'stone wear 0': 'be19b5d5',
    'stone wear 0.6': '7e218eee',
    'painted wear 0': '346978e2',
    'painted wear 0.6': '5764c116',
  },
  stoneAndGilt: {
    stone: 'b13b3104',
    gilt: '6384da5d',
  },
  bags: {
    sacking: 'a19f1d25',
    smooth: '4a46e072',
    leather: '64ff549d',
  },
  roofs: {
    'logs kept': 'c80aab70',
    'logs kept snow': 'f12e4083',
    'logs ruined': 'f25b09b5',
    'logs ruined snow': '43d05521',
    'logs weathered': 'c80aab70',
    'logs weathered snow': 'f12e4083',
    'sod kept': 'd1f7a86d',
    'sod kept snow': 'b956f1bb',
    'sod ruined': 'dd5fe619',
    'sod ruined snow': '846490ed',
    'sod weathered': '2bf2723e',
    'sod weathered snow': 'd8ee5d4e',
    'shingles kept': '27dea5ef',
    'shingles kept snow': '226a5419',
    'shingles ruined': 'f09c7981',
    'shingles ruined snow': '51d2f58a',
    'shingles weathered': '27dea5ef',
    'shingles weathered snow': '226a5419',
    'slate kept': 'aa6f1ec9',
    'slate kept snow': '5d4d5374',
    'slate ruined': '4242c3ab',
    'slate ruined snow': '0e57ddb9',
    'slate weathered': 'aa6f1ec9',
    'slate weathered snow': '5d4d5374',
    'thatch kept': '3b32ba26',
    'thatch kept snow': '0ab2b771',
    'thatch ruined': '69e06580',
    'thatch ruined snow': 'e75e0de3',
    'thatch weathered': '3b32ba26',
    'thatch weathered snow': '0ab2b771',
    'tiles kept': '1b803b54',
    'tiles kept snow': 'aefc211a',
    'tiles ruined': '23bb72ad',
    'tiles ruined snow': 'ff198ec0',
    'tiles weathered': '1b803b54',
    'tiles weathered snow': 'aefc211a',
  },
  roofShapes: {
    'gable sod': '6367050b',
    'gable tiles': '3731b315',
    'pyramid sod': 'fc66ec92',
    'pyramid tiles': '3adeda54',
    'shed sod': '11d66138',
    'shed tiles': 'cde9a9ed',
  },
  foliage: {
    leafy: 'e0796c5c',
    pine: '26c4e422',
    bush: 'e832a790',
  },
  effects: {
    darkness: 'a1138b59',
    fog: 'ac6f054b',
    smoke: 'bfbbf4ae',
    poison: '0641ada8',
    fire: '7b856179',
  },
  backgrounds: {
    'grass with mud': '10c1d340',
    'dirt with snow': '064a9eb8',
    'sand with gravel': 'e5f94e1f',
    'mud with rock': '6fc8fb5c',
    'snow with cave-floor': 'e082b321',
    'gravel with dark-cave-floor': 'b395ed7b',
    'rock with flagstones': '72eba046',
    'cave-floor with squared-flagstones': '9450cba1',
    'dark-cave-floor with cobblestones': '89d1069a',
    'flagstones with brick': 'e6d6a0ae',
    'squared-flagstones with planks': 'a18444be',
    'cobblestones with shallow-water': 'e5f924ff',
    'brick with deep-water': '78eb818d',
    'planks with lava': '9e0e06c5',
    'shallow-water with ice': 'eb0f1b48',
    'deep-water with grass': '47c023e3',
    'lava with dirt': 'b95f8989',
    'ice with sand': '833ad617',
  },
  floorTiles: {
    grass: '49acf1e2',
    dirt: 'ebd77876',
    sand: 'f0fa44ca',
    mud: 'e2c81530',
    snow: '8d054e2d',
    gravel: 'e6cd04b0',
    rock: 'a694a092',
    'cave-floor': '62c90d30',
    'dark-cave-floor': 'ac0dc403',
    flagstones: '1a49c5d8',
    'squared-flagstones': '50ecc5ab',
    cobblestones: '758835c5',
    brick: '9eb6bc49',
    planks: 'b30b3718',
    'shallow-water': 'ad42eb80',
    'deep-water': '9afc8af8',
    lava: '90a664ac',
    ice: '201a3551',
  },
};
