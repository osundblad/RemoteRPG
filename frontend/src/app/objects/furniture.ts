import {
  baseSpec,
  Field,
  flag,
  numberSetting,
  ObjectGenerator,
  ObjectSpec,
  PX_PER_SQUARE,
  Settings,
  text,
} from './object-generator';
import { Carpet, CarpetPattern, CLOTH, cornerFold, drawCarpet, LEATHERS } from './carpets';
import {
  BROKEN,
  brokenPad,
  Chair,
  CHAIR_KINDS,
  ChairKind,
  chairParts,
  drawChair,
  MATERIALS,
  paintChance,
  PAINTS,
} from './chairs';
import { TABLES } from './tables';
import { random } from './noise';
import {
  Bed,
  BED_KINDS,
  BedKind,
  bedParts,
  bedPatternChance,
  drawBed,
  FRAMED,
  FUR_COLORS,
  FUR_LARGEST,
  furPad,
  FURS,
} from './beds';

export * from './carpets';

/**
 * Furniture seen from above, for maps, one piece at a time on the Furniture tab, by its kind and, for kinds with more
 * than one, its type: carpets (carpets.ts), chairs (chairs, stools, high seats and thrones, chairs.ts), tables
 * (tables.ts) and beds (beds, cots, pallets and bedrolls, beds.ts).
 */

const CLOTH_OPTIONS = Object.entries(CLOTH).map(([value, c]) => ({ value, label: c.label }));
const LEATHER_OPTIONS = Object.entries(LEATHERS).map(([value, c]) => ({ value, label: c.label }));
/** How a carpet may lie: flat, a corner turned over, or thrown down in a heap. */
const LIES = [
  { value: 'flat', label: 'Flat' },
  { value: 'corner', label: 'Corner turned over' },
  { value: 'heap', label: 'Thrown in a heap' },
];

/** The kinds whose types are picked in a setting of their own (so each kind remembers its type), and the settings. */
const TYPE_KEYS: Record<string, { key: string; first: string; types: Record<string, unknown> }> = {
  chair: { key: 'chairType', first: 'chair', types: CHAIR_KINDS },
  bed: { key: 'bedType', first: 'singleBed', types: BED_KINDS },
};

const kindOf = (s: Settings) => text(s, 'kind', 'carpet');
/** The piece itself: the chair's or bed's type, or the kind where it has only one. */
const typeOf = (s: Settings) => {
  const kind = kindOf(s);
  if (!Object.hasOwn(TYPE_KEYS, kind)) {
    return kind;
  }
  const { key, first, types } = TYPE_KEYS[kind];
  const type = text(s, key, first);
  return Object.hasOwn(types, type) ? type : first;
};
const isCarpet = (s: Settings) => kindOf(s) === 'carpet';
const isChair = (s: Settings) => kindOf(s) === 'chair';
const isTable = (s: Settings) => kindOf(s) === 'table';
const isBed = (s: Settings) => kindOf(s) === 'bed';
/** Whether a bed has a wooden frame: all but a straw pallet and a bedroll. */
const isFramedBed = (s: Settings) => FRAMED.includes(typeOf(s) as BedKind);
/** Whether a bed has pillows: all but a bedroll, whose roll is its pillow. */
const hasPillows = (s: Settings) => isBed(s) && typeOf(s) !== 'bedroll';
/** Whether the piece comes in a rectangular or a round shape: a carpet, a table or a stool. */
const hasShape = (s: Settings) => isCarpet(s) || isTable(s) || typeOf(s) === 'stool';
const isRound = (s: Settings) => hasShape(s) && text(s, 'shape', 'rectangle') === 'round';
const isRect = (s: Settings) => isCarpet(s) && !isRound(s);
/** The pattern chosen: a carpet's, or a bed's blanket's (which may be left to chance). */
const patternOf = (s: Settings) =>
  isCarpet(s)
    ? text(s, 'pattern', 'border')
    : isBed(s)
      ? text(s, 'blanketPattern', 'chance')
      : 'plain';
const hasPattern = (s: Settings) => !['plain', 'chance', 'none'].includes(patternOf(s));
/** Whether a bed has a blanket: unless it was chosen to have none. */
const hasBlanket = (s: Settings) => isBed(s) && text(s, 'blanketPattern', 'chance') !== 'none';
const hasBorder = (s: Settings) => ['border', 'both'].includes(patternOf(s));
const hasBand = (s: Settings) => ['band', 'both'].includes(patternOf(s));
/** Whether a chair of the settings has cloth: a chair or stool with a cushion, a high seat or throne with a cover. */
const hasCloth = (s: Settings) =>
  ['chair', 'stool'].includes(typeOf(s))
    ? flag(s, 'cushion')
    : isChair(s) && text(s, 'cover', 'cushion') !== 'none';
/** Whether a chair's cushion or cover is leather. */
const isLeather = (s: Settings) => hasCloth(s) && text(s, 'upholstery', 'cloth') === 'leather';
/** Whether a chair is of wood (or stone, or gilding): every kind of chair is. */
const isWooden = (s: Settings) => isChair(s) || isFramedBed(s);
const isGrand = (s: Settings) => ['highSeat', 'throne'].includes(typeOf(s));

/** The tables' settings that the other furniture has too, by other bounds, and what they are called here. */
const TABLE_KEYS: Record<string, string> = {
  width: 'tableWidth',
  height: 'tableDepth',
  messiness: 'tableMessiness',
};
/** What a setting of the tables is called here. */
const tableKey = (key: string) => TABLE_KEYS[key] ?? key;

/** The settings of the tables, as tables.ts takes them: its keys for those of the tables' settings there are. */
export function tableOf(settings: Settings): Settings {
  return Object.fromEntries(
    Object.keys(TABLES.defaults)
      .filter((key) => tableKey(key) in settings)
      .map((key) => [key, settings[tableKey(key)]]),
  );
}

/**
 * The tables' own settings, shown for a table (its shape is the one the other furniture has): its size above the line,
 * as the others' is.
 */
const TABLE_FIELDS: readonly Field[] = TABLES.fields
  .filter((field) => field.key !== 'shape')
  .map((field) => ({
    ...field,
    key: tableKey(field.key),
    fixed: field.key === 'width' || field.key === 'height',
    showIf: (s) => isTable(s) && (!field.showIf || field.showIf(tableOf(s))),
  }));

export const FURNITURE: ObjectGenerator = {
  id: 'furniture',
  label: 'Furniture',
  randomizable: true,
  previewSquares: 5,
  fields: [
    {
      key: 'kind',
      label: 'Kind',
      fixed: true,
      leading: true,
      type: 'select',
      options: [
        { value: 'carpet', label: 'Carpets' },
        { value: 'chair', label: 'Chairs' },
        { value: 'table', label: 'Tables' },
        { value: 'bed', label: 'Beds' },
      ],
    },
    {
      key: 'chairType',
      label: 'Type',
      fixed: true,
      leading: true,
      type: 'select',
      options: Object.entries(CHAIR_KINDS).map(([value, k]) => ({ value, label: k.label })),
      showIf: isChair,
    },
    {
      key: 'bedType',
      label: 'Type',
      fixed: true,
      leading: true,
      type: 'select',
      options: Object.entries(BED_KINDS).map(([value, k]) => ({ value, label: k.label })),
      showIf: isBed,
    },
    {
      key: 'shape',
      label: 'Shape',
      fixed: true,
      type: 'select',
      options: [
        { value: 'rectangle', label: 'Rectangular' },
        { value: 'round', label: 'Round' },
      ],
      showIf: hasShape,
    },
    {
      key: 'width',
      label: 'Width (squares)',
      fixed: true,
      title: 'Across; for a round one, its size',
      type: 'number',
      min: 0.3,
      max: 12,
      step: 0.1,
      showIf: (s) => !isTable(s),
    },
    {
      key: 'length',
      label: 'Length (squares)',
      fixed: true,
      type: 'number',
      min: 0.3,
      max: 12,
      step: 0.1,
      showIf: (s) => !isTable(s) && !isRound(s),
    },
    ...TABLE_FIELDS.filter((field) => field.fixed),
    {
      key: 'lies',
      label: 'Lies',
      fixed: true,
      title: 'How the carpet lies: flat, a corner turned over, or thrown down in a heap',
      type: 'select',
      options: LIES,
      showIf: isCarpet,
    },
    ...TABLE_FIELDS.filter((field) => !field.fixed),
    {
      key: 'material',
      label: 'Material',
      type: 'select',
      options: Object.entries(MATERIALS).map(([value, m]) => ({ value, label: m.label })),
      showIf: isWooden,
    },
    {
      key: 'paint',
      label: 'Paint',
      title: 'Left to chance, half the neat chairs are painted, fewer the more worn',
      type: 'select',
      options: [
        { value: 'chance', label: 'By chance' },
        { value: 'none', label: 'None' },
        ...Object.entries(PAINTS).map(([value, p]) => ({ value, label: p.label })),
      ],
      showIf: (s) => ['chair', 'stool', 'highSeat'].includes(typeOf(s)) || isFramedBed(s),
    },
    {
      key: 'back',
      label: 'Back',
      type: 'select',
      options: [
        { value: 'slats', label: 'Slats' },
        { value: 'spindles', label: 'Spindles' },
        { value: 'solid', label: 'Solid' },
      ],
      showIf: (s) => typeOf(s) === 'chair',
    },
    {
      key: 'cushion',
      label: 'Cushion',
      type: 'checkbox',
      showIf: (s) => ['chair', 'stool'].includes(typeOf(s)),
    },
    {
      key: 'bend',
      label: 'Back bend',
      title:
        'How much the spindle back bends round the sitter: from straight to a quarter of a circle',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Straight',
      top: 'Curved',
      showIf: (s) => typeOf(s) === 'chair' && text(s, 'back') === 'spindles',
    },
    {
      key: 'ornaments',
      label: 'Ornaments',
      title:
        'A solid back with dots or squares at its ends or middle; a high seat with a rosette and carved arms',
      type: 'checkbox',
      showIf: (s) =>
        (typeOf(s) === 'chair' && text(s, 'back') === 'solid') || typeOf(s) === 'highSeat',
    },
    {
      key: 'cover',
      label: 'Seat',
      title: 'What lies on the seat',
      type: 'select',
      options: [
        { value: 'cushion', label: 'Cushion' },
        { value: 'cloth', label: 'Cloth' },
        { value: 'none', label: 'Nothing' },
      ],
      showIf: isGrand,
    },
    {
      key: 'steps',
      label: 'Steps',
      title:
        'Steps up to the throne; with steps, about half the thrones also stand on a platform reaching to their sides',
      type: 'select',
      options: [
        { value: 'none', label: 'None' },
        { value: 'one', label: 'One' },
        { value: 'two', label: 'Two' },
      ],
      showIf: (s) => typeOf(s) === 'throne',
    },
    {
      key: 'trim',
      label: 'Gilded trim',
      type: 'checkbox',
      showIf: (s) => ['highSeat', 'throne'].includes(typeOf(s)),
    },
    {
      key: 'upholstery',
      label: 'Upholstery',
      title: "What a chair's cushion or a seat's cover is made of",
      type: 'select',
      options: [
        { value: 'cloth', label: 'Cloth' },
        { value: 'leather', label: 'Leather' },
      ],
      showIf: hasCloth,
    },
    {
      key: 'color',
      label: 'Color',
      title: "A carpet's, a cushion's or a blanket's",
      type: 'select',
      options: CLOTH_OPTIONS,
      // A bed's is its blanket's, or a bedroll's roll's.
      showIf: (s) =>
        isCarpet(s) || (hasCloth(s) && !isLeather(s)) || hasBlanket(s) || typeOf(s) === 'bedroll',
    },
    {
      key: 'leatherColor',
      label: 'Leather',
      title: "The leather's color",
      type: 'select',
      options: LEATHER_OPTIONS,
      showIf: isLeather,
    },
    {
      key: 'pattern',
      label: 'Pattern',
      type: 'select',
      options: [
        { value: 'plain', label: 'One color' },
        { value: 'border', label: 'Border' },
        { value: 'band', label: 'Band inside the edge' },
        { value: 'both', label: 'Border and band' },
      ],
      showIf: isCarpet,
    },
    {
      key: 'blanketPattern',
      label: 'Blanket',
      title:
        'The blanket and its pattern (left to chance, most four-posters have a patterned blanket, hardly any other ' +
        'bed), or no blanket',
      type: 'select',
      options: [
        { value: 'chance', label: 'Pattern by chance' },
        { value: 'plain', label: 'One color' },
        { value: 'border', label: 'Border' },
        { value: 'band', label: 'Band inside the edge' },
        { value: 'both', label: 'Border and band' },
        { value: 'none', label: 'No blanket' },
      ],
      showIf: isBed,
    },
    {
      key: 'patternColor',
      label: 'Pattern color',
      type: 'select',
      options: CLOTH_OPTIONS,
      showIf: hasPattern,
    },
    {
      key: 'borderWidth',
      label: 'Border width',
      title: "As a share of the carpet's shorter side",
      type: 'number',
      min: 0.02,
      max: 0.3,
      step: 0.01,
      showIf: hasBorder,
    },
    {
      key: 'bandInset',
      label: 'Band inset',
      title: "How far in from the edge the band lies, as a share of the carpet's shorter side",
      type: 'number',
      min: 0.02,
      max: 0.35,
      step: 0.01,
      showIf: hasBand,
    },
    {
      key: 'bandWidth',
      label: 'Band width',
      type: 'number',
      min: 0.01,
      max: 0.15,
      step: 0.01,
      showIf: hasBand,
    },
    {
      key: 'fringe',
      label: 'Fringe',
      title: 'Tassels along the two short ends',
      type: 'checkbox',
      showIf: isRect,
    },
    {
      key: 'fringeColor',
      label: 'Fringe color',
      type: 'select',
      options: CLOTH_OPTIONS,
      showIf: (s) => isRect(s) && flag(s, 'fringe'),
    },
    {
      key: 'pillows',
      label: 'Pillows',
      type: 'select',
      options: [
        { value: 'none', label: 'None' },
        { value: 'one', label: 'One' },
        { value: 'two', label: 'Two' },
      ],
      showIf: hasPillows,
    },
    {
      key: 'sheet',
      label: 'Turned-down sheet',
      title: 'The sheet folded back over the top of the blanket',
      type: 'checkbox',
      showIf: (s) => isFramedBed(s) && hasBlanket(s),
    },
    {
      key: 'fur',
      label: 'Fur throw',
      title: 'A pelt across the foot of the bed',
      type: 'checkbox',
      showIf: isBed,
    },
    {
      key: 'furColor',
      label: 'Fur color',
      title:
        "The pelt's color, its hairs each a little lighter or darker: left to chance, or chosen",
      type: 'select',
      options: [
        { value: 'chance', label: 'By chance' },
        ...Object.entries(FUR_COLORS).map(([value, f]) => ({ value, label: f.label })),
      ],
      showIf: (s) => isBed(s) && flag(s, 'fur'),
    },
    {
      key: 'furSize',
      label: 'Fur size',
      title:
        'How large the pelt is: as it lies on the foot half, up to 2.4 times as long and wide (on a framed bed, room allowing: a little past its edge at most)',
      type: 'slider',
      min: 1,
      max: FUR_LARGEST,
      bottom: 'Normal',
      top: 'Huge',
      showIf: (s) => isBed(s) && flag(s, 'fur'),
    },
    {
      key: 'furLength',
      label: 'Fur length',
      title: "How long the fur's hairs are: from short and sleek to long and shaggy",
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Short',
      top: 'Long',
      showIf: (s) => isBed(s) && flag(s, 'fur'),
    },
    {
      key: 'canopy',
      label: 'Canopy',
      title: 'A frame from post to post',
      type: 'checkbox',
      showIf: (s) => typeOf(s) === 'fourPoster',
    },
    {
      key: 'unevenness',
      label: 'Unevenness',
      title:
        'From lying flat to rumpled, with folds and creases, and at the end crumpled in deep folds',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Flat',
      top: 'Rumpled',
      showIf: isCarpet,
    },
    {
      key: 'ragged',
      label: 'Edges',
      title: 'From neat, almost straight edges to worn, wavy ones',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Neat',
      top: 'Worn',
      showIf: isCarpet,
    },
    {
      key: 'pile',
      label: 'Pile',
      title: 'From a thin, flat weave to thick, fluffy wool',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Flat-woven',
      top: 'Fluffy',
      showIf: (s) => isCarpet(s) || hasBlanket(s),
    },
    {
      key: 'decoration',
      label: 'Decoration',
      title:
        'From plain to kitschy, carved in its wood with a few gems, on the back and the rear of the sides first',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Plain',
      top: 'Kitschy',
      showIf: isGrand,
    },
    {
      key: 'mood',
      label: 'Carvings',
      title: 'From nice (leaves, suns, fish) to horrible (skulls, claws, thorns)',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Nice',
      top: 'Horrible',
      showIf: (s) => isGrand(s) && numberSetting(FURNITURE, 'decoration', s) > 0,
    },
    {
      key: 'messiness',
      label: 'Messiness',
      title:
        'From a made bed to a messy one: the blanket crumpled, pulled aside and a corner thrown back, the sheet wrinkled, the pillows askew, the fur slipping',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Made',
      top: 'Messy',
      showIf: isBed,
    },
    {
      key: 'wear',
      label: 'Wear',
      title:
        'From neat to broken: darker wood, scuffs, chipped paint and faded cloth, then missing slats and cracks, and at the end parts broken off',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Neat',
      top: 'Broken',
      showIf: (s) => isChair(s) || isBed(s),
    },
    {
      key: 'grain',
      label: 'Grain',
      title: 'From smooth, fine cloth to a coarse, rough weave',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Smooth',
      top: 'Coarse',
      // Not for a bed, whose linen is always smooth.
      showIf: (s) => isCarpet(s) || hasCloth(s),
    },
  ],
  defaults: {
    kind: 'carpet',
    chairType: 'chair',
    bedType: 'singleBed',
    ...Object.fromEntries(
      Object.entries(TABLES.defaults).map(([key, value]) => [tableKey(key), value]),
    ),
    shape: 'rectangle',
    width: 3,
    length: 5,
    color: 'red',
    pattern: 'border',
    patternColor: 'gold',
    borderWidth: 0.08,
    bandInset: 0.14,
    bandWidth: 0.03,
    fringe: true,
    fringeColor: 'cream',
    unevenness: 0.4,
    ragged: 0.4,
    grain: 0.5,
    material: 'oak',
    paint: 'chance',
    back: 'slats',
    cushion: false,
    bend: 0.5,
    ornaments: false,
    decoration: 0,
    mood: 0.2,
    cover: 'cushion',
    steps: 'one',
    trim: true,
    wear: 0.2,
    pillows: 'two',
    blanketPattern: 'chance',
    sheet: true,
    fur: false,
    furColor: 'chance',
    furSize: 1,
    furLength: 1,
    upholstery: 'cloth',
    leatherColor: 'saddle',
    canopy: true,
    messiness: 0.2,
    lies: 'flat',
    pile: 0,
  },

  /**
   * Picking a kind or a type gives the piece its own size: a carpet of three by five squares, a chair of a little over
   * half a square. (A table's size is its own, kept apart.)
   */
  adjust(key: string, settings: Settings): Settings {
    if (!['kind', 'chairType', 'bedType'].includes(key)) {
      return settings;
    }
    const type = chairOrBed(settings);
    return type
      ? { ...settings, width: type.width, length: type.length }
      : { ...settings, width: 3, length: 5 };
  },

  spec(settings: Settings, seed?: number): ObjectSpec {
    if (isTable(settings)) {
      return TABLES.spec(tableOf(settings));
    }
    const round = isRound(settings);
    const width = numberSetting(FURNITURE, 'width', settings);
    const length = round ? width : numberSetting(FURNITURE, 'length', settings);
    const chair = isChair(settings) ? chairOrBed(settings) : undefined;
    const bed = isBed(settings) ? chairOrBed(settings) : undefined;
    // Its picture grown round it for a fur or broken parts reaching past it: as it is drawn.
    const drawn =
      seed === undefined
        ? undefined
        : bed
          ? bedOf(settings, seed)
          : chair && chairOf(settings, seed);
    const grown = drawn ? drawn.pad : bed && furPadOf(settings, typeOf(settings) as BedKind);
    const pad = ((grown ?? 0) * 2) / PX_PER_SQUARE;
    return baseSpec({
      name: bed
        ? bed.name
        : chair
          ? round
            ? 'Round stool'
            : chair.name
          : round
            ? 'Round carpet'
            : 'Carpet',
      width: width + pad,
      height: length + pad,
      round,
      color: bed
        ? clothOf(settings, 'color', 'red')
        : chair && isWooden(settings)
          ? (MATERIALS[text(settings, 'material', 'oak')] ?? MATERIALS['oak']).color
          : clothOf(settings, 'color', 'red'),
    });
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    if (isChair(settings)) {
      drawChair(ctx, chairOf(settings, seed));
    } else if (isTable(settings)) {
      TABLES.draw(ctx, tableOf(settings), seed);
    } else if (isBed(settings)) {
      drawBed(ctx, bedOf(settings, seed));
    } else {
      drawCarpet(ctx, carpetOf(settings, seed), 0, 0);
    }
  },
};

/** The chair's or bed's type, with its name and size; undefined for other kinds. */
function chairOrBed(settings: Settings) {
  return isChair(settings)
    ? CHAIR_KINDS[typeOf(settings) as ChairKind]
    : isBed(settings)
      ? BED_KINDS[typeOf(settings) as BedKind]
      : undefined;
}

/**
 * Furniture settings saved when every piece was a kind ("throne", "bunk"): the piece is its kind's type now. Any other
 * settings as they are.
 */
export function migratedFurniture(settings: Settings): Settings {
  const piece = settings['kind'];
  if (typeof piece !== 'string' || Object.hasOwn(TYPE_KEYS, piece)) {
    return settings;
  }
  const found = Object.entries(TYPE_KEYS).find(([, own]) => Object.hasOwn(own.types, piece));
  return found ? { ...settings, kind: found[0], [found[1].key]: piece } : settings;
}

/** The settings of a table saved when tables had a tab of their own, as furniture. */
export function furnitureOfTable(settings: Settings): Settings {
  return {
    ...Object.fromEntries(Object.entries(settings).map(([key, value]) => [tableKey(key), value])),
    kind: 'table',
  };
}

/** How much a bed's picture is grown each way past it, in pixels, for its fur (see furPad). */
function furPadOf(settings: Settings, kind: BedKind): number {
  const n = (key: string) => numberSetting(FURNITURE, key, settings);
  return furPad(
    kind,
    n('width') * PX_PER_SQUARE,
    n('length') * PX_PER_SQUARE,
    flag(settings, 'fur'),
    n('furSize'),
    n('furLength'),
  );
}

function clothOf(settings: Settings, key: string, otherwise: string): string {
  return (CLOTH[text(settings, key, otherwise)] ?? CLOTH[otherwise]).color;
}

/** The carpet the settings describe, with the seed that makes its noise. */
export function carpetOf(settings: Settings, seed: number): Carpet {
  const n = (key: string) => numberSetting(FURNITURE, key, settings);
  const round = isRound(settings);
  const width = n('width') * PX_PER_SQUARE;
  const height = (round ? n('width') : n('length')) * PX_PER_SQUARE;
  const pattern = text(settings, 'pattern', 'border');
  const lies = text(settings, 'lies', 'flat');
  return {
    round,
    width,
    height,
    main: clothOf(settings, 'color', 'red'),
    pattern: (['plain', 'border', 'band', 'both'].includes(pattern)
      ? pattern
      : 'border') as CarpetPattern,
    patternColor: clothOf(settings, 'patternColor', 'gold'),
    borderWidth: n('borderWidth'),
    bandInset: n('bandInset'),
    bandWidth: n('bandWidth'),
    fringe: !round && flag(settings, 'fringe'),
    fringeColor: clothOf(settings, 'fringeColor', 'cream'),
    unevenness: n('unevenness'),
    ragged: n('ragged'),
    grain: n('grain'),
    // Past half way, more and more crumpled in deep folds.
    crumple: Math.max(0, (n('unevenness') - 0.5) / 0.5) ** 1.3,
    // As it lies: a corner turned over, or thrown in a heap.
    fold: lies === 'corner' ? cornerFold(round, width, height, seed) : undefined,
    heap: lies === 'heap' || undefined,
    pile: n('pile') || undefined,
    seed,
  };
}

/**
 * The chair the settings describe, with its seed. Its paint, left to chance, comes with the design: half the neat
 * chairs are painted, fewer the more worn (see {@link paintChance}).
 */
export function chairOf(settings: Settings, seed: number): Chair {
  const n = (key: string) => numberSetting(FURNITURE, key, settings);
  const kind = (typeOf(settings) in CHAIR_KINDS ? typeOf(settings) : 'chair') as ChairKind;
  const round = isRound(settings);
  const width = n('width') * PX_PER_SQUARE;
  const height = (round ? n('width') : n('length')) * PX_PER_SQUARE;
  const materialKey = text(settings, 'material', 'oak');
  const material = MATERIALS[materialKey] ?? MATERIALS['oak'];
  const wear = n('wear');
  const paint = paintOf(
    settings,
    seed,
    ['chair', 'stool', 'highSeat'].includes(kind) && !['gilt', 'stone'].includes(materialKey),
  );
  const back = text(settings, 'back', 'slats');
  const leather = isLeather(settings);
  const chair: Chair = {
    kind,
    round,
    width,
    height,
    material: material.color,
    stone: materialKey === 'stone',
    gilt: materialKey === 'gilt',
    paint,
    back: (['solid', 'slats', 'spindles'].includes(back) ? back : 'slats') as Chair['back'],
    cushion: flag(settings, 'cushion'),
    cloth: leather
      ? (LEATHERS[text(settings, 'leatherColor', 'saddle')] ?? LEATHERS['saddle']).color
      : clothOf(settings, 'color', 'red'),
    leather,
    grain: n('grain'),
    bend: n('bend'),
    cover: (['cushion', 'cloth', 'none'].includes(text(settings, 'cover'))
      ? text(settings, 'cover')
      : 'cushion') as Chair['cover'],
    ornaments: flag(settings, 'ornaments'),
    decoration: n('decoration'),
    mood: n('mood'),
    steps: { none: 0, one: 1, two: 2 }[text(settings, 'steps', 'one')] ?? 1,
    trim: ['highSeat', 'throne'].includes(kind) && flag(settings, 'trim'),
    wear,
    seed,
  };
  return wear < BROKEN ? chair : { ...chair, pad: brokenPad(chairParts(chair), width, height) };
}

/**
 * The paint of a wooden piece the settings describe: none where it cannot be painted; chosen, or none; or, left to
 * chance, coming with the design: half the neat pieces painted, fewer the more worn (see {@link paintChance}).
 */
function paintOf(settings: Settings, seed: number, paintable: boolean): string | null {
  const wear = numberSetting(FURNITURE, 'wear', settings);
  const key = text(settings, 'paint', 'chance');
  const paints = Object.values(PAINTS).map((p) => p.color);
  const pick = random(seed ^ 0x45d9f3b);
  const byChance = pick() < paintChance(wear) ? paints[Math.floor(pick() * paints.length)] : null;
  return !paintable ? null : key === 'chance' ? byChance : (PAINTS[key]?.color ?? null);
}

/** The bed the settings describe, with its seed: its fur's pelt comes with the design. */
export function bedOf(settings: Settings, seed: number): Bed {
  const n = (key: string) => numberSetting(FURNITURE, key, settings);
  const kind = (typeOf(settings) in BED_KINDS ? typeOf(settings) : 'singleBed') as BedKind;
  const materialKey = text(settings, 'material', 'oak');
  const material = MATERIALS[materialKey] ?? MATERIALS['oak'];
  const framed = FRAMED.includes(kind);
  const main = clothOf(settings, 'color', 'red');
  const chosen = text(settings, 'blanketPattern', 'chance');
  // Left to chance: a pattern now and then (see bedPatternChance), of a kind, color and widths of its own.
  const pick = random(seed ^ 0x6a09e667);
  const patterns: CarpetPattern[] = ['border', 'band', 'both'];
  const colors = Object.values(CLOTH)
    .map((c) => c.color)
    .filter((c) => c !== main);
  const byChance = pick() < bedPatternChance(kind);
  const pattern: CarpetPattern =
    chosen === 'chance'
      ? byChance
        ? patterns[Math.floor(pick() * patterns.length)]
        : 'plain'
      : ((['plain', 'border', 'band', 'both'].includes(chosen)
          ? chosen
          : 'plain') as CarpetPattern);
  const chance = chosen === 'chance';
  const bed: Bed = {
    kind,
    width: n('width') * PX_PER_SQUARE,
    height: n('length') * PX_PER_SQUARE,
    pad: furPadOf(settings, kind),
    pile: n('pile'),
    material: material.color,
    stone: materialKey === 'stone',
    gilt: materialKey === 'gilt',
    paint: paintOf(settings, seed, framed && !['gilt', 'stone'].includes(materialKey)),
    cloth: main,
    // Bed linen is always smooth, as a tablecloth is: fine cloth, no grain.
    grain: 0,
    trim: false,
    wear: n('wear'),
    seed,
    pattern,
    patternColor: chance
      ? colors[Math.floor(pick() * colors.length)]
      : clothOf(settings, 'patternColor', 'gold'),
    borderWidth: chance ? 0.04 + pick() * 0.06 : n('borderWidth'),
    bandInset: chance ? 0.08 + pick() * 0.08 : n('bandInset'),
    bandWidth: chance ? 0.02 + pick() * 0.03 : n('bandWidth'),
    pillows: { none: 0, one: 1, two: 2 }[text(settings, 'pillows', 'two')] ?? 2,
    blanket: chosen !== 'none',
    sheet: framed && flag(settings, 'sheet'),
    fur: flag(settings, 'fur'),
    furColor:
      FUR_COLORS[text(settings, 'furColor', 'chance')]?.color ??
      FURS[Math.floor(random(seed ^ 0x1234567)() * FURS.length)],
    furSize: n('furSize'),
    furLength: n('furLength'),
    canopy: flag(settings, 'canopy'),
    messiness: n('messiness'),
  };
  if (!framed || bed.wear < BROKEN) {
    return bed;
  }
  // The fur, whose hairs take long to lay, has no part in how the frame breaks; it has a pad of its own.
  const broken = brokenPad(bedParts({ ...bed, fur: false }), bed.width, bed.height);
  return { ...bed, pad: Math.max(bed.pad ?? 0, broken) };
}
