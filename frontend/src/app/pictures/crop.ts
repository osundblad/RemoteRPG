import { Box } from '../tokens/token-rendering';

/** A picture's size in pixels. */
export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

/** What a crop may be: of any proportions, or as wide as it is high. */
export type CropShape = 'free' | 'square';

/** A handle of the crop: the sides it moves, as on a compass. */
export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export type Handle = (typeof HANDLES)[number];

/** The smallest a crop is dragged to, in pixels: smaller, its handles lie on one another. The fields go further. */
const LEAST_DRAGGED = 16;

const between = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(most, value));

/** The crop that is the whole picture. */
export function wholeOf({ width, height }: PictureSize): Box {
  return { x: 0, y: 0, width, height };
}

export function sameBox(a: Box, b: Box): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** The largest square in the middle of a crop. */
export function squareIn({ x, y, width, height }: Box): Box {
  const side = Math.min(width, height);
  return {
    x: x + Math.floor((width - side) / 2),
    y: y + Math.floor((height - side) / 2),
    width: side,
    height: side,
  };
}

/** The crop moved by some pixels, as far as the picture goes. */
export function moved(crop: Box, dx: number, dy: number, picture: PictureSize): Box {
  return {
    ...crop,
    x: between(Math.round(crop.x + dx), 0, picture.width - crop.width),
    y: between(Math.round(crop.y + dy), 0, picture.height - crop.height),
  };
}

/**
 * The crop with one of its handles moved by some pixels, the sides across from it staying where they are. It neither
 * leaves the picture nor turns inside out. A square stays one: a corner goes as far as the larger of the two moves, and
 * a side takes the next side clockwise along (the lower one for the left and right, the right one for the top and
 * bottom).
 */
export function resized(
  crop: Box,
  handle: Handle,
  dx: number,
  dy: number,
  picture: PictureSize,
  shape: CropShape,
): Box {
  const [west, east, north, south] = ['w', 'e', 'n', 's'].map((side) => handle.includes(side));
  const right = crop.x + crop.width;
  const bottom = crop.y + crop.height;
  // How much room there is from the sides that stay, and how large the pointer makes the crop.
  const roomX = west ? right : picture.width - crop.x;
  const roomY = north ? bottom : picture.height - crop.y;
  const askedX = crop.width + (west ? -dx : east ? dx : 0);
  const askedY = crop.height + (north ? -dy : south ? dy : 0);
  const least = Math.min(LEAST_DRAGGED, picture.width, picture.height, crop.width, crop.height);
  let width = Math.round(between(askedX, least, roomX));
  let height = Math.round(between(askedY, least, roomY));
  if (shape === 'square') {
    const across = west || east;
    const down = north || south;
    const asked = across && down ? Math.max(askedX, askedY) : across ? askedX : askedY;
    width = height = Math.round(between(asked, least, Math.min(roomX, roomY)));
  }
  return { x: west ? right - width : crop.x, y: north ? bottom - height : crop.y, width, height };
}

/**
 * The crop with one of its numbers typed: its place moves as far as its size lets it, its size as far as the picture
 * goes from its place. A square's width and height are one.
 */
export function withNumber(
  crop: Box,
  field: keyof Box,
  value: number,
  picture: PictureSize,
  shape: CropShape,
): Box {
  if (field === 'x' || field === 'y') {
    return moved({ ...crop, [field]: value }, 0, 0, picture);
  }
  const room = { width: picture.width - crop.x, height: picture.height - crop.y };
  const most = shape === 'square' ? Math.min(room.width, room.height) : room[field];
  const size = between(Math.round(value), 1, most);
  return shape === 'square' ? { ...crop, width: size, height: size } : { ...crop, [field]: size };
}

/** How large the crop is saved at a share of its size, never less than a pixel. */
export function scaledSize({ width, height }: PictureSize, scale: number): PictureSize {
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
