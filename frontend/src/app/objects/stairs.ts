import { random } from './noise';
import {
  baseSpec,
  flag,
  numberSetting,
  ObjectGenerator,
  ObjectSpec,
  PX_PER_SQUARE,
  Settings,
  shade,
  text,
} from './object-generator';

/**
 * A flight of stairs seen from above, marked the way SPI's DragonQuest marked them: an arrow along the flight, filled
 * for a flight going down (into the dark) and open for one going up (towards the light), so its way reads at a glance
 * without a word on the map. The flight runs from the bottom of the picture to its top (the object is turned on the
 * map to run another way); the steps are drawn across it, darker towards its low end, and a tag may name it, to match
 * it with its other end on another map.
 */

/** Which way the flight goes from where the arrow starts: up or down. */
export type Going = 'up' | 'down';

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
}

/** The ink's usual color, nearly black. */
export const INK = '#161616';

export const STAIR_MATERIALS: Record<string, Material> = {
  stone: { label: 'Stone', color: '#9a958c', line: '#3b3833', edges: true, ink: false },
  wood: { label: 'Wood', color: '#8a5a32', line: '#3a2412', edges: true, ink: false },
  ink: { label: 'Ink (map symbol)', color: '#f1ead8', line: INK, edges: false, ink: true },
  inkClear: { label: 'Ink, transparent', color: null, line: INK, edges: false, ink: true },
};

/**
 * The color of the lines between the steps and round the flight: the material's, or for ink the Line color setting
 * (black unless chosen, as on a light floor; white or grey shows on a dark one).
 */
export function lineColorOf(settings: Settings): string {
  const material = materialOf(settings);
  const chosen = text(settings, 'inkColor');
  return material.ink && /^#[0-9a-f]{6}$/i.test(chosen) ? chosen : material.line;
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

/** The tag the flight is marked with, without spaces round it; empty for none. */
export function tagOf(settings: Settings): string {
  return text(settings, 'tag').trim().slice(0, TAG_LENGTH);
}

/** Where on the flight its tag is written. */
export type TagPlace = 'top' | 'middle' | 'bottom';

const tagPlaceOf = (settings: Settings): TagPlace => {
  const value = text(settings, 'tagAt');
  return value === 'middle' || value === 'bottom' ? value : 'top';
};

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
      ],
    },
    {
      key: 'length',
      label: 'Length (squares)',
      title: 'Along the flight, the way the arrow points',
      type: 'number',
      min: 0.5,
      max: 20,
      step: 0.5,
      fixed: true,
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
        'The color of the ink lines between the steps and round the flight: black for a light floor, white or grey for a dark one',
      type: 'color',
      showIf: (settings) => materialOf(settings).ink,
    },
    {
      key: 'shadow',
      label: 'Shadow at the low end',
      title: 'The steps darken towards the bottom of the flight',
      type: 'checkbox',
    },
    {
      key: 'tag',
      label: 'Tag',
      title: `A short name written on the flight (up to ${TAG_LENGTH} characters), to match it with its other end on another map; empty for none`,
      type: 'text',
      maxLength: TAG_LENGTH,
    },
    {
      key: 'tagAt',
      label: 'Tag position',
      title: 'Where on the flight the tag is written; the arrow makes room for it',
      type: 'select',
      showIf: (settings) => tagOf(settings) !== '',
      options: [
        { value: 'top', label: 'Top', about: 'Above the arrow’s head.' },
        { value: 'middle', label: 'Middle', about: 'On the arrow’s shaft.' },
        { value: 'bottom', label: 'Bottom', about: 'Below the arrow’s tail.' },
      ],
    },
  ],
  defaults: {
    going: 'down',
    length: 3,
    width: 1,
    material: 'stone',
    inkLine: 1,
    inkColor: INK,
    shadow: true,
    tag: '',
    tagAt: 'top',
  },
  previewSquares: 5,

  spec(settings: Settings): ObjectSpec {
    const tag = tagOf(settings);
    return baseSpec({
      name: `stairs ${goingOf(settings)}${tag ? ` ${tag}` : ''}`,
      width: numberSetting(STAIRS, 'width', settings),
      height: numberSetting(STAIRS, 'length', settings),
      color: objectColor(settings),
    });
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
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

    // The steps, from the bottom (i = 0) to the top, each a little different, darker the lower it stands.
    for (let i = 0; i < steps; i++) {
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
};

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

/** Small light and dark spots on a stone step. */
function speckles(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  across: number,
  y: number,
  depth: number,
  color: string,
): void {
  const count = Math.round((across * depth) / 900);
  for (let s = 0; s < count; s++) {
    ctx.fillStyle = shade(color, rand() < 0.5 ? -0.25 : 0.2);
    ctx.globalAlpha = 0.5;
    const size = 1 + rand() * 2;
    ctx.fillRect(-across / 2 + rand() * across, y + rand() * depth, size, size);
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
export function arrowOutline(
  across: number,
  length: number,
  room?: ArrowRoom,
): { x: number; y: number }[] {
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
  outline: { x: number; y: number }[],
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
  const r = Math.min(across * 0.2, length * 0.12, PX_PER_SQUARE * 0.22);
  const pad = Math.max(3, r * 0.3);
  const space = across - pad * 2;
  // A bold letter is about 0.62 of its size wide.
  const font = Math.min(r * 1.25, (space - r) / (0.62 * tag.length));
  const width = Math.min(space, Math.max(r * 2, font * 0.62 * tag.length + r));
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
