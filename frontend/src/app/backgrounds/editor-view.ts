import { Region } from './background-rendering';
import { SQUARE } from './materials';
import type { View } from '../ui/pan-zoom';

/**
 * What the background editor shows fitted, in board pixels: the map with a margin round it (where a lake may run past
 * its edge), widened to the canvas's shape and centered on the map. {@code perPixel} is how many board pixels a canvas
 * pixel stands for, fitted.
 */
export interface EditorFrame {
  left: number;
  top: number;
  perPixel: number;
}

/** The margin round the map, a share of its longer side; never less than {@link LEAST_APRON}. */
const APRON_SHARE = 0.15;
/** The least margin round the map, in board pixels: two squares. */
const LEAST_APRON = 2 * SQUARE;

/** How far round the map, in board pixels, the editor shows: the margin features may reach into. */
export function apronOf(mapWidth: number, mapHeight: number): number {
  return Math.max(LEAST_APRON, APRON_SHARE * Math.max(mapWidth, mapHeight));
}

/** The frame of a map {@code mapWidth} × {@code mapHeight} board pixels on a canvas of the given pixels. */
export function editorFrame(
  mapWidth: number,
  mapHeight: number,
  canvasWidth: number,
  canvasHeight: number,
): EditorFrame {
  const apron = apronOf(mapWidth, mapHeight);
  const perPixel = Math.max(
    (mapWidth + 2 * apron) / canvasWidth,
    (mapHeight + 2 * apron) / canvasHeight,
  );
  return {
    left: mapWidth / 2 - (canvasWidth * perPixel) / 2,
    top: mapHeight / 2 - (canvasHeight * perPixel) / 2,
    perPixel,
  };
}

/** The board point shown at a canvas point, in the view. */
export function boardPoint(
  frame: EditorFrame,
  view: View,
  cx: number,
  cy: number,
): { x: number; y: number } {
  return {
    x: frame.left + ((cx - view.x) / view.scale) * frame.perPixel,
    y: frame.top + ((cy - view.y) / view.scale) * frame.perPixel,
  };
}

/** The canvas point where a board point shows, in the view. */
export function canvasPointOf(
  frame: EditorFrame,
  view: View,
  bx: number,
  by: number,
): { x: number; y: number } {
  return {
    x: ((bx - frame.left) / frame.perPixel) * view.scale + view.x,
    y: ((by - frame.top) / frame.perPixel) * view.scale + view.y,
  };
}

/**
 * The region to render for a canvas {@code width} × {@code height} pixels in the view: a pixel of it for each canvas
 * pixel, but never finer than the picture's own (zoomed in further, its pixels are drawn larger), its corner on a whole
 * number of steps so the noise does not shimmer as the view moves. {@code coarser} renders that many times fewer pixels
 * each way, for a quick first look.
 */
export function viewRegion(
  frame: EditorFrame,
  view: View,
  width: number,
  height: number,
  coarser = 1,
): Region {
  const onCanvas = frame.perPixel / view.scale;
  const step = Math.max(1, onCanvas) * coarser;
  const corner = boardPoint(frame, view, 0, 0);
  const x0 = Math.floor(corner.x / step) * step;
  const y0 = Math.floor(corner.y / step) * step;
  return {
    x0,
    y0,
    columns: Math.ceil((width * onCanvas + (corner.x - x0)) / step) + 1,
    rows: Math.ceil((height * onCanvas + (corner.y - y0)) / step) + 1,
    step,
  };
}

/** Where a rendered region lands on the canvas in the view: its top left corner and size, in canvas pixels. */
export function regionOnCanvas(
  frame: EditorFrame,
  view: View,
  region: Region,
): { x: number; y: number; width: number; height: number } {
  const corner = canvasPointOf(frame, view, region.x0, region.y0);
  const scale = view.scale / frame.perPixel;
  return {
    x: corner.x,
    y: corner.y,
    width: region.columns * region.step * scale,
    height: region.rows * region.step * scale,
  };
}
