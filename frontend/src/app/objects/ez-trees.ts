import {
  ASH_LARGE,
  ASH_MEDIUM,
  ASH_SMALL,
  ASPEN_LARGE,
  ASPEN_MEDIUM,
  ASPEN_SMALL,
  BUSH_1,
  BUSH_2,
  BUSH_3,
  DEFAULT_BRANCH,
  OAK_LARGE,
  OAK_MEDIUM,
  OAK_SMALL,
  PINE_LARGE,
  PINE_MEDIUM,
  PINE_SMALL,
} from './ez-tree/presets';
import { LeafType, TreeOptions } from './ez-tree/skeleton';
import { random } from './noise';
import {
  baseSpec,
  Field,
  flag,
  NumberField,
  numberSetting,
  ObjectGenerator,
  ObjectSpec,
  PX_PER_SQUARE,
  Settings,
  shade,
  text,
} from './object-generator';
import { Scheme, schemeFor, TREE_SCHEMES } from './tree-schemes';
import { drawGrown, MAX_LEAVES } from './trees-grown';
import type { TreePart } from './trees-classic';

/**
 * Trees made with EZ-Tree's own controls (https://github.com/dgreenheck/ez-tree): its presets, and every setting of
 * its branches and leaves that shows from above, grown as EZ-Tree grows them and drawn from above (trees-grown.ts).
 * Its settings that only show in 3D are left out: the branches' roundness (segments), the bark's textures, the
 * leaves' alpha test and rounded normals, the trellis, and the scene round the tree (wind, grass, the camera).
 */

/** EZ-Tree's presets, by the key the settings keep. */
export const EZ_PRESETS: Record<string, { label: string; options: TreeOptions }> = {
  oakSmall: { label: 'Oak, small', options: OAK_SMALL },
  oakMedium: { label: 'Oak, medium', options: OAK_MEDIUM },
  oakLarge: { label: 'Oak, large', options: OAK_LARGE },
  ashSmall: { label: 'Ash, small', options: ASH_SMALL },
  ashMedium: { label: 'Ash, medium', options: ASH_MEDIUM },
  ashLarge: { label: 'Ash, large', options: ASH_LARGE },
  aspenSmall: { label: 'Aspen, small', options: ASPEN_SMALL },
  aspenMedium: { label: 'Aspen, medium', options: ASPEN_MEDIUM },
  aspenLarge: { label: 'Aspen, large', options: ASPEN_LARGE },
  pineSmall: { label: 'Pine, small', options: PINE_SMALL },
  pineMedium: { label: 'Pine, medium', options: PINE_MEDIUM },
  pineLarge: { label: 'Pine, large', options: PINE_LARGE },
  bush1: { label: 'Bush 1', options: BUSH_1 },
  bush2: { label: 'Bush 2', options: BUSH_2 },
  bush3: { label: 'Bush 3', options: BUSH_3 },
};

/** The values given per level of branches, with the levels each has and its bounds (as EZ-Tree's sliders). */
const PER_LEVEL: readonly {
  key: keyof typeof DEFAULT_BRANCH;
  label: string;
  title: string;
  levels: readonly number[];
  min: number;
  max: number;
  step: number;
}[] = [
  {
    key: 'angle',
    label: 'Angle',
    title: "The angle at which a level's branches leave their parent, in degrees",
    levels: [1, 2, 3],
    min: 0,
    max: 180,
    step: 1,
  },
  {
    key: 'children',
    label: 'Children',
    title: "How many branches grow on each of a level's branches",
    levels: [0, 1, 2],
    min: 0,
    max: 100,
    step: 1,
  },
  {
    key: 'gnarliness',
    label: 'Gnarliness',
    title: "How much a level's branches bend at random, the thin ones most",
    levels: [0, 1, 2, 3],
    min: -0.5,
    max: 0.5,
    step: 0.01,
  },
  {
    key: 'length',
    label: 'Length',
    title: "How long a level's branches are",
    levels: [0, 1, 2, 3],
    min: 0.1,
    max: 100,
    step: 0.1,
  },
  {
    key: 'radius',
    label: 'Radius',
    title:
      "The trunk's thickness; for the other levels, the share of the parent's where they leave it",
    levels: [0, 1, 2, 3],
    min: 0.1,
    max: 5,
    step: 0.01,
  },
  {
    key: 'sections',
    label: 'Sections',
    title: "How many pieces a level's branches are made of: the more, the more they can bend",
    levels: [0, 1, 2, 3],
    min: 1,
    max: 20,
    step: 1,
  },
  {
    key: 'start',
    label: 'Start',
    title: "Where along its parent a level's branches start, from 0 (the bottom) to 1 (the end)",
    levels: [1, 2, 3],
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: 'taper',
    label: 'Taper',
    title: "How much a level's branches narrow towards their end, from 0 to 1",
    levels: [0, 1, 2, 3],
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: 'twist',
    label: 'Twist',
    title: "How much a level's branches turn about themselves as they grow",
    levels: [0, 1, 2, 3],
    min: -0.5,
    max: 0.5,
    step: 0.01,
  },
];

/** At most this many children each level can have, as EZ-Tree's sliders allow. */
const MAX_CHILDREN = [100, 10, 5];

const levelsOf = (settings: Settings) => Math.round(numberSetting(EZ_TREES, 'levels', settings));

/** The fields of a value given per level, each shown while the tree has that level. */
function perLevelFields(): NumberField[] {
  return PER_LEVEL.flatMap((p) =>
    p.levels.map((level): NumberField => ({
      key: `${p.key}${level}`,
      label: `Level ${level}`,
      title: p.title,
      type: 'number',
      min: p.min,
      max: p.key === 'children' ? MAX_CHILDREN[level] : p.max,
      step: p.step,
      group: p.label,
      // Children are had by the levels below the last; the other values by the levels there are.
      showIf: (s) => (p.key === 'children' ? level < levelsOf(s) : level <= levelsOf(s)),
    })),
  );
}

const FIELDS: readonly Field[] = [
  {
    key: 'preset',
    label: 'Preset',
    title:
      "Sets all of the tree's branches and leaves as one of EZ-Tree's presets, to change from there",
    type: 'select',
    options: Object.entries(EZ_PRESETS).map(([value, p]) => ({ value, label: p.label })),
  },
  {
    key: 'scheme',
    label: 'Colors',
    type: 'select',
    options: [
      { value: 'summer', label: 'Summer' },
      { value: 'spring', label: 'Spring, in bloom' },
      { value: 'autumn', label: 'Autumn' },
      { value: 'winter', label: 'Winter, snowy' },
      { value: 'dark', label: 'Dark forest' },
      { value: 'custom', label: 'Your own' },
    ],
  },
  {
    key: 'leafColor',
    label: 'Leaves',
    type: 'color',
    title: 'The color of the leaves, lit and shaded from it',
    showIf: (s) => s['scheme'] === 'custom',
  },
  {
    key: 'barkColor',
    label: 'Bark',
    type: 'color',
    showIf: (s) => s['scheme'] === 'custom',
  },
  { key: 'size', label: 'Size (squares across)', type: 'number', min: 0.5, max: 12, step: 0.5 },
  {
    key: 'blocksVision',
    label: 'Blocks vision',
    type: 'checkbox',
    title: 'With fog of war, the PCs cannot see past it',
  },
  {
    key: 'overhead',
    label: 'Over the tokens',
    type: 'checkbox',
    title:
      'The crown drawn over the tokens, and see-through while a token is under it; the trunk beneath them',
  },
  {
    key: 'type',
    label: 'Tree type',
    title:
      'Deciduous: each branch carries on as one of the next level. Evergreen: branches taper to a point, the higher the shorter',
    type: 'select',
    options: [
      { value: 'deciduous', label: 'Deciduous' },
      { value: 'evergreen', label: 'Evergreen' },
    ],
    group: 'Branches',
  },
  {
    key: 'levels',
    label: 'Levels',
    title: 'How many levels of branches grow on the trunk (0 for a trunk only)',
    type: 'number',
    min: 0,
    max: 3,
    step: 1,
    group: 'Branches',
  },
  {
    key: 'broken',
    label: 'Broken off',
    title: 'The chance that a branch is broken off part way, for dead trees (not in EZ-Tree)',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.01,
    group: 'Branches',
  },
  ...(['X', 'Y', 'Z'] as const).map((axis): NumberField => ({
    key: `force${axis}`,
    label: `Force ${axis}`,
    title: 'The direction the branches bend towards (Y is up)',
    type: 'number',
    min: -1,
    max: 1,
    step: 0.01,
    group: 'Branches',
  })),
  {
    key: 'forceStrength',
    label: 'Force strength',
    title:
      'How strongly the branches bend towards the force, the thin ones most; away from it when negative',
    type: 'number',
    min: -0.1,
    max: 0.1,
    step: 0.001,
    group: 'Branches',
  },
  ...perLevelFields(),
  {
    key: 'leafType',
    label: 'Type',
    title: 'The shape of the leaves',
    type: 'select',
    options: [
      { value: 'oak', label: 'Oak' },
      { value: 'ash', label: 'Ash' },
      { value: 'aspen', label: 'Aspen' },
      { value: 'pine', label: 'Pine needles' },
    ],
    group: 'Leaves',
  },
  {
    key: 'billboard',
    label: 'Billboard',
    title: 'Double: each leaf two sprigs at right angles, a fuller crown. Single: one',
    type: 'select',
    options: [
      { value: 'double', label: 'Double' },
      { value: 'single', label: 'Single' },
    ],
    group: 'Leaves',
  },
  {
    key: 'leafAngle',
    label: 'Angle',
    title: 'The angle at which the leaves leave their twig, in degrees',
    type: 'number',
    min: 0,
    max: 100,
    step: 1,
    group: 'Leaves',
  },
  {
    key: 'leafCount',
    label: 'Count',
    title: 'How many leaves each twig has (0 for a bare tree)',
    type: 'number',
    min: 0,
    max: 100,
    step: 1,
    group: 'Leaves',
  },
  {
    key: 'leafStart',
    label: 'Start',
    title: 'Where along their twig the leaves start, from 0 to 1',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.01,
    group: 'Leaves',
  },
  {
    key: 'leafSize',
    label: 'Size',
    type: 'number',
    min: 0,
    max: 10,
    step: 0.1,
    group: 'Leaves',
  },
  {
    key: 'leafVariance',
    label: 'Size variance',
    title: "How much the leaves' sizes differ, as a share of their size",
    type: 'number',
    min: 0,
    max: 1,
    step: 0.01,
    group: 'Leaves',
  },
];

/** A preset as settings: every value EZ-Tree's controls show, those for levels it leaves out from EZ-Tree's defaults. */
export function presetSettings(options: TreeOptions): Settings {
  const branch = options.branch;
  const settings: Settings = {
    type: options.type,
    levels: branch.levels,
    forceX: branch.force.direction.x,
    forceY: branch.force.direction.y,
    forceZ: branch.force.direction.z,
    forceStrength: branch.force.strength,
    leafType: options.leaves.type,
    billboard: options.leaves.double ? 'double' : 'single',
    leafAngle: options.leaves.angle,
    leafCount: options.leaves.count,
    leafStart: options.leaves.start,
    leafSize: options.leaves.size,
    leafVariance: options.leaves.sizeVariance,
  };
  for (const p of PER_LEVEL) {
    for (const level of p.levels) {
      settings[`${p.key}${level}`] = branch[p.key][level] ?? DEFAULT_BRANCH[p.key][level];
    }
  }
  return settings;
}

/** How a tree with the settings grows. */
export function optionsOf(settings: Settings): TreeOptions {
  const n = (key: string) => numberSetting(EZ_TREES, key, settings);
  const whole = (key: string) => Math.round(n(key));
  const levels = whole('levels');
  const perLevel = (key: keyof typeof DEFAULT_BRANCH, round = false) =>
    [0, 1, 2, 3].map((level) => {
      const field = `${key}${level}`;
      if (!EZ_TREES.fields.some((f) => f.key === field)) {
        return DEFAULT_BRANCH[key][level] ?? 0;
      }
      return round ? whole(field) : n(field);
    });
  const type = text(settings, 'type') === 'evergreen' ? 'evergreen' : 'deciduous';
  const leafType = text(settings, 'leafType', 'oak');
  const broken = n('broken');
  const options: TreeOptions = {
    type,
    branch: {
      levels,
      angle: perLevel('angle'),
      children: perLevel('children', true),
      force: {
        direction: { x: n('forceX'), y: n('forceY'), z: n('forceZ') },
        strength: n('forceStrength'),
      },
      gnarliness: perLevel('gnarliness'),
      length: perLevel('length'),
      radius: perLevel('radius'),
      sections: perLevel('sections', true),
      start: perLevel('start'),
      taper: perLevel('taper'),
      twist: perLevel('twist'),
      broken: [0, broken, broken, broken],
    },
    leaves: {
      type: (['oak', 'ash', 'aspen', 'pine'].includes(leafType) ? leafType : 'oak') as LeafType,
      angle: n('leafAngle'),
      count: whole('leafCount'),
      start: n('leafStart'),
      size: n('leafSize'),
      sizeVariance: n('leafVariance'),
      double: text(settings, 'billboard', 'double') !== 'single',
    },
  };
  return thinned(options);
}

/**
 * The options with no more leaves than are drawn ({@link MAX_LEAVES}), where fewer on each twig will do: larger, so
 * the crown stays as full. (Growing far more only to thin them out would take long.)
 */
function thinned(options: TreeOptions): TreeOptions {
  const { branch, leaves, type } = options;
  // A deciduous tree's branches each carry one of the next level on from their end, and a leaf at the end of a twig.
  const extra = type === 'deciduous' ? 1 : 0;
  let twigs = 1;
  for (let level = 0; level < branch.levels; level++) {
    twigs *= branch.children[level] + extra;
  }
  const grown = twigs * (leaves.count + extra);
  if (grown <= MAX_LEAVES || leaves.count === 0) {
    return options;
  }
  const count = Math.max(1, Math.floor(MAX_LEAVES / twigs) - extra);
  return {
    ...options,
    leaves: {
      ...leaves,
      count,
      size: leaves.size * Math.sqrt((leaves.count + extra) / (count + extra)),
    },
  };
}

/** The colors of a tree with the settings: a season's, or the leaves' and bark's own. */
export function ezScheme(settings: Settings): Scheme {
  const chosen = text(settings, 'scheme', 'summer');
  if (chosen === 'custom') {
    const leaves = color(settings, 'leafColor', '#4a7a32');
    return {
      dark: shade(leaves, -0.45),
      base: leaves,
      light: shade(leaves, 0.3),
      ink: shade(leaves, -0.65),
      accent: null,
      bark: color(settings, 'barkColor', '#6b5240'),
    };
  }
  const scheme = TREE_SCHEMES[chosen] ?? TREE_SCHEMES['summer'];
  // Needles stay green in autumn, as a pine's do.
  return schemeFor(scheme, text(settings, 'leafType') === 'pine' ? 'pine' : 'leafy');
}

/** The setting as a {@code #rrggbb} color, or {@code otherwise}. */
function color(settings: Settings, key: string, otherwise: string): string {
  const value = text(settings, key);
  return /^#[0-9a-f]{6}$/i.test(value) ? value : otherwise;
}

export const EZ_TREES: ObjectGenerator = {
  id: 'ezTree',
  label: 'EZ-Tree',
  fields: FIELDS,
  defaults: {
    preset: 'oakMedium',
    scheme: 'summer',
    leafColor: '#4a7a32',
    barkColor: '#6b5240',
    size: 3,
    blocksVision: false,
    overhead: true,
    broken: 0,
    ...presetSettings(OAK_MEDIUM),
  },

  adjust(key: string, settings: Settings): Settings {
    const preset = EZ_PRESETS[text(settings, 'preset')];
    return key === 'preset' && preset
      ? { ...settings, ...presetSettings(preset.options) }
      : settings;
  },

  spec(settings: Settings): ObjectSpec {
    const size = numberSetting(EZ_TREES, 'size', settings);
    const bare = Math.round(numberSetting(EZ_TREES, 'leafCount', settings)) === 0;
    return baseSpec({
      name: bare ? 'Dead tree' : text(settings, 'leafType') === 'pine' ? 'Pine' : 'Tree',
      width: size,
      height: size,
      round: true,
      color: ezScheme(settings).base,
      blocksVision: flag(settings, 'blocksVision'),
      // Over the tokens, its crown is over them and its trunk beneath them.
      image: true,
      overhead: flag(settings, 'overhead'),
    });
  },

  /** The tree over the tokens: all but its trunk, which is beneath them. */
  drawOverhead(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    drawEzTree(ctx, settings, seed, 'crown');
  },

  /** The tree beneath the tokens: the whole tree, or only its trunk when the rest is over them. */
  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    drawEzTree(ctx, settings, seed, flag(settings, 'overhead') ? 'trunk' : 'whole');
  },
};

/** Draws {@code part} of the tree the settings describe (see {@link TreePart}). */
function drawEzTree(
  ctx: CanvasRenderingContext2D,
  settings: Settings,
  seed: number,
  part: TreePart,
): void {
  const size = numberSetting(EZ_TREES, 'size', settings) * PX_PER_SQUARE;
  const scheme = ezScheme(settings);
  drawGrown(
    { ctx, c: size / 2, r: size * 0.44, scheme, seed, rand: random(seed), part },
    optionsOf(settings),
    scheme.bark,
  );
}
