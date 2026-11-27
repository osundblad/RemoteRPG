import { GRID_SIZE } from './pixi/board-context';
import { Floor, MapExportOptions, MapObject, MapState, Stroke, VttDocument } from '../core/models';
import { fetchPicture } from '../core/picture-fetch';
import { boundsOf, pointsOf, textureMatrix } from './floor-geometry';
import { parseColor } from './geometry';
import { seeThrough } from './object-alpha';
import { softMask, tracePoints } from './soft-edge';

/** The most pixels a side of a map's picture may have: what the server takes back, and most browsers can paint. */
const MAX_SIDE = 16384;
/** How many pixels of the picture a square may be, and the one chosen first: the board's own. */
const RESOLUTIONS = [70, 100, 140];

/** A picture that can be painted, with its size. */
export type Paintable = CanvasImageSource & { width: number; height: number };

/** What a map's picture is made of besides the map. */
export type PictureParts = Pick<
  MapExportOptions,
  'hidden' | 'roofs' | 'drawings' | 'pixelsPerSquare'
>;

/** The size of the board in squares, a part of one at the edge counting as a whole one. */
export function boardSquares(map: { worldWidth: number; worldHeight: number }): {
  columns: number;
  rows: number;
} {
  return {
    columns: Math.ceil(map.worldWidth / GRID_SIZE),
    rows: Math.ceil(map.worldHeight / GRID_SIZE),
  };
}

/** How many pixels a square can be in the map's picture, the fewest first. Always at least one. */
export function pictureResolutions(map: { worldWidth: number; worldHeight: number }): number[] {
  const { columns, rows } = boardSquares(map);
  const most = Math.floor(MAX_SIDE / Math.max(columns, rows));
  const fitting = RESOLUTIONS.filter((pixels) => pixels <= most);
  return fitting.length ? fitting : [most];
}

/**
 * Paints the map as it is for an export: its color, its picture, its floors, and the objects on them as the players see them once
 * revealed, with the drawings and what lies over the tokens as asked for. Darkness is left out: it is no part of the floor.
 */
export async function paintMap(
  ctx: CanvasRenderingContext2D,
  map: MapState,
  parts: PictureParts,
  load: (imageId: string) => Promise<Paintable>,
): Promise<void> {
  const { columns, rows } = boardSquares(map);
  const scale = parts.pixelsPerSquare / GRID_SIZE;
  ctx.scale(scale, scale);
  ctx.translate(-map.originX, -map.originY);
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = map.backgroundColor;
  ctx.fillRect(map.originX, map.originY, columns * GRID_SIZE, rows * GRID_SIZE);
  if (map.mapImageId) {
    const picture = await load(map.mapImageId);
    ctx.drawImage(
      picture,
      map.imageOffsetX,
      map.imageOffsetY,
      picture.width * map.imageScale,
      picture.height * map.imageScale,
    );
  }
  for (const floor of map.floors ?? []) {
    await paintFloor(ctx, floor, scale, load);
  }
  if (parts.drawings) {
    map.strokes.forEach((stroke) => paintStroke(ctx, stroke));
  }
  const objects = map.objects
    .filter((object) => (parts.hidden || object.revealed) && object.visionLimit === null)
    .sort((a, b) => a.stackOrder - b.stackOrder);
  for (const object of objects) {
    if (object.imageId || !object.overheadImageId) {
      await paintObject(ctx, object, object.imageId, load);
    }
  }
  if (parts.roofs) {
    for (const object of objects.filter((o) => o.overheadImageId)) {
      await paintObject(ctx, object, object.overheadImageId, load);
    }
  }
}

/**
 * A floor, its texture repeating as on the board; {@code scale} is how many pixels of the picture a board pixel is. One with a
 * soft edge is painted on a picture of its own, for its edge to be taken away from.
 */
async function paintFloor(
  ctx: CanvasRenderingContext2D,
  floor: Floor,
  scale: number,
  load: (imageId: string) => Promise<Paintable>,
): Promise<void> {
  const texture = await load(floor.imageId);
  const fill = (to: CanvasRenderingContext2D) => {
    const pattern = to.createPattern(texture, 'repeat');
    if (pattern) {
      const m = textureMatrix(floor, texture.width, texture.height);
      pattern.setTransform(new DOMMatrix([m.a, m.b, m.c, m.d, m.tx, m.ty]));
      to.fillStyle = pattern;
    }
    tracePoints(to, floor.points);
    to.fill();
  };
  ctx.save();
  ctx.globalAlpha = floor.opacity;
  const { left, top, width, height } = boundsOf(pointsOf(floor.points));
  const soft = floor.softEdge > 0 ? softMask(floor.points, floor.softEdge * GRID_SIZE) : null;
  const own = soft ? document.createElement('canvas') : null;
  const to = own?.getContext('2d');
  if (soft && own && to) {
    own.width = Math.max(1, Math.ceil(width * scale));
    own.height = Math.max(1, Math.ceil(height * scale));
    to.scale(scale, scale);
    to.translate(-left, -top);
    to.imageSmoothingQuality = 'high';
    fill(to);
    to.globalCompositeOperation = 'destination-in';
    to.drawImage(
      soft.canvas,
      left,
      top,
      soft.canvas.width / soft.scale,
      soft.canvas.height / soft.scale,
    );
    ctx.drawImage(own, left, top, own.width / scale, own.height / scale);
    own.width = own.height = 0; // gives its memory back at once
  } else {
    fill(ctx);
  }
  ctx.restore();
}

/** The object's picture, or its shape in its color without one, as the board draws it. */
async function paintObject(
  ctx: CanvasRenderingContext2D,
  object: MapObject,
  imageId: string | null,
  load: (imageId: string) => Promise<Paintable>,
): Promise<void> {
  const picture = imageId ? await load(imageId) : null;
  const width = object.width * GRID_SIZE;
  const height = object.height * GRID_SIZE;
  ctx.save();
  ctx.globalAlpha = object.opacity;
  ctx.translate(object.x, object.y);
  ctx.rotate((object.rotation * Math.PI) / 180);
  ctx.beginPath();
  if (object.round) {
    ctx.arc(0, 0, width / 2, 0, Math.PI * 2);
  } else {
    ctx.rect(-width / 2, -height / 2, width, height);
  }
  if (!picture && seeThrough(object)) {
    // a light without a picture: nothing
  } else if (!picture) {
    ctx.fillStyle = object.color;
    ctx.fill();
    ctx.strokeStyle = '#404040';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else if (object.round) {
    // Cut from the middle of the picture, like a token's.
    const size = width / Math.min(picture.width, picture.height);
    ctx.clip();
    ctx.drawImage(
      picture,
      (-picture.width * size) / 2,
      (-picture.height * size) / 2,
      picture.width * size,
      picture.height * size,
    );
  } else {
    ctx.drawImage(picture, -width / 2, -height / 2, width, height);
  }
  ctx.restore();
}

/** A drawing: a dot for a single point, else a line through the points. */
function paintStroke(ctx: CanvasRenderingContext2D, stroke: Stroke): void {
  const { color, alpha } = parseColor(stroke.color);
  const css = `#${color.toString(16).padStart(6, '0')}`;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  if (stroke.points.length === 2) {
    ctx.arc(stroke.points[0], stroke.points[1], stroke.width / 2, 0, Math.PI * 2);
    ctx.fillStyle = css;
    ctx.fill();
  } else {
    ctx.moveTo(stroke.points[0], stroke.points[1]);
    for (let i = 2; i + 1 < stroke.points.length; i += 2) {
      ctx.lineTo(stroke.points[i], stroke.points[i + 1]);
    }
    ctx.strokeStyle = css;
    ctx.lineWidth = stroke.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

/** The map's picture as a file of the type asked for. */
export async function mapPicture(
  map: MapState,
  options: MapExportOptions,
  load: (imageId: string) => Promise<Paintable>,
): Promise<Blob> {
  const { columns, rows } = boardSquares(map);
  const canvas = document.createElement('canvas');
  canvas.width = columns * options.pixelsPerSquare;
  canvas.height = rows * options.pixelsPerSquare;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('this browser cannot paint a picture this large');
  }
  // Objects often share a picture.
  const loaded = new Map<string, Promise<Paintable>>();
  await paintMap(ctx, map, options, (id) => {
    const picture = loaded.get(id) ?? load(id);
    loaded.set(id, picture);
    return picture;
  });
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, options.picture, 0.92),
  );
  canvas.width = canvas.height = 0; // gives its memory back at once
  if (!blob) {
    throw new Error('this browser cannot paint a picture this large');
  }
  return blob;
}

/** The Universal VTT file of a map: what the server knows about it, and its picture. */
export async function vttFile(
  document: VttDocument,
  picture: Blob,
  pixelsPerSquare: number,
): Promise<Blob> {
  const json = JSON.stringify({
    ...document,
    resolution: { ...document.resolution, pixels_per_grid: pixelsPerSquare },
  });
  // The picture is added as text of its own: a large one would not fit in a single string with the rest everywhere.
  return new Blob([json.slice(0, -1), ',"image":"', await base64(picture), '"}'], {
    type: 'application/json',
  });
}

async function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('the picture could not be read'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Loads a picture to paint, from this server; one the server is too busy to send is asked for again a few times
 * ({@link fetchPicture}).
 */
export async function loadPicture(url: string): Promise<Paintable> {
  const image = new Image();
  let objectUrl: string | undefined;
  try {
    objectUrl = URL.createObjectURL(await fetchPicture(url));
    image.src = objectUrl;
    await image.decode();
  } catch {
    throw new Error('a picture on the map could not be loaded');
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
  return image;
}
