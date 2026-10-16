/**
 * Shared, inline SVG icon set. Icons are defined as plain data (path/circle/line primitives) and rendered by the
 * {@link Icon} component, so the same drawing can be reused across components without copying markup. All icons use
 * the Lucide/Feather convention the app already follows: a 24x24 viewBox, {@code fill="none"}, round caps/joins and a
 * stroke of {@code currentColor} (so they take the colour of the surrounding text). Individual shapes may override the
 * stroke or fill when an icon is intentionally multi-colour (see {@code update-fog}) or solid (see {@code admin}).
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

export const ICONS = {
  'fit-view': {
    paths: [
      'M8 3H5a2 2 0 0 0-2 2v3',
      'M16 3h3a2 2 0 0 1 2 2v3',
      'M8 21H5a2 2 0 0 1-2-2v-3',
      'M16 21h3a2 2 0 0 0 2-2v-3',
    ],
  },
  /** A pen over a wavy line: freehand drawing. */
  draw: {
    paths: ['M12 20c1.5-1.6 3-1.6 4.5 0s3 1.6 4.5 0', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'],
  },
  /** A pen over a straight line: straight lines placed freely. */
  line: {
    paths: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'],
  },
  /** The straight-line pen over a faint grid: straight lines that snap to the grid. */
  'grid-line': {
    paths: [
      { d: 'M1 6h22M1 12h22M1 18h22M6 1v22M12 1v22M18 1v22', width: 1, opacity: 0.4 },
      'M12 20h9',
      'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z',
    ],
  },
  eraser: {
    paths: [
      'm7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21',
      'M22 21H7',
      'm5 11 9 9',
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
  /** Eye with a slash: forget exploration ("Reset FoW"). */
  'reset-fog': {
    paths: [
      'M9.88 9.88a3 3 0 1 0 4.24 4.24',
      'M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68',
      'M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61',
    ],
    lines: [{ x1: 2, y1: 2, x2: 22, y2: 22 }],
  },
  admin: {
    paths: ['M4 5h16M4 12h16M4 19h16'],
    circles: [
      { cx: 7, cy: 5, r: 1.5, fill: 'currentColor' },
      { cx: 16, cy: 12, r: 1.5, fill: 'currentColor' },
      { cx: 10, cy: 19, r: 1.5, fill: 'currentColor' },
    ],
  },
  settings: {
    paths: [
      'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z',
    ],
    circles: [{ cx: 12, cy: 12, r: 3 }],
  },
  menu: {
    lines: [
      { x1: 3, y1: 6, x2: 21, y2: 6 },
      { x1: 3, y1: 12, x2: 21, y2: 12 },
      { x1: 3, y1: 18, x2: 21, y2: 18 },
    ],
  },
  'chevron-right': {
    paths: ['M9 18l6-6-6-6'],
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
  /** Three solid bars, like stacked bricks. */
  wall: {
    paths: [
      { d: 'M3 4.5h18v2H3Z', fill: 'currentColor' },
      { d: 'M3 11h18v2H3Z', fill: 'currentColor' },
      { d: 'M3 17.5h18v2H3Z', fill: 'currentColor' },
    ],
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
  trash: {
    paths: [
      'M3 6h18',
      'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
      'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
      'M10 11v6',
      'M14 11v6',
    ],
  },
  /** A framed picture with a sun over a mountain: pick an image file. */
  image: {
    paths: [
      'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
      'm21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21',
    ],
    circles: [{ cx: 9, cy: 9, r: 2 }],
  },
  /** An arrow down into a tray: download a campaign as a file. */
  export: {
    paths: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
  },
  /** An arrow up out of a tray: upload a campaign file. */
  import: {
    paths: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8l-5-5-5 5', 'M12 3v12'],
  },
} satisfies Record<string, IconDef>;

/** The name of any icon in {@link ICONS}; using it as an input type makes typos a compile error. */
export type IconName = keyof typeof ICONS;
