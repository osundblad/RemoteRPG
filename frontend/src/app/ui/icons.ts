import type { WeaponType } from '../core/models';

/**
 * Shared, inline SVG icon set. Icons are defined as plain data (path/circle/line primitives) and rendered by the
 * {@link Icon} component, so the same drawing can be reused across components without copying markup. All icons use
 * the Lucide/Feather convention the app already follows: a 24x24 viewBox, {@code fill="none"}, round caps/joins and a
 * stroke of {@code currentColor} (so they take the color of the surrounding text). Individual shapes may override the
 * stroke or fill when an icon is intentionally multi-color (see {@code update-fog}) or solid (see {@code admin}).
 */

/** A single {@code <path>}; {@code stroke}/{@code fill} override the inherited {@code currentColor}/{@code none}. */
export interface IconPath {
  d: string;
  stroke?: string;
  fill?: string;
  /** A {@code stroke-dasharray}, for dashed outlines. */
  dash?: string;
  /** Overrides the icon's stroke width, e.g. for faint background detail. */
  width?: number;
  opacity?: number;
  /** An SVG {@code transform}, e.g. to reuse another icon's shape at a smaller size. */
  transform?: string;
}

/** A single {@code <circle>}; {@code fill} override turns the outline into a solid dot. */
export interface IconCircle {
  cx: number;
  cy: number;
  r: number;
  fill?: string;
}

/** A single straight {@code <line>}. */
export interface IconLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** One icon: its primitives, drawn paths-then-circles-then-lines. A bare string is shorthand for a path's {@code d}. */
export interface IconDef {
  viewBox?: string;
  paths?: readonly (string | IconPath)[];
  circles?: readonly IconCircle[];
  lines?: readonly IconLine[];
}

/** The accent blue used for the "active signal" waves of the fog-recalculate icon; themeable via {@code --accent}. */
const ACCENT = 'var(--accent, #4a90d9)';

/** The size of the main shape of a "clear" icon, leaving the bottom right corner for who is cleared. */
const CLEAR_SCALE = 0.65;

/** The trash can, shrunk into the top left corner with the stroke kept as wide as the other icons'. */
const SMALL_TRASH: readonly IconPath[] = [
  'M3 6h18',
  'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6',
  'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2',
].map((d) => ({ d, transform: `scale(${CLEAR_SCALE})`, width: 2 / CLEAR_SCALE }));

/** A brick wall in a frame, from edge to edge (3 to 21): the section of wall tools. */
const BRICK_WALL: readonly string[] = [
  'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
  'M3 9h18',
  'M3 15h18',
  'M12 9v6',
  'M8 3v6',
  'M16 3v6',
  'M8 15v6',
  'M16 15v6',
];

/**
 * The brick wall shrunk about the middle to 4.5 to 19.5, as large as the other wall tools' shapes; moved by
 * 12 * (1 - 15/18) = 2 to keep its middle.
 */
const WALL_TOOL_SCALE = 15 / 18;

/** A grid of thin lines over the whole icon: the board's squares. */
const GRID_LINES = 'M1 6h22M1 12h22M1 18h22M6 1v22M12 1v22M18 1v22';

/** A crown: the game master. */
const CROWN: readonly string[] = ['M2 5l5.5 5.5L12 3l4.5 7.5L22 5l-1.5 12h-17Z', 'M4 21h16'];

/** The crown, shrunk into the bottom right corner of a "clear" icon; a thinner stroke keeps its points apart. */
const CROWN_BADGE_SCALE = 0.45;
const CROWN_BADGE: readonly IconPath[] = CROWN.map((d) => ({
  d,
  transform: `translate(13 12.5) scale(${CROWN_BADGE_SCALE})`,
  width: 1.6 / CROWN_BADGE_SCALE,
}));

/** The thinner stroke of the stair shapes' icons, whose steps lie close together. */
const STEP_LINE = 1.5;
const steps = (paths: readonly string[]): IconPath[] => paths.map((d) => ({ d, width: STEP_LINE }));

/** The person of {@code pc}, smaller, for the player rules' icons: where it stands and how big, as an SVG transform. */
const PERSON = ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', 'M16 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0'];
const PERSON_SCALE = 0.7;
function person(x: number, y: number): IconPath[] {
  return PERSON.map((d) => ({
    d,
    transform: `translate(${x} ${y}) scale(${PERSON_SCALE})`,
    width: 2 / PERSON_SCALE,
  }));
}

export const ICONS = {
  /** A straight flight of stairs from above: its steps across it. */
  'stairs-straight': {
    paths: steps(['M7 2h10v20H7Z', 'M7 7h10', 'M7 12h10', 'M7 17h10']),
  },
  /** Stairs turning right at the top, the steps fanning round the inner corner. */
  'stairs-quarter': {
    paths: steps([
      'M7 2h10v20H7Z',
      'M7 17h10',
      'M7 12h10',
      'M17 12L7 7.86',
      'M17 12L7 2',
      'M17 12L12.86 2',
    ]),
  },
  /** Stairs turning right round a cut corner into a second flight. */
  'stairs-l-turn': {
    paths: steps([
      'M2 22V12L6 8H22v8H10v6Z',
      'M2 19h8',
      'M2 16h8',
      'M10 16L2 12.69',
      'M10 16L4 10',
      'M10 16L6.69 8',
      'M10 8v8',
      'M14 8v8',
      'M18 8v8',
    ]),
  },
  /** A spiral staircase from above, a whole turn round its post, a step left out at the bottom. */
  'stairs-spiral': {
    paths: steps([
      'M8.17 21.24A10 10 0 1 1 15.83 21.24',
      'M11.39 13.48L8.17 21.24',
      'M10.52 12.61L2.76 15.83',
      'M10.52 11.39L2.76 8.17',
      'M11.39 10.52L8.17 2.76',
      'M12.61 10.52L15.83 2.76',
      'M13.48 11.39L21.24 8.17',
      'M13.48 12.61L21.24 15.83',
      'M12.61 13.48L15.83 21.24',
    ]),
    circles: [{ cx: 12, cy: 12, r: 1.6 }],
  },
  'fit-view': {
    paths: [
      'M8 3H5a2 2 0 0 0-2 2v3',
      'M16 3h3a2 2 0 0 1 2 2v3',
      'M8 21H5a2 2 0 0 1-2-2v-3',
      'M16 21h3a2 2 0 0 0 2-2v-3',
    ],
  },
  /** A ruler lying across, with its marks: measuring distances on the board. */
  ruler: {
    paths: ['M3 17 17 3l4 4L7 21Z', 'M6.5 13.5 8 15', 'M10 10l2.5 2.5', 'M13.5 6.5 15 8'],
  },
  /** A hairline from a dot to a reticle: a line of fire, from the shooter to the target. */
  'line-of-fire': {
    paths: ['M5.2 18.8 11.8 12.2', 'M15 2v2.5', 'M15 13.5V16', 'M8 9h2.5', 'M19.5 9H22'],
    circles: [
      { cx: 15, cy: 9, r: 4.5 },
      { cx: 4, cy: 20, r: 1.6, fill: 'currentColor' },
    ],
  },
  /** A circle round the dot it grows from: a circle area template. */
  'area-circle': {
    circles: [
      { cx: 12, cy: 12, r: 8.5 },
      { cx: 12, cy: 12, r: 1.6, fill: 'currentColor' },
    ],
  },
  /** A cone widening from the dot at its point: a cone area template. */
  'area-cone': {
    paths: ['M4 12 19 4.5a17 17 0 0 1 0 15Z'],
    circles: [{ cx: 4, cy: 12, r: 1.6, fill: 'currentColor' }],
  },
  /** A square from the dot at its corner: a square area template. */
  'area-square': {
    paths: ['M5 5h14v14H5Z'],
    circles: [{ cx: 5, cy: 5, r: 1.6, fill: 'currentColor' }],
  },
  /** A long narrow band from the dot at its end: a line area template (a lightning bolt). */
  'area-line': {
    paths: ['M4 9h16v6H4Z'],
    circles: [{ cx: 4, cy: 12, r: 1.6, fill: 'currentColor' }],
  },
  /** A pen over a wavy line: freehand drawing. */
  draw: {
    paths: [
      'M12 20c1.5-1.6 3-1.6 4.5 0s3 1.6 4.5 0',
      'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z',
    ],
  },
  /** A pen over a straight line: straight lines placed freely. */
  line: {
    paths: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'],
  },
  /** The board's grid, as behind the Grid line pen: tokens snap to the grid. */
  grid: {
    paths: [{ d: GRID_LINES, width: 1 }],
  },
  /** Three hexes side by side: a hex grid, as {@code grid} is a square one. */
  'hex-grid': {
    paths: [
      { d: 'M12.5 7.67L10 12H5L2.5 7.67L5 3.34h5Z', width: 1 },
      { d: 'M20 12l-2.5 4.33h-5L10 12l2.5-4.33h5Z', width: 1 },
      { d: 'M12.5 16.33L10 20.66H5l-2.5-4.33L5 12h5Z', width: 1 },
    ],
  },
  /** The straight-line pen over a faint grid: straight lines that snap to the grid. */
  'grid-line': {
    paths: [
      { d: GRID_LINES, width: 1, opacity: 0.4 },
      'M12 20h9',
      'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z',
    ],
  },
  eyedropper: {
    paths: [
      'm2 22 1-1h3l9-9',
      'M3 21v-3l9-9',
      'm15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z',
    ],
  },
  eraser: {
    paths: [
      'm7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21',
      'M22 21H7',
      'm5 11 9 9',
    ],
  },
  /** The eraser in a gap of a line: erases parts of drawings. */
  'part-eraser': {
    paths: [
      'm9.5 16-3-3c-.8-.8-.8-1.9 0-2.6l6.9-6.9c.8-.8 1.9-.8 2.6 0l3.5 3.5c.8.8.8 1.9 0 2.6L13 16H9.5Z',
      'm8.7 8.2 6.4 6.4',
      'M2 21h5M17 21h5',
    ],
  },
  /** Move's pointer before a wall: the GM's Move whose drags walls stop. */
  'pointer-wall': {
    paths: [
      'M1.83 6.52a0.38 0.38 0 0 1 0.49-0.49l12 4.88a0.38 0.38 0 0 1-0.04 0.71l-4.6 1.19a1.5 1.5 0 0 0-1.07 1.07l-1.19 4.6a0.38 0.38 0 0 1-0.71 0.04z',
      { d: 'M20.5 3v18', width: 3.5 },
    ],
  },
  /** Eye with radar waves: recalculate fog of war ("Update FoW"). The waves are in the accent blue. */
  'update-fog': {
    paths: [
      'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z',
      { d: 'M16.36 8.96A4 4 0 0 0 13.54 6.14', stroke: ACCENT },
      { d: 'M18.78 8.32A6.5 6.5 0 0 0 14.18 3.72', stroke: ACCENT },
      { d: 'M21.19 7.67A9 9 0 0 0 14.83 1.31', stroke: ACCENT },
    ],
    circles: [{ cx: 12, cy: 12, r: 3 }],
  },
  /** An open eye with a cross for a pupil: a PC whose vision is off (it sees nothing), unlike a hidden or blind one. */
  'vision-off': {
    paths: ['M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z'],
    lines: [
      { x1: 10, y1: 10, x2: 14, y2: 14 },
      { x1: 14, y1: 10, x2: 10, y2: 14 },
    ],
  },
  admin: {
    paths: ['M4 5h16M4 12h16M4 19h16'],
    circles: [
      { cx: 7, cy: 5, r: 1.5, fill: 'currentColor' },
      { cx: 16, cy: 12, r: 1.5, fill: 'currentColor' },
      { cx: 10, cy: 19, r: 1.5, fill: 'currentColor' },
    ],
  },
  /** A die showing five: the random table generator. */
  dice: {
    paths: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z'],
    circles: [
      { cx: 8, cy: 8, r: 1.3, fill: 'currentColor' },
      { cx: 16, cy: 8, r: 1.3, fill: 'currentColor' },
      { cx: 12, cy: 12, r: 1.3, fill: 'currentColor' },
      { cx: 8, cy: 16, r: 1.3, fill: 'currentColor' },
      { cx: 16, cy: 16, r: 1.3, fill: 'currentColor' },
    ],
  },
  /** The lines of a table beside a d20: the random tables, rolled on (unlike {@code dice}, the dice themselves). */
  'random-tables': {
    paths: [
      'M3 5h9',
      'M3 10h7',
      'M3 15h5',
      'M3 20h5',
      'M16.5 9l5 2.9v5.8l-5 2.9-5-2.9v-5.8z',
      'M16.5 12l2.6 4.4h-5.2z',
    ],
  },
  settings: {
    paths: [
      'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z',
    ],
    circles: [{ cx: 12, cy: 12, r: 3 }],
  },
  /**
   * A cogwheel round a shield with a padlock, solid: the limits of the server. One path, whose holes (the wheel's, and
   * the padlock in the shield) run the other way round.
   */
  limits: {
    paths: [
      {
        d:
          'M20.58 9.63L22.44 9.92Q23.33 10.05 23.33 10.95L23.33 13.05Q23.33 13.95 22.44 14.08L20.58 14.37A8.9 8.9 0 0 1 19.74 16.39L20.86 17.91Q21.39 18.64 20.75 19.28L19.28 20.75Q18.64 21.39 17.91 20.86L16.39 19.74A8.9 8.9 0 0 1 14.37 20.58L14.08 22.44Q13.95 23.33 13.05 23.33L10.95 23.33Q10.05 23.33 9.92 22.44L9.63 20.58A8.9 8.9 0 0 1 7.61 19.74L6.09 20.86Q5.36 21.39 4.72 20.75L3.25 19.28Q2.61 18.64 3.14 17.91L4.26 16.39A8.9 8.9 0 0 1 3.42 14.37L1.56 14.08Q0.67 13.95 0.67 13.05L0.67 10.95Q0.67 10.05 1.56 9.92L3.42 9.63A8.9 8.9 0 0 1 4.26 7.61L3.14 6.09Q2.61 5.36 3.25 4.72L4.72 3.25Q5.36 2.61 6.09 3.14L7.61 4.26A8.9 8.9 0 0 1 9.63 3.42L9.92 1.56Q10.05 0.67 10.95 0.67L13.05 0.67Q13.95 0.67 14.08 1.56L14.37 3.42A8.9 8.9 0 0 1 16.39 4.26L17.91 3.14Q18.64 2.61 19.28 3.25L20.75 4.72Q21.39 5.36 20.86 6.09L19.74 7.61A8.9 8.9 0 0 1 20.58 9.63Z' +
          'M12 4.9a7.1 7.1 0 0 0 0 14.2 7.1 7.1 0 0 0 0-14.2Z' +
          'M12 6.3 16.6 7.9V11.8C16.6 14.8 14.3 16.8 12 17.8 9.7 16.8 7.4 14.8 7.4 11.8V7.9Z' +
          'M9.7 11.4V14.7H14.3V11.4H13.8V10.6A1.8 1.8 0 0 0 10.2 10.6V11.4Z' +
          'M11.2 11.4V10.6A.8.8 0 0 1 12.8 10.6V11.4Z',
        fill: 'currentColor',
        stroke: 'none',
      },
    ],
  },
  /** An arrow out through an open door frame: leave the game. */
  leave: {
    paths: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'm16 17 5-5-5-5', 'M21 12H9'],
  },
  /** An arrow that runs right, turns around and points left: go back. */
  back: {
    paths: ['M12 4h4a5 5 0 0 1 0 10H3', 'm8 9-5 5 5 5'],
  },
  /** A triangle pointing right, filled: start, go in. */
  play: {
    paths: [
      {
        d: 'M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z',
        fill: 'currentColor',
      },
    ],
  },
  'chevron-right': {
    paths: ['M9 18l6-6-6-6'],
  },
  'chevron-up': {
    paths: ['M6 15l6-6 6 6'],
  },
  'chevron-down': {
    paths: ['M6 9l6 6 6-6'],
  },
  /** Go up, and Go down: an arrow the way stairs lead. */
  'arrow-up': {
    paths: ['M12 20V5', 'M6 11l6-6 6 6'],
  },
  'arrow-down': {
    paths: ['M12 4v15', 'M6 13l6 6 6-6'],
  },
  /** An arrow down onto the ground: back on the ground, for a PC or NPC above or below it. */
  land: {
    paths: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 20h16'],
  },
  /** A dash: left out on purpose, e.g. a Getting started step skipped as not needed in this game. */
  minus: {
    paths: ['M6 12h12'],
  },
  /** A tick: done, e.g. a PC or NPC that has acted this turn. */
  check: {
    paths: ['M20 6 9 17l-5-5'],
  },
  /** A triangle with an exclamation mark: a warning (a notice that something went only partly as asked). */
  warning: {
    paths: [
      'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3',
      'M12 9v4',
      'M12 17h.01',
    ],
  },
  /** A cross in a circle: something failed (an error notice); drawn apart from the plain close X. */
  failed: {
    paths: ['m15 9-6 6', 'm9 9 6 6'],
    circles: [{ cx: 12, cy: 12, r: 10 }],
  },
  /** An octagon with an exclamation mark, as a stop sign: a critical notice of the admins. */
  critical: {
    paths: [
      'M12 16h.01',
      'M12 8v4',
      'M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z',
    ],
  },
  /** An "i" in a circle: more about a setting. */
  info: {
    paths: ['M12 16v-4', 'M12 8h.01'],
    circles: [{ cx: 12, cy: 12, r: 10 }],
  },
  /** A counter-clockwise arrow: back to the defaults. */
  reset: {
    paths: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
  },
  /** A clockwise arrow round: loading the page again, for a new version of the app. */
  reload: {
    paths: ['M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8', 'M21 3v5h-5'],
  },
  /**
   * The Walls section's brick wall, smaller (as large as the room and circle tools' shapes) with its strokes kept as
   * wide: the wall tool, and the building designer's inner wall.
   */
  wall: {
    paths: BRICK_WALL.map((d) => ({
      d,
      transform: `translate(2 2) scale(${WALL_TOOL_SCALE})`,
      width: 2 / WALL_TOOL_SCALE,
    })),
  },
  /** A brick wall in a frame: the section of wall tools. */
  walls: {
    paths: [...BRICK_WALL],
  },
  /** A clipboard with lines of text: a character sheet. */
  sheet: {
    paths: [
      'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2',
      'M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z',
      'M12 11h4',
      'M12 16h4',
      'M8 11h.01',
      'M8 16h.01',
    ],
  },
  /** A closed padlock: an object locked in place, which nobody moves on the map. */
  lock: {
    paths: [
      'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
      'M7 11V7a5 5 0 0 1 10 0v4',
    ],
  },
  /** A shining light bulb: a light that is lit. */
  'light-on': {
    paths: [
      'M9 18h6',
      'M10 21h4',
      'M9 15.5a5.5 5.5 0 1 1 6 0V18H9Z',
      'M12 2V1',
      'M4.5 5 4 4.5',
      'M19.5 5l.5-.5',
      'M3 11H2',
      'M22 11h-1',
    ],
  },
  /** A light bulb: a light that is out. */
  'light-off': {
    paths: ['M9 18h6', 'M10 21h4', 'M9 15.5a5.5 5.5 0 1 1 6 0V18H9Z'],
  },
  /**
   * An open padlock: an object that can be moved, to lock in place. Its shackle is swung out beside the body, so that
   * its outline differs from the closed one's at the small size of a list's buttons too.
   */
  'lock-open': {
    paths: [
      'M3 11h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
      'M12 11V7a5 5 0 0 1 10 0v3',
    ],
  },
  /** A drawing pin: keeps a section in view. */
  pin: {
    paths: [
      'M12 17v5',
      'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
    ],
  },
  /** A question mark in a circle: help. */
  help: {
    paths: ['M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3', 'M12 17h.01'],
    circles: [{ cx: 12, cy: 12, r: 10 }],
  },
  /** A speech bubble with lines of text: telling the maker of RemoteRPG what one thinks. */
  feedback: {
    paths: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z', 'M8 8h8', 'M8 12h5'],
  },
  /** A steaming cup: the link for buying the developer a tea. */
  cup: {
    paths: [
      'M6 2v2',
      'M10 2v2',
      'M14 2v2',
      'M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1',
    ],
  },
  /** A thick wavy line: a wall drawn by hand. */
  'freehand-wall': {
    paths: [{ d: 'M3 16c2.5-7 5-8.5 7-5.5s2 7.5 5 6S18 8 21 7', width: 2.75 }],
  },
  /** A thick square: the four walls of a room. */
  'room-wall': {
    paths: [{ d: 'M4.5 4.5h15v15h-15z', width: 2.75 }],
  },
  /** A thick ring around its center point: a round wall. */
  'circle-wall': {
    paths: [{ d: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0', width: 2.75 }],
    circles: [{ cx: 12, cy: 12, r: 1, fill: 'currentColor' }],
  },
  /** A closed door in its frame, with a knob. */
  door: {
    paths: ['M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16', 'M3 21h18'],
    circles: [{ cx: 15, cy: 12.5, r: 1, fill: 'currentColor' }],
  },
  /** The door with a dashed frame and an S, as secret doors are marked on dungeon maps. */
  'secret-door': {
    paths: [
      { d: 'M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16', dash: '2 2.5' },
      'M3 21h18',
      'M14.5 10a2.5 2 0 0 0-5 0c0 2 5 2 5 4a2.5 2 0 0 1-5 0',
    ],
  },
  /** A four-paned window. */
  window: {
    paths: ['M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z'],
    lines: [
      { x1: 12, y1: 3, x2: 12, y2: 21 },
      { x1: 3, y1: 12, x2: 21, y2: 12 },
    ],
  },
  /** A page with a folded corner and lines of text, with the drawing pen writing on it: a GM note. */
  note: {
    paths: [
      'M18 9.5V7l-5-5H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h3.5',
      'M13 2v5h5',
      'M8 8h2',
      'M8 12h6',
      'M8 16h3',
      'M19.6 12.1a1.27 1.27 0 0 1 1.8 1.8l-7.5 7.5-2.4.6.6-2.4Z',
    ],
  },
  /** A scroll: a handout, a picture or text the GM gives the players. */
  handout: {
    paths: [
      'M19 17V5a2 2 0 0 0-2-2H4',
      'M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3',
      'M10 8h5',
      'M10 12h5',
    ],
  },
  /** A circle cut in four, two quarters filled: the campaign's clocks. */
  clocks: {
    paths: [
      'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z',
      'M12 3v18',
      'M3 12h18',
      'M12 3a9 9 0 0 1 9 9h-9Z',
    ],
  },
  /** A megaphone: opens a handout on the players' screens now. */
  'open-for-players': {
    paths: ['m3 11 18-5v12L3 14v-3z', 'M11.6 16.8a3 3 0 1 1-5.8-1.6'],
  },
  /** An X: closes a window or a popup (never deletes: that is the trash can). */
  // Wall thickness: a line as thick as the walls it draws, thin, medium or thick.
  'wall-thin': {
    paths: [{ d: 'M4 12h16', width: 2 }],
  },
  'wall-medium': {
    paths: [{ d: 'M4 12h16', width: 5 }],
  },
  'wall-thick': {
    paths: [{ d: 'M4 12h16', width: 9 }],
  },
  // The pointer on a drawn line: selecting drawings.
  'line-select': {
    paths: [
      'M4 3l5 12 1.8-5.2L16 8z',
      { d: 'M10 20c2.5-3 4.5 1 7-1.5 1.5-1.5 2.5-0.5 4-1.5', width: 2 },
    ],
  },
  // The pointer on a wall: selecting walls drawn.
  'wall-select': {
    paths: ['M4 3l5 12 1.8-5.2L16 8z', { d: 'M11 20h10', width: 4 }],
  },
  // A wall's end, outlined, against a dashed mark where its line ends: flat there, round past it, or square past it.
  'wall-cap-butt': {
    paths: ['M3 8h11v8H3', { d: 'M14 3v18', dash: '2 2', width: 1.25 }],
  },
  'wall-cap-round': {
    paths: ['M3 8h11a4 4 0 0 1 0 8H3', { d: 'M14 3v18', dash: '2 2', width: 1.25 }],
  },
  'wall-cap-square': {
    paths: ['M3 8h15v8H3', { d: 'M14 3v18', dash: '2 2', width: 1.25 }],
  },
  close: {
    lines: [
      { x1: 18, y1: 6, x2: 6, y2: 18 },
      { x1: 6, y1: 6, x2: 18, y2: 18 },
    ],
  },
  trash: {
    paths: [
      'M3 6h18',
      'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
      'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
      'M10 11v6',
      'M14 11v6',
    ],
  },
  /** A box with a lid: what is put away, out of the way but kept. */
  archive: {
    paths: ['M3 4h18v5H3Z', 'M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9', 'M10 13h4'],
  },
  /** A small trash can and a person: clear my drawings. */
  'clear-mine': {
    paths: [...SMALL_TRASH, 'M14.5 23a4.5 4.5 0 0 1 9 0'],
    circles: [{ cx: 19, cy: 15.5, r: 2.5 }],
  },
  /** A small trash can and two people: clear the players' drawings. */
  'clear-players': {
    paths: [
      ...SMALL_TRASH,
      'M12.5 23a4 4 0 0 1 8 0',
      'M20 13.8a2.3 2.3 0 0 1 0 4.4',
      'M21.4 19.6a4 4 0 0 1 1.6 3.4',
    ],
    circles: [{ cx: 16.5, cy: 16, r: 2.3 }],
  },
  /** A small trash can and the GM crown: clear all drawings, which only the GM can do. */
  'clear-all': {
    paths: [...SMALL_TRASH, ...CROWN_BADGE],
  },
  'game-master': {
    paths: CROWN,
  },
  /** Two people: everybody in the game. */
  people: {
    paths: [
      'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
      'M16 3.13a4 4 0 0 1 0 7.75',
      'M22 21v-2a4 4 0 0 0-3-3.87',
    ],
    circles: [{ cx: 9, cy: 7, r: 4 }],
  },
  /** A closed book with claw marks: the creature library of NPCs to add again. */
  creatures: {
    paths: [
      'M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20',
      'M10 6.5 9 11',
      'M13 6.5 12 11',
      'M16 6.5 15 11',
    ],
  },
  /** An open book: the rules of the game. */
  rules: {
    paths: [
      'M12 7v14',
      'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z',
    ],
  },
  /** A box: the objects on a map. */
  objects: {
    paths: [
      'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z',
      'm3.3 7 8.7 5 8.7-5',
      'M12 22V12',
    ],
  },
  /** A mouse pointer: playing on the board, moving and looking. */
  pointer: {
    paths: [
      'M4.04 4.69a.5.5 0 0 1 .65-.65l16 6.5a.5.5 0 0 1-.06.95l-6.13 1.58a2 2 0 0 0-1.43 1.43l-1.58 6.13a.5.5 0 0 1-.95.06z',
    ],
  },
  /** A person, like the PC icon: a player. */
  player: {
    paths: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2'],
    circles: [{ cx: 12, cy: 7, r: 4 }],
  },
  /** A person in a dashed outline: a guest, who joined without signing in. */
  guest: {
    paths: [
      { d: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', dash: '2.5 2.5' },
      { d: 'M16 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0', dash: '2.5 2.5' },
    ],
  },
  /** A playing card with an X on it: the safety card, to ask the table to skip, pause or rewind. */
  'safety-card': {
    paths: [
      'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z',
      'm9.5 9.5 5 5',
      'm14.5 9.5-5 5',
    ],
  },
  /** An open hand, fingers up: a raised hand. */
  hand: {
    paths: [
      'M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2',
      'M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2',
      'M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8',
      'M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15',
    ],
  },
  /** A crescent moon: someone who said they are away for a moment. */
  moon: {
    paths: ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'],
  },
  /** A shield with a tick: an admin or superadmin of the server. */
  shield: {
    paths: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z', 'm9 12 2 2 4-4'],
  },
  /** A slanted pencil with a line across its tip: edit. */
  edit: {
    paths: ['M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z', 'm15 5 4 4'],
  },
  /** A framed picture with a sun over a mountain: pick an image file. */
  image: {
    paths: [
      'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
      'm21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21',
    ],
    circles: [{ cx: 9, cy: 9, r: 2 }],
  },
  /** A person with an arrow: players move their own PCs (the player rules in the top bar). */
  'pc-move': {
    paths: [...person(-2, 3.5), 'M15 12h7', 'M19 9l3 3-3 3'],
  },
  /** Two people with an arrow: players move all PCs, whoever's they are. */
  'pcs-move': {
    paths: [...person(-3, 3.5), ...person(2, 3.5), 'M16 12h6', 'M19 9l3 3-3 3'],
  },
  /** A person with a plus: players add PCs of their own. */
  'pc-add': {
    paths: [...person(-2, 3.5), 'M19 8v8', 'M15 12h8'],
  },
  /** A person: a player character. */
  pc: {
    paths: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2'],
    circles: [{ cx: 12, cy: 7, r: 4 }],
  },
  /** A skull: an NPC or monster. */
  npc: {
    paths: [
      'M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z',
      'm12.5 17-.5-1-.5 1h1z',
    ],
    circles: [
      { cx: 9, cy: 12, r: 1 },
      { cx: 15, cy: 12, r: 1 },
    ],
  },
  /** An open eye: shown to the players. */
  eye: {
    paths: ['M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z'],
    circles: [{ cx: 12, cy: 12, r: 3 }],
  },
  /** A plus sign: add something. */
  plus: {
    lines: [
      { x1: 12, y1: 5, x2: 12, y2: 19 },
      { x1: 5, y1: 12, x2: 19, y2: 12 },
    ],
  },
  /** A clock face: when something happened. */
  clock: {
    paths: ['M12 7v5l3 2'],
    circles: [{ cx: 12, cy: 12, r: 9 }],
  },
  /** An open book with lines of text: the campaign's past sessions, with their rolls, fights and recaps. */
  'past-sessions': {
    paths: [
      'M12 7v14',
      'M16 12h2',
      'M16 8h2',
      'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z',
      'M6 12h2',
      'M6 8h2',
    ],
  },
  /** A crossed-out eye: hidden from the players. */
  'eye-off': {
    paths: [
      'M9.88 9.88a3 3 0 1 0 4.24 4.24',
      'M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68',
      'M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61',
    ],
    lines: [{ x1: 2, y1: 2, x2: 22, y2: 22 }],
  },
  /** A folded paper map: one of the campaign's maps. */
  map: {
    paths: ['M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3Z', 'M9 3v15', 'M15 6v15'],
  },
  /** Two columns of dots: a handle to drag something into another place. */
  grip: {
    circles: [
      { cx: 9, cy: 6, r: 1.5, fill: 'currentColor' },
      { cx: 15, cy: 6, r: 1.5, fill: 'currentColor' },
      { cx: 9, cy: 12, r: 1.5, fill: 'currentColor' },
      { cx: 15, cy: 12, r: 1.5, fill: 'currentColor' },
      { cx: 9, cy: 18, r: 1.5, fill: 'currentColor' },
      { cx: 15, cy: 18, r: 1.5, fill: 'currentColor' },
    ],
  },
  /** Two arrows in opposite directions: switch to another campaign. */
  swap: {
    paths: ['m16 3 4 4-4 4', 'M20 7H4', 'm8 21-4-4 4-4', 'M4 17h16'],
  },
  /** A floppy disk: save the changes. */
  save: {
    paths: [
      'M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
      'M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7',
      'M7 3v4a1 1 0 0 0 1 1h7',
    ],
  },
  /** An arrow that turns back on itself: undo the unsaved changes. */
  revert: {
    paths: ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11'],
  },
  /** The revert arrow turned the other way: do again what was undone. */
  redo: {
    paths: ['M15 14l5-5-5-5', 'M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13'],
  },
  /** Four squares, three of them filled: painting a building's footprint. */
  squares: {
    paths: [
      { d: 'M4 4h7v7H4Z', fill: 'currentColor' },
      { d: 'M13 4h7v7h-7Z', fill: 'currentColor' },
      { d: 'M4 13h7v7H4Z', fill: 'currentColor' },
      'M13 13h7v7h-7Z',
    ],
  },
  /** Two tiles of four in another color: the floors. */
  'floor-tiles': {
    paths: [
      'M3 3h18v18H3ZM12 3v18M3 12h18',
      { d: 'M3 3h9v9H3ZM12 12h9v9h-9Z', fill: 'currentColor', opacity: 0.5 },
    ],
  },
  /** A floor drawn corner by corner: an outline with its corners marked. */
  'floor-polygon': {
    paths: ['M4 8 12 3l8 6-3 11H7Z'],
    circles: [
      { cx: 4, cy: 8, r: 1.6, fill: 'currentColor' },
      { cx: 12, cy: 3, r: 1.6, fill: 'currentColor' },
      { cx: 20, cy: 9, r: 1.6, fill: 'currentColor' },
      { cx: 17, cy: 20, r: 1.6, fill: 'currentColor' },
      { cx: 7, cy: 20, r: 1.6, fill: 'currentColor' },
    ],
  },
  /** A floor drawn as a rectangle, from one corner to the other. */
  'floor-rect': {
    paths: ['M4 6h16v12H4Z'],
    circles: [
      { cx: 4, cy: 6, r: 1.6, fill: 'currentColor' },
      { cx: 20, cy: 18, r: 1.6, fill: 'currentColor' },
    ],
  },
  /** A room filled to its walls. */
  'floor-fill': {
    paths: ['M3 3h18v18h-6M9 21H3V3', { d: 'M6 6h12v12H6Z', fill: 'currentColor', opacity: 0.5 }],
  },
  /** A floor's corner being moved. */
  'floor-edit': {
    paths: ['M4 4h10M4 4v16h16V14', 'M14 4 20 14', 'm11 11 9 3-4 2-2 4Z'],
    circles: [{ cx: 4, cy: 4, r: 1.6, fill: 'currentColor' }],
  },
  /** Floorboards with staggered ends: a room's floor. */
  floor: {
    paths: ['M3 4h18v16H3Z', 'M3 9.5h18M3 14.5h18', 'M10 4v5.5M16 9.5v5M7 14.5V20'],
  },
  /** A fireplace with its mantel and a fire in it: a hearth, with a chimney above it. */
  hearth: {
    paths: [
      'M3 4h18v3H3Z',
      'M5 7v14M19 7v14M2 21h20',
      'M8 21v-6a4 4 0 0 1 8 0v6',
      {
        d: 'M12 20.5c-1.2 0-2-.8-2-1.8 0-1 .9-1.6 1.2-2.7.9.6 2.8 1.6 2.8 2.9 0 .9-.8 1.6-2 1.6Z',
        fill: 'currentColor',
      },
    ],
  },
  /** A wall with a gap in it: an opening without a door. */
  opening: {
    paths: [
      { d: 'M2 9.5h7v5H2Z', fill: 'currentColor' },
      { d: 'M15 9.5h7v5h-7Z', fill: 'currentColor' },
      { d: 'M11 12h2', dash: '1 1.5' },
    ],
  },
  /** An arrow down into a tray: download a campaign as a file. */
  export: {
    paths: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
  },
  /** An arrow up out of a tray: upload a campaign file. */
  import: {
    paths: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8l-5-5-5 5', 'M12 3v12'],
  },
  /** An arrow out of a box's corner: open something in a window of its own. */
  'pop-out': {
    paths: ['M14 3h7v7', 'M21 3l-9 9', 'M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5'],
  },

  /** A sword: a weapon a PC/NPC has on, and a melee weapon. */
  weapon: {
    paths: ['M14.5 17.5 3 6V3h3l11.5 11.5', 'M13 19l6-6', 'M16 16l4 4', 'M19 21l2-2'],
  },
  /** GitHub's mark, solid (the Simple Icons drawing, CC0): where RemoteRPG's source code is. */
  github: {
    paths: [
      {
        d: 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
        fill: 'currentColor',
        stroke: 'none',
      },
    ],
  },
  /** A spear, its head at the top left as the sword's tip: a thrown weapon. */
  'weapon-thrown': {
    paths: ['M21 21 10 10', 'M10 10 8.8 5.6 3 3l2.6 5.8Z', 'M11.5 8.5l-3 3'],
  },
  /** A bow with an arrow on its string, the arrow at the top left as the sword's tip: a ranged weapon. */
  'weapon-ranged': {
    paths: [
      'M21.19 7.05c-5.66-1.41-15.56 8.49-14.14 14.14',
      'M21.19 7.05 7.05 21.19',
      'M5.64 5.64l12.02 12.02',
      'M9.88 5.64H5.64v4.24',
      'M16.24 16.24h2.83',
      'M16.24 16.24v2.83',
    ],
  },

  // ---- PC/NPC states; the campaign's states pick one of these (see STATE_ICONS) ----

  /** A dizzy spiral. */
  'state-stunned': {
    paths: ['M12 12a2 2 0 0 1 4 0a4 4 0 0 1-8 0a6 6 0 0 1 12 0a7 7 0 0 1-14 0'],
  },
  /** A figure lying on the ground. */
  'state-prone': {
    paths: ['M8 16.5h8.5l3.5 1.5', 'M11 16.5l2.5-3', 'M2 21h20'],
    circles: [{ cx: 5, cy: 16, r: 2.5 }],
  },
  /** A closed eye with its lashes: blind (the struck-through eye is "hidden from the players"). */
  'state-blind': {
    paths: [
      'M2 8a10.65 10.65 0 0 0 20 0',
      'm4 15 1.73-2.05',
      'm9 18 .72-3.25',
      'm15 18-.72-3.25',
      'm20 15-1.73-2.05',
    ],
  },
  /** A lightning bolt. */
  'state-paralyzed': {
    paths: [
      'M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z',
    ],
  },
  /** A gravestone with a cross. */
  'state-dead': {
    paths: ['M6 20V9a6 6 0 0 1 12 0v11', 'M3 21h18', 'M12 7v7', 'M9.5 9.5h5'],
  },
  /** A flask with bubbles. */
  'state-poisoned': {
    paths: [
      'M14 2v6a2 2 0 0 0 .25.96l5.5 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.75-2.96l5.5-10.08A2 2 0 0 0 10 8V2',
      'M6.45 15h11.1',
      'M8.5 2h7',
    ],
    circles: [
      { cx: 11, cy: 18.5, r: 0.8, fill: 'currentColor' },
      { cx: 14, cy: 18, r: 0.8, fill: 'currentColor' },
    ],
  },
  /** Zz. */
  'state-asleep': {
    paths: ['M3 10h7l-7 10h7', 'M14 3h6l-6 7h6'],
  },
  /** A ghost. */
  'state-invisible': {
    paths: ['M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z'],
    circles: [
      { cx: 9, cy: 10, r: 1, fill: 'currentColor' },
      { cx: 15, cy: 10, r: 1, fill: 'currentColor' },
    ],
  },
  /** A drop of blood. */
  'state-bleeding': {
    paths: [
      'M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z',
    ],
  },
  /** A sword, struck through. */
  'state-disarmed': {
    paths: ['M14.5 17.5 3 6V3h3l11.5 11.5', 'M13 19l6-6', 'M16 16l4 4', 'M19 21l2-2', 'M3 21 21 3'],
  },
  /** A figure tipping over on one foot. */
  'state-off-balance': {
    paths: [
      'M14.5 7.5 11 14',
      'M11 14l-2 7',
      'M11 14l4.5 2.5',
      'M13.5 9.5l5-2',
      'M13.5 9.5 8 8',
      'M4 21h9',
      'M19 13.5c1 .8 1.5 1.8 1.5 3',
      'M4.5 12c-1 .8-1.5 1.8-1.5 3',
    ],
    circles: [{ cx: 15.5, cy: 4, r: 2 }],
  },
  /** A solid drop of blood: a disabled hit location (at 0 HP or below). */
  'blood-drop-full': {
    paths: [
      {
        d: 'M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z',
        fill: 'currentColor',
      },
    ],
  },
  /** A drop of blood with its round bottom filled, about half of it: a hit location that has lost 20% to 60% of its HP. */
  'blood-drop-half': {
    paths: [
      'M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z',
      { d: 'M5 15h14a7 7 0 0 1-14 0z', fill: 'currentColor' },
    ],
  },
  /** A drop of blood filled to three quarters of its height: a hit location that has lost 60% of its HP or more. */
  'blood-drop-most': {
    paths: [
      'M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z',
      {
        d: 'M9.75 7.75h4.5L16 9.5C18 11.1 19 13 19 15a7 7 0 0 1-14 0c0-2 1-3.9 3-5.5z',
        fill: 'currentColor',
      },
    ],
  },
  /** A heart with a plus: heals all hit points. */
  heal: {
    paths: [
      'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
      'M12 8.5v6',
      'M9 11.5h6',
    ],
  },
  /** A heart. */
  'state-charmed': {
    paths: [
      'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
    ],
  },
  /** A face with raised brows and an open mouth. */
  'state-frightened': {
    paths: ['M7.5 8.5 10 7.5', 'M16.5 8.5 14 7.5'],
    circles: [
      { cx: 12, cy: 12, r: 10 },
      { cx: 9, cy: 11, r: 1, fill: 'currentColor' },
      { cx: 15, cy: 11, r: 1, fill: 'currentColor' },
      { cx: 12, cy: 16.5, r: 2 },
    ],
  },
  /** A flame. */
  'state-burning': {
    paths: [
      'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z',
    ],
  },
  /** Two chain links. */
  'state-restrained': {
    paths: [
      'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71',
      'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
    ],
  },
  /** Sparkles. */
  'state-blessed': {
    paths: [
      'M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0l1.58 6.14a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96l-6.14 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z',
      'M20 3v4',
      'M22 5h-4',
    ],
  },
  /** An ear struck through. */
  'state-deafened': {
    paths: [
      'M6 18.5a3.5 3.5 0 1 0 7 0c0-1.57.92-2.52 2.04-3.46',
      'M6 8.5c0-.75.13-1.47.36-2.14',
      'M8.8 3.15A6.5 6.5 0 0 1 19 8.5c0 1.63-.44 2.81-1.09 3.76',
      'M12.5 6A2.5 2.5 0 0 1 15 8.5',
      'M10 13a2 2 0 0 0 1.82-1.18',
      'm2 2 20 20',
    ],
  },
  /** A grabbing hand. */
  'state-grappled': {
    paths: [
      'M18 11V6a2 2 0 0 0-4 0',
      'M14 10V4a2 2 0 0 0-4 0v2',
      'M10 10.5V6a2 2 0 0 0-4 0v8',
      'M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15',
    ],
  },
  /** A target: focused on one thing. */
  'state-concentrating': {
    circles: [
      { cx: 12, cy: 12, r: 10 },
      { cx: 12, cy: 12, r: 6 },
      { cx: 12, cy: 12, r: 2, fill: 'currentColor' },
    ],
  },
  /** A dashed figure: hidden from view. */
  'state-hidden': {
    paths: [
      { d: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', dash: '2 3' },
      { d: 'M8 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0', dash: '2 3' },
    ],
  },
  /** A road narrowing into the distance, its middle dashed. */
  road: {
    paths: ['M6 21 10 3', 'M18 21 14 3', 'M12 20v-2', 'M12 14v-2', 'M12 8V6'],
  },
  /** A river: two wavy banks. */
  river: {
    paths: ['M2 7c3 3 6-3 10 0s7 3 10 0', 'M2 15c3 3 6-3 10 0s7 3 10 0'],
  },
  /** A lake: a rounded outline with a ripple in it. */
  lake: {
    paths: ['M5 9c1-4 8-6 12-3s4 9 0 11-10 2-12-2-1-4 0-6Z', 'M9 12c1-1 2 1 3 0s2 1 3 0'],
  },
  /** An area of another ground: a dashed outline. */
  area: {
    paths: [{ d: 'M4 6c3-3 12-3 15 0s2 10-1 12-11 2-13-2-4-7-1-10Z', dash: '3 2.5' }],
  },
  /** A fence: posts and two rails. */
  boundary: {
    paths: ['M5 21V6', 'M12 21V6', 'M19 21V6', 'M3 10h18', 'M3 16h18'],
  },
  /** A smooth curve through three points. */
  'curve-smooth': {
    paths: ['M3 18c3-12 15-12 18 0'],
    circles: [
      { cx: 3, cy: 18, r: 1.5, fill: 'currentColor' },
      { cx: 12, cy: 9, r: 1.5, fill: 'currentColor' },
      { cx: 21, cy: 18, r: 1.5, fill: 'currentColor' },
    ],
  },
  /** A Bézier curve with its two handles. */
  'curve-bezier': {
    paths: ['M3 19C6 6 18 6 21 19', { d: 'M3 19 6 5M21 19 18 5', width: 1.25 }],
    circles: [
      { cx: 6, cy: 5, r: 1.5 },
      { cx: 18, cy: 5, r: 1.5 },
    ],
  },

  /** Two boxes inside a dashed frame: put the chosen components together in a box. */
  group: {
    paths: [{ d: 'M3 3h18v18H3Z', dash: '3 3', width: 1.5 }, 'M7 7h4v4H7Z', 'M13 13h4v4h-4Z'],
  },
  /** Two boxes apart, the frame round them broken: take a box's components out of it. */
  ungroup: {
    paths: ['M3 3h8v8H3Z', 'M13 13h8v8h-8Z', { d: 'M15 3h6v6M3 15v6h6', dash: '2 3', width: 1.5 }],
  },
  /** One sheet over another: make a copy. */
  duplicate: {
    paths: [
      'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z',
      'M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2',
    ],
  },
  /** A magnifying glass: search. */
  search: {
    paths: ['M21 21l-4.3-4.3'],
    circles: [{ cx: 11, cy: 11, r: 8 }],
  },
  /** A window with a bar down its left side: show or hide the left sidebar. */
  'sidebar-left': {
    paths: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z', 'M9 3v18'],
  },
  /** A window with a bar down its right side: show or hide the right sidebar. */
  'sidebar-right': {
    paths: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z', 'M15 3v18'],
  },
  /** A box cut into three side by side: a box that lays its components out in a row. */
  'row-box': {
    paths: ['M3 5h18v14H3Z', 'M9 5v14', 'M15 5v14'],
  },
  /** A box cut into three one above the other: a box that lays its components out in a column. */
  'column-box': {
    paths: ['M5 3h14v18H5Z', 'M5 9h14', 'M5 15h14'],
  },
  /** A block with a title bar and lines of content: one of the sheet's sections. */
  section: {
    paths: ['M3 4h18v16H3Z', 'M3 9h18', 'M7 13h6', 'M7 16h10'],
  },
  /** A hexagon with a flat side at the top: hexes in columns. */
  'hex-flat': {
    paths: ['M3 12l4.5-7.8h9L21 12l-4.5 7.8h-9Z'],
  },
  /** A site on a travel map: a city. */
  'site-city': {
    paths: ['M3 21V9l4-3 4 3v12M11 21V5l5-3 5 3v16M1 21h22'],
  },
  /** A site on a travel map: a town. */
  'site-town': {
    paths: ['M3 21V12l5-5 5 5v9M13 21V9l4-4 4 4v12M1 21h22'],
  },
  /** A site on a travel map: a village. */
  'site-village': {
    paths: ['M4 21V12l8-7 8 7v9M2 21h20M10 21v-5h4v5'],
  },
  /** A site on a travel map: a castle. */
  'site-castle': {
    paths: ['M4 21V6h3v3h3V6h4v3h3V6h3v15ZM10 21v-5h4v5'],
  },
  /** A site on a travel map: a temple. */
  'site-temple': {
    paths: ['M2 9l10-6 10 6ZM5 9v11M10 9v11M14 9v11M19 9v11M2 21h20'],
  },
  /** A site on a travel map: a ruin. */
  'site-ruin': {
    paths: ['M4 21V8l3 3V6M10 21v-8M15 21V5l4 4v12M2 21h20'],
  },
  /** A site on a travel map: a cave. */
  'site-cave': {
    paths: ['M2 21C3 9 8 4 12 4s9 5 10 17ZM8 21c0-6 2-8 4-8s4 2 4 8'],
  },
  /** A site on a travel map: a dungeon. */
  'site-dungeon': {
    paths: ['M5 21V10a7 7 0 0 1 14 0v11M9 21V8M12 21V7M15 21V8'],
  },
  /** A site on a travel map: a tower. */
  'site-tower': {
    paths: ['M7 21V9H5V4h3v2h2V4h4v2h2V4h3v5h-2v12Z'],
  },
  /** A site on a travel map: a camp. */
  'site-camp': {
    paths: ['M2 20 12 4l10 16ZM12 11l-4 9M12 11l4 9'],
  },
  /** A site on a travel map: a port. */
  'site-port': {
    paths: ['M12 4v17M8 8h8M4 13c0 5 4 8 8 8s8-3 8-8'],
  },
  /** A site on a travel map: a shipwreck, its bow up and its mast leaning. */
  'site-shipwreck': {
    paths: [
      'M2 7l18 7-3 4H8ZM11 10.5 15 2M10.5 4l7 3M1 21q2.75-2.5 5.5 0q2.75 2.5 5.5 0q2.75-2.5 5.5 0q2.75 2.5 5.5 0',
    ],
  },
  /** A site on a travel map: a landmark. */
  'site-landmark': {
    paths: ['M12 3l3 6 6 1-4 5 1 6-6-3-6 3 1-6-4-5 6-1Z'],
  },
  /** A compass: travel. */
  compass: {
    paths: ['M15.5 8.5l-2 5-5 2 2-5Z'],
    circles: [{ cx: 12, cy: 12, r: 9 }],
  },
  /** A flag: the sites of a travel map. */
  flag: {
    paths: ['M5 21V4', 'M5 4h13l-3 4.5 3 4.5H5'],
  },
  /** A hexagon with a check: mark as explored. */
  'hex-explored': {
    paths: ['M3 12l4.5-7.8h9L21 12l-4.5 7.8h-9Z', 'M8.5 12l2.5 2.5 4.5-5'],
  },
  /** A hexagon with a cross: mark as not explored. */
  'hex-unexplored': {
    paths: ['M3 12l4.5-7.8h9L21 12l-4.5 7.8h-9Z', 'M9.5 9.5l5 5', 'M14.5 9.5l-5 5'],
  },
  /** A hexagon with a line through it, from side to side: a road through the hexes. */
  'hex-through': {
    paths: ['M3 12l4.5-7.8h9L21 12l-4.5 7.8h-9Z', 'M12 1v22'],
  },
  /** A hexagon with a second line inside three of its sides: a road along the sides of the hexes. */
  'hex-sides': {
    paths: ['M3 12l4.5-7.8h9L21 12l-4.5 7.8h-9Z', 'M6.8 12l2.6 4.5h5.2l2.6-4.5'],
  },
  /** A hexagon with a corner at the top: hexes in rows. */
  'hex-pointy': {
    paths: ['M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9Z'],
  },
  /** A hexagon: a single stat, as STR or DEX. */
  stat: {
    paths: ['M12 2l9 5v10l-9 5-9-5V7Z', 'M9 12h6'],
  },
  /** A capital T: a heading, label or note. */
  text: {
    paths: ['M4 7V4h16v3', 'M9 20h6', 'M12 4v16'],
  },
  /** Two lines pushed apart by arrows: an empty space. */
  spacer: {
    paths: ['M4 3h16', 'M4 21h16', 'M12 7v10', 'M9 10l3-3 3 3', 'M9 14l3 3 3-3'],
  },
  /** A strong line between two faint ones: a dividing line. */
  divider: {
    paths: ['M3 12h18', { d: 'M5 6h14M5 18h14', opacity: 0.4 }],
  },
  /** A heart: hit points. */
  heart: {
    paths: [
      'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
    ],
  },
  /** A sigma: a value worked out from others (a derived value). */
  sigma: {
    paths: ['M18 7V4H6l6 8-6 8h12v-3'],
  },
  /** Pips, two filled and one empty: a resource a character spends and gets back, as magic points. */
  pips: {
    paths: [],
    circles: [
      { cx: 5, cy: 12, r: 3, fill: 'currentColor' },
      { cx: 12, cy: 12, r: 3, fill: 'currentColor' },
      { cx: 19, cy: 12, r: 3 },
    ],
  },
  /** A luggage tag: one of a character's attributes, as Name or Background. */
  tag: {
    paths: [
      'M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42Z',
    ],
    circles: [{ cx: 7.5, cy: 7.5, r: 1, fill: 'currentColor' }],
  },
  /** Ticked lines: a group of skills. */
  skills: {
    paths: ['M3 17l2 2 4-4', 'M3 7l2 2 4-4', 'M13 6h8', 'M13 12h8', 'M13 18h8'],
  },
  /** A wide block above two narrow ones: a ready-made arrangement of boxes. */
  preset: {
    paths: [
      'M4 3h16a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z',
      'M4 14h7a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z',
      'M17 14h3a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z',
    ],
  },
  /** Four large squares: pictures shown as large icons. */
  'view-large': {
    paths: ['M4 4h7v7H4Z', 'M13 4h7v7h-7Z', 'M4 13h7v7H4Z', 'M13 13h7v7h-7Z'],
  },
  /** Three dots in a row: more that can be done with the thing beside it, in a menu. */
  more: {
    circles: [
      { cx: 5, cy: 12, r: 1.5, fill: 'currentColor' },
      { cx: 12, cy: 12, r: 1.5, fill: 'currentColor' },
      { cx: 19, cy: 12, r: 1.5, fill: 'currentColor' },
    ],
  },
  /** Nine small squares: pictures shown as small icons, more at once. */
  'view-small': {
    paths: [
      'M3 3h4v4H3Z',
      'M10 3h4v4h-4Z',
      'M17 3h4v4h-4Z',
      'M3 10h4v4H3Z',
      'M10 10h4v4h-4Z',
      'M17 10h4v4h-4Z',
      'M3 17h4v4H3Z',
      'M10 17h4v4h-4Z',
      'M17 17h4v4h-4Z',
    ],
  },
  /** A small square before each of three lines: pictures shown as a list, one line each. */
  'view-list': {
    paths: ['M3 4h4v4H3Z', 'M3 10h4v4H3Z', 'M3 16h4v4H3Z', 'M10 6h11', 'M10 12h11', 'M10 18h11'],
  },
} satisfies Record<string, IconDef>;

/** The name of any icon in {@link ICONS}; using it as an input type makes typos a compile error. */
export type IconName = keyof typeof ICONS;

/** The icons a campaign state can have, as stored on the server (without the {@code state-} prefix), in picker order. */
export const STATE_ICONS = [
  'stunned',
  'prone',
  'blind',
  'paralyzed',
  'dead',
  'poisoned',
  'asleep',
  'invisible',
  'bleeding',
  'charmed',
  'frightened',
  'burning',
  'restrained',
  'blessed',
  'deafened',
  'grappled',
  'concentrating',
  'hidden',
  'disarmed',
  'off-balance',
] as const;

/** A weapon's icon by its type: a sword for melee (and for a weapon without a type), a spear, a bow. */
export function weaponIcon(type: WeaponType | null | undefined): IconName {
  return type === 'thrown' ? 'weapon-thrown' : type === 'ranged' ? 'weapon-ranged' : 'weapon';
}

/** The icon of a campaign state; an icon this version does not know shows as the stunned stars. */
export function stateIcon(icon: string): IconName {
  const name = `state-${icon}`;
  return name in ICONS ? (name as IconName) : 'state-stunned';
}

/** An icon as a standalone SVG document, e.g. to turn it into a board texture. */
export function iconSvg(name: IconName, color: string, size: number): string {
  const def: IconDef = ICONS[name];
  const attr = (key: string, value: string | number | undefined) =>
    value === undefined ? '' : ` ${key}="${value}"`;
  const paths = (def.paths ?? [])
    .map((p) => (typeof p === 'string' ? { d: p } : p))
    .map(
      (p) =>
        `<path d="${p.d}"${attr('stroke', p.stroke)}${attr('fill', p.fill)}${attr('stroke-dasharray', p.dash)}` +
        `${attr('stroke-width', p.width)}${attr('stroke-opacity', p.opacity)}${attr('transform', p.transform)}/>`,
    );
  const circles = (def.circles ?? []).map(
    (c) => `<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}"${attr('fill', c.fill)}/>`,
  );
  const lines = (def.lines ?? []).map(
    (l) => `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}"/>`,
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${def.viewBox ?? '0 0 24 24'}" width="${size}" height="${size}"` +
    ` fill="none" stroke="${color}" color="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    [...paths, ...circles, ...lines].join('') +
    '</svg>'
  );
}
