import { inPolygon } from '../board/floor-geometry';
import { stairsKey } from '../board/stairs-ways';
import type { Stairs, StairsWay } from '../core/models';
import { random } from './noise';
import {
  baseSpec,
  channels,
  flag,
  numberSetting,
  ObjectGenerator,
  ObjectWall,
  ObjectSpec,
  PX_PER_SQUARE,
  Settings,
  shade,
  text,
} from './object-generator';
import { ROCK_TYPES } from './rock-types';
import { tracePolygon, type Point } from './shapes';
import {
  along,
  Hand,
  isSpiral,
  pathLength,
  planWalls,
  upDownSplit,
  StairPlan,
  stairPlan,
  StairShape,
  subPath,
} from './stair-shapes';
import { fbm3, palette, ridge } from './stones';

/**
 * A flight of stairs seen from above, marked the way SPI's DragonQuest marked them: an arrow along the flight, filled
 * for a flight going down (into the dark) and open for one going up (towards the light), so its way reads at a glance
 * without a word on the map. The flight runs from the bottom of the picture to its top (the object is turned on the
 * map to run another way); the steps are drawn across it, darker towards its low end, and a tag may name it: two
 * flights on a map with the same tag lead to each other.
 */

/** Which way the flight goes from where the arrow starts: up or down. */
export type Going = 'up' | 'down';

/** Which way a flight goes: up, down, or (a spiral) both, up one way round from where it is entered and down the other. */
export type Way = Going | 'upDown';

interface Material {
  label: string;
  /** The steps' color; null for none, the floor showing through. */
  color: string | null;
  /** The lines between the steps and along the sides. */
  line: string;
  /** Whether its steps have a pale edge on the step above each line, as worn stone and wood catch the light. */
  edges: boolean;
  /** Whether it is drawn in ink, its lines as thick as Line thickness says. */
  ink: boolean;
  /** The Stone generator's rock its steps are cut from, textured as that rock (see {@link rockStepPixels}). */
  rock?: string;
}

/** Where a tag may be written, along its arrow. */
const TAG_PLACES = [
  { value: 'top', label: 'Top', about: 'By the arrow’s head.' },
  { value: 'middle', label: 'Middle', about: 'On the arrow’s shaft.' },
  { value: 'bottom', label: 'Bottom', about: 'By the arrow’s tail, where it is entered.' },
];

/** The ink's usual color, nearly black. */
export const INK = '#161616';

export const STAIR_MATERIALS: Record<string, Material> = {
  stone: { label: 'Stone', color: '#9a958c', line: '#3b3833', edges: true, ink: false },
  limestone: {
    label: 'Limestone',
    color: ROCK_TYPES['limestone'].b,
    line: '#4f4a40',
    edges: true,
    ink: false,
    rock: 'limestone',
  },
  wood: { label: 'Wood', color: '#8a5a32', line: '#3a2412', edges: true, ink: false },
  ink: { label: 'Ink (map symbol)', color: '#f1ead8', line: INK, edges: false, ink: true },
  inkClear: { label: 'Ink, transparent', color: null, line: INK, edges: false, ink: true },
};

/**
 * The color of the lines between the steps and round the flight: the material's, or for ink the Line color setting
 * (black unless chosen, as on a light floor; white or gray shows on a dark one).
 */
export function lineColorOf(settings: Settings): string {
  const material = materialOf(settings);
  const chosen = text(settings, 'inkColor');
  return material.ink && /^#[0-9a-f]{6}$/i.test(chosen) ? chosen : material.line;
}

/** The walls' color on the map unless another is chosen: black, the first the wall tool offers. */
export const WALL_COLOR = '#000000';

/** The color of the flight's map walls: the Wall color setting, black when it is missing or not a color. */
export function wallColorOf(settings: Settings): string {
  const chosen = text(settings, 'wallColor');
  return /^#[0-9a-f]{6}$/i.test(chosen) ? chosen.toLowerCase() : WALL_COLOR;
}

/** The color the map object has where its picture is not shown: the steps', or the lines' for transparent ink. */
const objectColor = (settings: Settings) => materialOf(settings).color ?? lineColorOf(settings);

/** The arrow's colors: filled dark for down, open (pale, outlined dark) for up. */
export function arrowColors(going: Going): { fill: string; stroke: string } {
  return going === 'down'
    ? { fill: '#121212', stroke: '#f4f1ea' }
    : { fill: '#f4f1ea', stroke: '#121212' };
}

/** How many steps a flight this many squares long has: three a square, never fewer than two. */
export function stepCount(length: number): number {
  return Math.max(2, Math.round(length * 3));
}

const goingOf = (settings: Settings): Going => (text(settings, 'going') === 'up' ? 'up' : 'down');

const SHAPES: readonly StairShape[] = ['straight', 'quarter', 'lTurn', 'spiral'];

/** The flight's shape. */
export function shapeOf(settings: Settings): StairShape {
  const value = text(settings, 'shape') as StairShape;
  return SHAPES.includes(value) ? value : 'straight';
}

const handOf = (settings: Settings): Hand => (text(settings, 'hand') === 'left' ? 'left' : 'right');

/** Which way the flight goes: up and down only for a spiral, else as Going says (down unless up). */
export function wayOf(settings: Settings): Way {
  return text(settings, 'going') === 'upDown' && isSpiral(shapeOf(settings))
    ? 'upDown'
    : goingOf(settings);
}

/** The flight laid out, in squares, as its shape and sizes say. */
export function planOf(settings: Settings): StairPlan {
  return stairPlan(shapeOf(settings), handOf(settings), {
    width: numberSetting(STAIRS, 'width', settings),
    length: numberSetting(STAIRS, 'length', settings),
    second: numberSetting(STAIRS, 'second', settings),
    diameter: numberSetting(STAIRS, 'diameter', settings),
    pillar: numberSetting(STAIRS, 'pillar', settings),
    openFrom: numberSetting(STAIRS, 'openFrom', settings),
    openTo: numberSetting(STAIRS, 'openTo', settings),
  });
}

/**
 * How low each step lies, from where the flight starts: 0 the highest, 1 the lowest. Going up, the far end is the
 * highest; going down, the lowest. Going up and down, it is entered at both ends, half way between: up from its start
 * to where it parts ({@link upDownSplit}), down from its end to there, the highest step beside the lowest.
 */
export function treadLows(count: number, way: Way): number[] {
  const split = upDownSplit(count);
  return Array.from({ length: count }, (_, i) => {
    if (way === 'upDown') {
      return i < split
        ? 0.5 - (0.5 * (i + 1)) / split
        : 0.5 + (0.5 * (count - i)) / (count - split);
    }
    const u = count === 1 ? 0 : i / (count - 1);
    return way === 'down' ? u : 1 - u;
  });
}
const materialOf = (settings: Settings): Material =>
  STAIR_MATERIALS[text(settings, 'material')] ?? STAIR_MATERIALS['stone'];

/** The most a Line thickness setting makes the ink lines thicker than they are at their thinnest. */
export const THICKEST_INK = 5;

/**
 * How thick the lines between the steps are, in pixels, on a flight this many pixels wide: a fiftieth of its width,
 * from 2 to 5 pixels, times the Line thickness setting for ink (1 to {@link THICKEST_INK}).
 */
export function lineWidthOf(settings: Settings, across: number): number {
  const thinnest = Math.max(2, Math.min(5, across * 0.02));
  return materialOf(settings).ink
    ? thinnest * numberSetting(STAIRS, 'inkLine', settings)
    : thinnest;
}

/** The most characters a tag takes. */
export const TAG_LENGTH = 4;

/**
 * The tag the flight is marked with, without spaces round it; empty for none. {@code key} names another tag: going up
 * and down, the way up's (upTag) and the way down's (downTag).
 */
export function tagOf(settings: Settings, key = 'tag'): string {
  return text(settings, key).trim().slice(0, TAG_LENGTH);
}

/**
 * Where on the object a way is walked, {@code part} of the way along the flight: what an L-turn or the half of a spiral
 * going up and down needs, as the middle of the object is not on it. Nothing where it is the middle, but {@code always}.
 */
function walkedAt(plan: StairPlan, part: number, always: boolean): Pick<StairsWay, 'x' | 'y'> {
  const { at } = along(plan.path, pathLength(plan.path) * part);
  const x = Math.round((at.x / plan.width - 0.5) * 1e4) / 1e4 + 0;
  const y = Math.round((at.y / plan.height - 0.5) * 1e4) / 1e4 + 0;
  return x === 0 && y === 0 && !always ? {} : { x, y };
}

/**
 * Where the map object leads as stairs, by its tags; nothing without one. A flight up and down with the same tag twice
 * keeps the way up, as an object cannot lead to itself.
 */
function stairsOf(settings: Settings): { stairs?: Stairs } {
  const way = wayOf(settings);
  const up = way === 'upDown' ? tagOf(settings, 'upTag') : way === 'up' ? tagOf(settings) : '';
  const down =
    way === 'upDown' ? tagOf(settings, 'downTag') : way === 'down' ? tagOf(settings) : '';
  const plan = planOf(settings);
  // With walls of its own the flight always says which side of them it is on. Without, a spiral going one way is as good
  // as walked over its middle.
  const walls = flag(settings, 'walls');
  const at = (part: number) =>
    way !== 'upDown' && isSpiral(shapeOf(settings)) && !walls ? {} : walkedAt(plan, part, walls);
  const both = way === 'upDown';
  const stairs: Stairs = {
    ...(up ? { up: { tag: up, ...at(both ? 0.25 : 0.5) } } : {}),
    ...(down && stairsKey(down) !== stairsKey(up)
      ? { down: { tag: down, ...at(both ? 0.75 : 0.5) } }
      : {}),
  };
  return stairs.up || stairs.down ? { stairs } : {};
}

/** Where on the flight its tag is written. */
export type TagPlace = 'top' | 'middle' | 'bottom';

const tagPlaceOf = (settings: Settings, key = 'tagAt'): TagPlace => {
  const value = text(settings, key);
  return value === 'middle' || value === 'bottom' ? value : 'top';
};

/** Whether the settings are of a flight going up and down, with a tag for each way. */
const upAndDown = (settings: Settings): boolean => wayOf(settings) === 'upDown';

/**
 * How high step {@code i} of {@code steps} stands, counted from the bottom: 0 the lowest, 1 the highest. Going up, the
 * top is the highest; going down, the lowest.
 */
export function stepHeight(i: number, steps: number, going: Going): number {
  const along = i / (steps - 1);
  return going === 'up' ? along : 1 - along;
}

export const STAIRS: ObjectGenerator = {
  id: 'stairs',
  label: 'Stairs',
  fields: [
    {
      key: 'shape',
      label: 'Shape',
      type: 'select',
      fixed: true,
      leading: true,
      options: [
        { value: 'straight', label: 'Straight', icon: 'stairs-straight' },
        {
          value: 'quarter',
          label: 'Quarter turn',
          icon: 'stairs-quarter',
          about:
            'Straight steps, then a quarter turn round the inner corner, leaving through the side.',
        },
        {
          value: 'lTurn',
          label: 'L-turn',
          icon: 'stairs-l-turn',
          about: 'Straight steps, a quarter turn, and a second flight to the side.',
        },
        {
          value: 'spiral',
          label: 'Spiral',
          icon: 'stairs-spiral',
          about: 'Round a pillar, its steps all the way round but where it is open.',
        },
      ],
    },
    {
      key: 'hand',
      label: 'Turns',
      title: 'Which way the flight turns, walked from where it starts',
      type: 'select',
      fixed: true,
      leading: true,
      showIf: (settings) => shapeOf(settings) !== 'straight',
      options: [
        { value: 'right', label: 'Right' },
        { value: 'left', label: 'Left' },
      ],
    },
    {
      key: 'going',
      label: 'Going',
      type: 'select',
      fixed: true,
      leading: true,
      options: [
        {
          value: 'down',
          label: 'Down',
          about: 'A filled arrow: the flight goes down the way it points, into the dark.',
        },
        {
          value: 'up',
          label: 'Up',
          about: 'An open arrow: the flight goes up the way it points, towards the light.',
        },
        {
          value: 'upDown',
          label: 'Up and down',
          about: 'Two arrows from where it is entered: an open one up, a filled one down.',
          showIf: (settings) => isSpiral(shapeOf(settings)),
        },
      ],
    },
    {
      key: 'length',
      label: 'Length (squares)',
      title:
        'Along the flight, the way the arrow points; with a turn, up to the far side of the turn',
      type: 'number',
      min: 0.5,
      max: 20,
      step: 0.5,
      fixed: true,
      showIf: (settings) => !isSpiral(shapeOf(settings)),
    },
    {
      key: 'width',
      label: 'Width (squares)',
      title: 'Across the flight',
      type: 'number',
      min: 0.5,
      max: 10,
      step: 0.5,
      fixed: true,
      showIf: (settings) => !isSpiral(shapeOf(settings)),
    },
    {
      key: 'second',
      label: 'Second flight (squares)',
      title: 'How long the flight after the turn is',
      type: 'number',
      min: 0.5,
      max: 20,
      step: 0.5,
      fixed: true,
      showIf: (settings) => shapeOf(settings) === 'lTurn',
    },
    {
      key: 'diameter',
      label: 'Diameter (squares)',
      title: 'How far the spiral is across',
      type: 'number',
      min: 1,
      max: 10,
      step: 0.5,
      fixed: true,
      showIf: (settings) => isSpiral(shapeOf(settings)),
    },
    {
      key: 'pillar',
      label: 'Pillar radius (squares)',
      title:
        'How thick the pillar in the middle is, from its middle to its side: none at 0; at most four fifths of the spiral’s radius',
      type: 'number',
      min: 0,
      max: 4,
      step: 0.05,
      fixed: true,
      showIf: (settings) => isSpiral(shapeOf(settings)),
    },
    {
      key: 'openFrom',
      label: 'Open from (°)',
      title:
        'Where the spiral’s opening starts, in degrees clockwise from straight up (90 is to the right, 180 down); its steps go round from where the opening ends to here',
      type: 'number',
      min: 0,
      max: 360,
      step: 5,
      fixed: true,
      showIf: (settings) => isSpiral(shapeOf(settings)),
    },
    {
      key: 'openTo',
      label: 'Open to (°)',
      title:
        'Where the spiral’s opening ends, clockwise from where it starts; both the same: no opening, a whole turn of steps',
      type: 'number',
      min: 0,
      max: 360,
      step: 5,
      fixed: true,
      showIf: (settings) => isSpiral(shapeOf(settings)),
    },
    {
      key: 'material',
      label: 'Material',
      type: 'select',
      options: Object.entries(STAIR_MATERIALS).map(([value, m]) => ({ value, label: m.label })),
    },
    {
      key: 'inkLine',
      label: 'Line thickness',
      title: `How thick the ink lines between the steps and round the flight are: from thin up to ${THICKEST_INK} times as thick`,
      type: 'slider',
      min: 1,
      max: THICKEST_INK,
      bottom: 'Thin',
      top: 'Thick',
      showIf: (settings) => materialOf(settings).ink,
    },
    {
      key: 'inkColor',
      label: 'Line color',
      title:
        'The color of the ink lines between the steps and round the flight: black for a light floor, white or gray for a dark one',
      type: 'color',
      showIf: (settings) => materialOf(settings).ink,
    },
    {
      key: 'walls',
      label: 'Walls',
      title:
        'Thin map walls along the sides of the flight (and round a spiral’s pillar), leaving open where it is entered and left',
      type: 'checkbox',
    },
    {
      key: 'wallColor',
      label: 'Wall color',
      title:
        'The color the walls are drawn in on the map: black unless chosen, as the wall tool draws',
      type: 'color',
      showIf: (settings) => flag(settings, 'walls'),
    },
    {
      key: 'shadow',
      label: 'Shadow at the low end',
      title: 'The steps darken towards the bottom of the flight',
      type: 'checkbox',
    },
    {
      key: 'tag',
      newLine: true,
      label: 'Tag',
      title: `A short name written on the flight (up to ${TAG_LENGTH} characters). Two flights on a map with the same tag lead to each other; empty for none`,
      type: 'text',
      maxLength: TAG_LENGTH,
      showIf: (settings) => !upAndDown(settings),
    },
    {
      key: 'tagAt',
      label: 'Tag position',
      title: 'Where on the flight the tag is written; the arrow makes room for it',
      type: 'select',
      showIf: (settings) => !upAndDown(settings) && tagOf(settings) !== '',
      options: TAG_PLACES,
    },
    {
      key: 'upTag',
      newLine: true,
      label: 'Up tag',
      title: `A short name written on the way up (up to ${TAG_LENGTH} characters). Two flights on a map with the same tag lead to each other; empty for none`,
      type: 'text',
      maxLength: TAG_LENGTH,
      showIf: upAndDown,
    },
    {
      key: 'upTagAt',
      label: 'Up tag position',
      title:
        'Where on the way up its tag is written: by its arrow’s head, on its shaft or by its tail; the arrow makes room for it',
      type: 'select',
      showIf: (settings) => upAndDown(settings) && tagOf(settings, 'upTag') !== '',
      options: TAG_PLACES,
    },
    {
      key: 'downTag',
      newLine: true,
      label: 'Down tag',
      title: `A short name written on the way down (up to ${TAG_LENGTH} characters). Two flights on a map with the same tag lead to each other; empty for none`,
      type: 'text',
      maxLength: TAG_LENGTH,
      showIf: upAndDown,
    },
    {
      key: 'downTagAt',
      label: 'Down tag position',
      title:
        'Where on the way down its tag is written: by its arrow’s head, on its shaft or by its tail; the arrow makes room for it',
      type: 'select',
      showIf: (settings) => upAndDown(settings) && tagOf(settings, 'downTag') !== '',
      options: TAG_PLACES,
    },
  ],
  defaults: {
    shape: 'straight',
    hand: 'right',
    going: 'down',
    length: 2,
    width: 1,
    second: 1,
    diameter: 2,
    pillar: 0.15,
    openFrom: 165,
    openTo: 195,
    walls: false,
    wallColor: WALL_COLOR,
    material: 'stone',
    inkLine: 1,
    inkColor: INK,
    shadow: true,
    tag: '',
    tagAt: 'top',
    upTag: '',
    upTagAt: 'top',
    downTag: '',
    downTagAt: 'top',
  },
  previewSquares: 5,

  spec(settings: Settings): ObjectSpec {
    const way = wayOf(settings);
    const plan = planOf(settings);
    const tagged = (going: string, key: string) =>
      `${going}${tagOf(settings, key) ? ` ${tagOf(settings, key)}` : ''}`;
    return baseSpec({
      name: `${isSpiral(shapeOf(settings)) ? 'spiral stairs' : 'stairs'} ${way === 'upDown' ? `${tagged('up', 'upTag')} and ${tagged('down', 'downTag')}` : tagged(way, 'tag')}`,
      width: plan.width,
      height: plan.height,
      color: objectColor(settings),
      ...stairsOf(settings),
    });
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    if (shapeOf(settings) !== 'straight') {
      drawPlan(ctx, settings, seed);
      return;
    }
    const across = numberSetting(STAIRS, 'width', settings) * PX_PER_SQUARE;
    const length = numberSetting(STAIRS, 'length', settings) * PX_PER_SQUARE;
    const going = goingOf(settings);
    const material = materialOf(settings);
    const shadow = flag(settings, 'shadow');
    const tag = tagOf(settings);
    const rand = random(seed);
    const steps = stepCount(length / PX_PER_SQUARE);
    const depth = length / steps;
    const line = lineWidthOf(settings, across);
    const lines = lineColorOf(settings);

    ctx.save();
    ctx.translate(across / 2, length / 2);

    // A rock's steps: its texture, pixel by pixel, each step a patch of its own, darker the lower it stands.
    if (material.rock) {
      const dark = Array.from({ length: steps }, (_, i) =>
        shadow ? (1 - stepHeight(i, steps, going)) * 0.45 : 0,
      );
      const width = ctx.canvas.width;
      const height = ctx.canvas.height;
      const image = ctx.createImageData(width, height);
      image.data.set(rockStepPixels(material.rock, width, height, dark, seed));
      // Put as it is, beneath everything else: putImageData does not follow the canvas's turn and move.
      ctx.putImageData(image, 0, 0);
    }

    // The steps, from the bottom (i = 0) to the top, each a little different, darker the lower it stands.
    for (let i = 0; material.rock === undefined && i < steps; i++) {
      const low = 1 - stepHeight(i, steps, going);
      const y = length / 2 - (i + 1) * depth;
      if (material.color === null) {
        // Transparent: only the shadow, a see-through dark, on the floor beneath.
        if (shadow && low > 0) {
          ctx.fillStyle = `rgba(0, 0, 0, ${(low * 0.35).toFixed(3)})`;
          ctx.fillRect(-across / 2, y, across, depth);
        }
        continue;
      }
      const tint = (rand() - 0.5) * (material.edges ? 0.08 : 0);
      const dark = shadow ? low * (material.edges ? 0.45 : 0.25) : 0;
      ctx.fillStyle = shade(material.color, tint - dark);
      ctx.fillRect(-across / 2, y, across, depth);
      if (material === STAIR_MATERIALS['wood']) {
        woodGrain(ctx, rand, across, y, depth, material.line);
      } else if (material === STAIR_MATERIALS['stone']) {
        speckles(ctx, rand, across, y, depth, material.color);
      }
    }

    // The line between each step and the next, with the higher one's edge catching the light.
    for (let i = 1; i < steps; i++) {
      const y = length / 2 - i * depth;
      const higherAbove = stepHeight(i, steps, going) > stepHeight(i - 1, steps, going);
      if (material.edges && material.color !== null) {
        ctx.fillStyle = shade(material.color, 0.3);
        ctx.fillRect(-across / 2, higherAbove ? y - line : y, across, line);
      }
      ctx.fillStyle = lines;
      ctx.fillRect(-across / 2, y - line / 2, across, line);
    }

    // The sides and the ends of the flight, as thick as the lines between the steps, just inside its edge.
    ctx.strokeStyle = lines;
    ctx.lineWidth = line;
    ctx.strokeRect(-across / 2 + line / 2, -length / 2 + line / 2, across - line, length - line);

    const label = tag ? tagBox(tag, across, length, tagPlaceOf(settings)) : null;
    drawArrow(ctx, arrowOutline(across, length, label?.room), going, across, length);
    if (label) {
      drawTag(ctx, tag, label);
    }
    ctx.restore();
  },

  walls(settings: Settings): ObjectWall[] {
    if (!flag(settings, 'walls')) {
      return [];
    }
    const plan = planOf(settings);
    const color = wallColorOf(settings);
    // Going up and down, a wall across the flight where the way up meets the way down, its top over the other's foot.
    const parting =
      wayOf(settings) === 'upDown' ? plan.treads[upDownSplit(plan.treads.length)]?.front : null;
    // In squares from the object's middle, as a map object's walls are, to a millionth of a square (+ 0 makes -0 0).
    const x = (v: number) => Math.round((v - plan.width / 2) * 1e6) / 1e6 + 0;
    const y = (v: number) => Math.round((v - plan.height / 2) * 1e6) / 1e6 + 0;
    return [...planWalls(plan), ...(parting ? [parting] : [])].map(([a, b]) => ({
      x1: x(a.x),
      y1: y(a.y),
      x2: x(b.x),
      y2: y(b.y),
      kind: 'WALL',
      open: false,
      color,
      thickness: 'THIN',
    }));
  },
};

/**
 * The most noise samples a rock texture takes: a larger picture is textured a block of pixels at a time (2 × 2, 3 × 3
 * and so on), so that even the largest flight is quick.
 */
export const MOST_SAMPLES = 300_000;

/** The side of the blocks of pixels a picture this large is textured by, to take at most {@link MOST_SAMPLES}. */
export function textureBlock(width: number, height: number): number {
  return Math.max(1, Math.ceil(Math.sqrt((width * height) / MOST_SAMPLES)));
}

/** Rock textures already made, by what they were made from, so that a preview redraws quickly. */
const made = new Map<string, Uint8ClampedArray>();
const CACHED = 8;

/**
 * The steps of a flight cut from a rock of the Stone generator, {@code width} × {@code height} RGBA, the flight
 * running up the picture: each pixel colored as gl-rock's shader colors a rock (the rock's palette picked by fractal
 * noise, cracks added and taken away by ridged noise), a square of the flight as large as a boulder a square across.
 * Each step is a patch of its own (the noise taken at another depth), darkened by {@code dark} (one a step, from the
 * bottom: 0 not at all, 1 to black).
 */
export function rockStepPixels(
  rock: string,
  width: number,
  height: number,
  dark: number[],
  seed: number,
  layout?: StepLayout,
): Uint8ClampedArray {
  const key = JSON.stringify([rock, width, height, dark, seed, layout?.key ?? 'rows']);
  const cached = made.get(key);
  if (cached) {
    return cached;
  }
  const pixels = rockTexture(rock, width, height, dark, seed, layout);
  made.set(key, pixels);
  if (made.size > CACHED) {
    made.delete(made.keys().next().value!);
  }
  return pixels;
}

/**
 * Which step each pixel of a picture lies on, for a flight not straight up the picture: the step's number from where
 * the flight starts, or -1 off the flight; {@code key} tells the layouts apart, to keep their textures apart.
 */
export interface StepLayout {
  key: string;
  stepAt: (x: number, y: number) => number;
}

function rockTexture(
  rock: string,
  width: number,
  height: number,
  dark: number[],
  seed: number,
  layout?: StepLayout,
): Uint8ClampedArray {
  const type = ROCK_TYPES[rock] ?? ROCK_TYPES['limestone'];
  const unit = (hex: string) => channels(hex).map((c) => c / 255) as [number, number, number];
  const look = { a: unit(type.a), b: unit(type.b), c: unit(type.c) };
  const steps = dark.length;
  const depth = height / steps;
  // A boulder a square across spans 2 of gl-rock's units.
  const scale = 2 / PX_PER_SQUARE;
  const block = textureBlock(width, height);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += block) {
    const row = Math.min(steps - 1, Math.max(0, Math.floor((height - y - 0.5) / depth)));
    const py = y * scale;
    for (let x = 0; x < width; x += block) {
      const step = layout ? layout.stepAt(x + block / 2, y + block / 2) : row;
      if (step < 0) {
        // Off the flight: left clear.
        continue;
      }
      const keep = 1 - dark[step];
      const pz = step * 3.7;
      const qx = x * scale;
      const t = fbm3(qx * 10, py * 10, pz * 10, 5, 0.8, seed);
      const cracks =
        type.cracksStrength *
        (ridge(qx, py, pz, 4, 0.8, seed + 7) -
          ridge(qx + 4343.3, py + 4343.3, pz + 4343.3, 4, 0.8, seed + 11));
      const color = palette(t, look).map((c) =>
        Math.round(Math.min(1, Math.max(0, c * type.colorStrength + cracks)) * keep * 255),
      );
      for (let by = y; by < Math.min(height, y + block); by++) {
        for (let bx = x; bx < Math.min(width, x + block); bx++) {
          const i = (by * width + bx) * 4;
          out[i] = color[0];
          out[i + 1] = color[1];
          out[i + 2] = color[2];
          out[i + 3] = 255;
        }
      }
    }
  }
  return out;
}

/** A few thin darker lines along a wooden step, its grain. */
function woodGrain(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  across: number,
  y: number,
  depth: number,
  color: string,
): void {
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 1;
  for (let g = 0; g < 3; g++) {
    const at = y + depth * (0.2 + rand() * 0.6);
    ctx.beginPath();
    ctx.moveTo(-across / 2, at);
    ctx.lineTo(across / 2, at + (rand() - 0.5) * depth * 0.2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Small light and dark spots on a stone step, {@code across} wide from {@code left} (the middle by default). */
function speckles(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  across: number,
  y: number,
  depth: number,
  color: string,
  left = -across / 2,
): void {
  const count = Math.round((across * depth) / 900);
  for (let s = 0; s < count; s++) {
    ctx.fillStyle = shade(color, rand() < 0.5 ? -0.25 : 0.2);
    ctx.globalAlpha = 0.5;
    const size = 1 + rand() * 2;
    ctx.fillRect(left + rand() * across, y + rand() * depth, size, size);
  }
  ctx.globalAlpha = 1;
}

/** The stretch of the flight the arrow keeps to, from its tail (y = {@code from}) up to its tip ({@code to}). */
export interface ArrowRoom {
  from: number;
  to: number;
}

/**
 * The arrow up the middle of the flight, from near its bottom to near its top: its head as wide as half the flight (no
 * more than a third of its length), the shaft a third of that. Given room (a tag above or below it), it keeps to that,
 * as long as that leaves it a shaft at least as long as the shaft is wide; else it runs its usual length.
 */
export function arrowOutline(across: number, length: number, room?: ArrowRoom): Point[] {
  const head = Math.min(across * 0.5, length * 0.35);
  const headLength = head * 0.9;
  const shaft = head * 0.34;
  const usual = { from: length * 0.36, to: -length * 0.38 };
  const kept = room && {
    from: Math.min(usual.from, room.from),
    to: Math.max(usual.to, room.to),
  };
  const { from: tail, to: tip } = kept && kept.from - kept.to >= headLength + shaft ? kept : usual;
  const base = tip + headLength;
  return [
    { x: -shaft / 2, y: tail },
    { x: -shaft / 2, y: base },
    { x: -head / 2, y: base },
    { x: 0, y: tip },
    { x: head / 2, y: base },
    { x: shaft / 2, y: base },
    { x: shaft / 2, y: tail },
  ];
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  outline: Point[],
  going: Going,
  across: number,
  length: number,
): void {
  const colors = arrowColors(going);
  ctx.beginPath();
  outline.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.lineJoin = 'miter';
  ctx.lineWidth = Math.max(3, Math.min(across, length) * 0.035);
  ctx.fillStyle = colors.fill;
  ctx.fill();
  ctx.strokeStyle = colors.stroke;
  ctx.stroke();
}

/** Where the tag's label goes: a pale rounded box on the flight's middle line, at its top, middle or bottom. */
export interface TagBox {
  /** Its middle. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The letters' size, in pixels. */
  font: number;
  /** The room it leaves the arrow: below it at the top, above it at the bottom, all of it in the middle. */
  room?: ArrowRoom;
}

/**
 * The tag's box: as tall as about a fifth of a square (less on a small flight), as wide as its letters, but no wider
 * than the flight, the letters smaller to fit. At the top it sits above the arrow's head, at the bottom below its tail,
 * and in the middle halfway up the flight, on its shaft.
 */
export function tagBox(
  tag: string,
  across: number,
  length: number,
  place: TagPlace = 'top',
): TagBox {
  const { r, pad, width, font } = tagSize(tag, across, length);
  const box = { x: 0, width, height: r * 2, font };
  if (place === 'top') {
    const y = -length / 2 + pad + r;
    return { ...box, y, room: { from: Infinity, to: y + r + pad } };
  }
  if (place === 'bottom') {
    const y = length / 2 - pad - r;
    return { ...box, y, room: { from: y - r - pad, to: -Infinity } };
  }
  // Halfway up the flight, on the shaft: lower if the head reaches down that far on a short flight.
  const base = arrowOutline(across, length)[1].y;
  return { ...box, y: Math.max(0, base + r + pad) };
}

/**
 * How large the tag's box is on a flight {@code across} wide and {@code length} long (in pixels): {@code r} half its
 * height, {@code pad} the room kept round it, its width and its letters' size.
 */
export function tagSize(
  tag: string,
  across: number,
  length: number,
): { r: number; pad: number; width: number; font: number } {
  const r = Math.min(across * 0.2, length * 0.12, PX_PER_SQUARE * 0.22);
  const pad = Math.max(3, r * 0.3);
  const space = across - pad * 2;
  // A bold letter is about 0.62 of its size wide.
  const font = Math.min(r * 1.25, (space - r) / (0.62 * tag.length));
  const width = Math.min(space, Math.max(r * 2, font * 0.62 * tag.length + r));
  return { r, pad, width, font };
}

/** An arrow along part of the line walked: from {@code from} to {@code to} along it (backwards when less). */
export interface PathArrow {
  from: number;
  to: number;
  going: Going;
}

/**
 * The arrows of a flight whose line walked is {@code total} long: one from near its start to near its end, or for a
 * spiral going up and down, two from where it is entered, at both ends, an open one up from its start and a filled
 * one down from its end, each stopping short of where they meet ({@code parting} along the line).
 */
export function pathArrows(
  total: number,
  flight: number,
  way: Way,
  parting = total / 2,
): PathArrow[] {
  const start = Math.min(total * 0.1, flight * 0.3);
  const end = Math.min(total * 0.06, flight * 0.15);
  if (way !== 'upDown') {
    return [{ from: start, to: total - end, going: way }];
  }
  const gap = total * 0.03;
  return [
    { from: start, to: parting - gap, going: 'up' },
    { from: total - start, to: parting + gap, going: 'down' },
  ];
}

/**
 * The arrows kept clear of a tag {@code at} along the line walked, taking {@code room} each way: an arrow whose tail or
 * head reaches it stops short of it, as long as that leaves it room for its head and a little shaft ({@code least});
 * one the tag lies in the middle of keeps it on its shaft.
 */
export function clearOfTag(
  arrows: PathArrow[],
  at: number,
  room: number,
  least: number,
): PathArrow[] {
  return arrows.map((arrow) => {
    const reversed = arrow.from > arrow.to;
    let low = Math.min(arrow.from, arrow.to);
    let high = Math.max(arrow.from, arrow.to);
    if (at + room > low && at - room < high) {
      if (at <= low + room) {
        low = at + room;
      } else if (at >= high - room) {
        high = at - room;
      }
    }
    if (high - low < least) {
      return arrow;
    }
    return reversed ? { ...arrow, from: high, to: low } : { ...arrow, from: low, to: high };
  });
}

/**
 * An arrow's outline along a line: a shaft {@code shaft} wide following it, and a head {@code head} wide and
 * {@code headLength} long at its end, pointing the way the line runs there.
 */
export function pathArrowOutline(
  line: Point[],
  head: number,
  headLength: number,
  shaft: number,
): Point[] {
  const total = pathLength(line);
  const baseAt = Math.max(0, total - headLength);
  const body = subPath(line, 0, baseAt).filter(
    (p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) > 1e-6,
  );
  if (body.length === 1) {
    body.push(along(line, Math.min(total, baseAt + 1e-3)).at);
  }
  const normals = body.map((_, i) => {
    const a = body[Math.max(0, i - 1)];
    const b = body[Math.min(body.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
  });
  const side = (sign: number) =>
    body.map((p, i) => ({
      x: p.x + (normals[i].x * shaft * sign) / 2,
      y: p.y + (normals[i].y * shaft * sign) / 2,
    }));
  // The head points from its base to where the line ends, so on a turn it turns with it.
  const base = along(line, baseAt).at;
  const end = along(line, total).at;
  const reach = Math.hypot(end.x - base.x, end.y - base.y) || 1;
  const d = { x: (end.x - base.x) / reach, y: (end.y - base.y) / reach };
  const n = { x: -d.y, y: d.x };
  return [
    ...side(1),
    { x: base.x + (n.x * head) / 2, y: base.y + (n.y * head) / 2 },
    // The tip where the line ends: on a turn a little nearer than headLength, so it stays within the flight.
    end,
    { x: base.x - (n.x * head) / 2, y: base.y - (n.y * head) / 2 },
    ...side(-1).reverse(),
  ];
}

/**
 * A flight of any shape but the straight one, from its plan: its steps filled (or for transparent ink, only shadowed),
 * a rock's textured, the lighter edge of the higher of each two, the lines round each step, a spiral's post, the
 * arrows along the line walked and the tag.
 */
function drawPlan(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
  const plan = planOf(settings);
  const shape = shapeOf(settings);
  const way = wayOf(settings);
  const material = materialOf(settings);
  const shadow = flag(settings, 'shadow');
  const rand = random(seed);
  const flight = plan.flight * PX_PER_SQUARE;
  const line = lineWidthOf(settings, flight);
  const lines = lineColorOf(settings);
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  // Kept half a line inside the picture, so the lines round its edge are as thick as the others.
  const sx = (width - line) / plan.width;
  const sy = (height - line) / plan.height;
  const px = (p: Point): Point => ({ x: line / 2 + p.x * sx, y: line / 2 + p.y * sy });
  const treads = plan.treads.map((t) => ({
    outline: t.outline.map(px),
    front: t.front ? ([px(t.front[0]), px(t.front[1])] as [Point, Point]) : null,
  }));
  const lows = treadLows(treads.length, way);

  if (material.rock) {
    const boxes = treads.map((t) => bounds(t.outline));
    const stepAt = (x: number, y: number) =>
      treads.findIndex(
        (t, i) =>
          x >= boxes[i].left &&
          x <= boxes[i].right &&
          y >= boxes[i].top &&
          y <= boxes[i].bottom &&
          inPolygon(t.outline, { x, y }),
      );
    const image = ctx.createImageData(width, height);
    image.data.set(
      rockStepPixels(
        material.rock,
        width,
        height,
        lows.map((low) => (shadow ? low * 0.45 : 0)),
        seed,
        { key: JSON.stringify([shape, handOf(settings), plan.width, plan.height, line]), stepAt },
      ),
    );
    ctx.putImageData(image, 0, 0);
  } else {
    treads.forEach((tread, i) => {
      const low = lows[i];
      if (material.color === null) {
        if (shadow && low > 0) {
          tracePolygon(ctx, tread.outline);
          ctx.fillStyle = `rgba(0, 0, 0, ${(low * 0.35).toFixed(3)})`;
          ctx.fill();
        }
        return;
      }
      const tint = (rand() - 0.5) * (material.edges ? 0.08 : 0);
      const dark = shadow ? low * (material.edges ? 0.45 : 0.25) : 0;
      tracePolygon(ctx, tread.outline);
      ctx.fillStyle = shade(material.color, tint - dark);
      ctx.fill();
      if (material === STAIR_MATERIALS['wood'] || material === STAIR_MATERIALS['stone']) {
        ctx.save();
        tracePolygon(ctx, tread.outline);
        ctx.clip();
        const box = bounds(tread.outline);
        if (material === STAIR_MATERIALS['wood']) {
          // The grain along the step, as the edge it shares with the one before (or the next one's) runs.
          const edge = tread.front ?? treads[i + 1]?.front ?? [tread.outline[0], tread.outline[1]];
          grainAlong(ctx, rand, box, edge, material.line);
        } else {
          speckles(
            ctx,
            rand,
            box.right - box.left,
            box.top,
            box.bottom - box.top,
            material.color,
            box.left,
          );
        }
        ctx.restore();
      }
    });
  }

  // The edge of the higher of each two steps catches the light.
  if (material.edges && material.color !== null) {
    ctx.fillStyle = shade(material.color, 0.3);
    treads.forEach((tread, i) => {
      if (!tread.front || lows[i] === lows[i - 1]) {
        return;
      }
      const higher = lows[i] < lows[i - 1] ? tread : treads[i - 1];
      const [a, b] = tread.front;
      const middle = centroid(higher.outline);
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      let n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
      if ((middle.x - a.x) * n.x + (middle.y - a.y) * n.y < 0) {
        n = { x: -n.x, y: -n.y };
      }
      // Within the higher step and the picture: where the edge meets the flight's side, it would stick out.
      const within = (p: Point): Point => ({
        x: Math.max(0, Math.min(width, p.x)),
        y: Math.max(0, Math.min(height, p.y)),
      });
      ctx.save();
      tracePolygon(ctx, higher.outline);
      ctx.clip();
      tracePolygon(ctx, [
        a,
        b,
        within({ x: b.x + n.x * line, y: b.y + n.y * line }),
        within({ x: a.x + n.x * line, y: a.y + n.y * line }),
      ]);
      ctx.fill();
      ctx.restore();
    });
  }

  // The lines round every step, as thick at the edge of the flight as between its steps.
  ctx.strokeStyle = lines;
  ctx.lineWidth = line;
  ctx.lineJoin = 'round';
  for (const tread of treads) {
    tracePolygon(ctx, tread.outline);
    ctx.stroke();
  }
  if (plan.post) {
    const middle = px(plan.post);
    ctx.beginPath();
    ctx.arc(middle.x, middle.y, plan.post.r * sx, 0, Math.PI * 2);
    if (material.color !== null) {
      ctx.fillStyle = shade(material.color, -0.2);
      ctx.fill();
    }
    ctx.stroke();
  }

  // The arrows along the line walked, clear of the tag.
  const walked = plan.path.map(px);
  const total = pathLength(walked);
  // Smaller than a straight flight's, so that the arrow follows a turn rather than its head taking all of it.
  const head = Math.min(flight * 0.42, total * 0.25);
  const headLength = head * 0.9;
  const shaft = head * 0.34;
  // Going up and down, where the way up meets the way down along the line walked.
  const parting = (total * upDownSplit(plan.treads.length)) / plan.treads.length;
  let arrows = pathArrows(total, flight, way, parting);
  const labels: { tag: string; box: TagBox }[] = [];
  // Each tag along its own arrow, from where its way is entered to where it ends.
  const tags =
    way === 'upDown'
      ? [
          { key: 'upTag', place: tagPlaceOf(settings, 'upTagAt'), from: 0, to: parting },
          {
            key: 'downTag',
            place: tagPlaceOf(settings, 'downTagAt'),
            from: total,
            to: parting,
          },
        ]
      : [{ key: 'tag', place: tagPlaceOf(settings), from: 0, to: total }];
  for (const { key, place, from, to } of tags) {
    const tag = tagOf(settings, key);
    if (!tag) {
      continue;
    }
    const { r, pad, width: boxWidth, font } = tagSize(tag, flight, Math.abs(to - from));
    const toward = Math.sign(to - from);
    const at =
      place === 'middle'
        ? (from + to) / 2
        : place === 'top'
          ? to - toward * (r + pad)
          : from + toward * (r + pad);
    const middle = along(walked, at).at;
    labels.push({ tag, box: { x: middle.x, y: middle.y, width: boxWidth, height: r * 2, font } });
    if (place !== 'middle') {
      arrows = clearOfTag(arrows, at, Math.max(boxWidth, r * 2) / 2 + pad, headLength + shaft);
    }
  }
  for (const arrow of arrows) {
    drawArrow(
      ctx,
      pathArrowOutline(subPath(walked, arrow.from, arrow.to), head, headLength, shaft),
      arrow.going,
      flight,
      total,
    );
  }
  for (const { tag, box } of labels) {
    drawTag(ctx, tag, box);
  }
}

/** The box round the points. */
function bounds(points: Point[]): { left: number; top: number; right: number; bottom: number } {
  return {
    left: Math.min(...points.map((p) => p.x)),
    top: Math.min(...points.map((p) => p.y)),
    right: Math.max(...points.map((p) => p.x)),
    bottom: Math.max(...points.map((p) => p.y)),
  };
}

/** The middle of the points. */
function centroid(points: Point[]): Point {
  return {
    x: points.reduce((s, p) => s + p.x, 0) / points.length,
    y: points.reduce((s, p) => s + p.y, 0) / points.length,
  };
}

/** A few thin darker lines across the box, along the edge given: a wooden step's grain. */
function grainAlong(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  box: { left: number; top: number; right: number; bottom: number },
  edge: [Point, Point],
  color: string,
): void {
  const [a, b] = edge;
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  const reach = Math.hypot(box.right - box.left, box.bottom - box.top);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 1;
  for (let g = 0; g < 3; g++) {
    const at = {
      x: box.left + rand() * (box.right - box.left),
      y: box.top + rand() * (box.bottom - box.top),
    };
    ctx.beginPath();
    ctx.moveTo(at.x - u.x * reach, at.y - u.y * reach);
    ctx.lineTo(at.x + u.x * reach, at.y + u.y * reach);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawTag(ctx: CanvasRenderingContext2D, tag: string, box: TagBox): void {
  const r = box.height / 2;
  ctx.beginPath();
  ctx.roundRect(box.x - box.width / 2, box.y - r, box.width, box.height, r);
  ctx.fillStyle = '#f4f1ea';
  ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.12);
  ctx.strokeStyle = '#121212';
  ctx.stroke();
  ctx.fillStyle = '#121212';
  ctx.font = `bold ${Math.round(box.font)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, box.x, box.y + r * 0.06);
}
