import { canvasEncode, Encode, inSlices } from './background-renderer';
import { Material, materialById, MATERIALS, Rgb, SQUARE, TILE } from './materials';

/** How many squares a built-in floor texture covers before it repeats, as it was made. */
export const TILE_SQUARES = TILE / SQUARE;

/** What the built-in textures look like now; a change of the materials' tiles gives them a new version. */
const VERSION = 1;
/** Every tile is made from the same seed, so a floor looks the same in every campaign. */
const SEED = 1;

/** The textures that come with the app, for floors: every material. */
export const FLOOR_TEXTURES: readonly Material[] = MATERIALS;

/**
 * What a built-in texture's picture is known by in a campaign, so it is made and uploaded once: the material and the
 * version, so floors laid with an earlier look keep it.
 */
export function builtinKey(materialId: string): string {
  return `${materialId}@${VERSION}`;
}

/** The material of a built-in texture's key, of any version; null for what is none. */
export function builtinMaterial(key: string): Material | null {
  const id = key.split('@')[0];
  return FLOOR_TEXTURES.find((m) => m.id === id) ?? null;
}

/**
 * Renders rows of the material's tile into {@code data}, whose rows are {@code size} pixels of the tile's corner, every
 * {@code step}th pixel of it.
 */
export function renderTile(
  material: Material,
  data: Uint8ClampedArray,
  size: number,
  row: number,
  end: number,
  step = 1,
): void {
  const color: Rgb = [0, 0, 0];
  for (let y = row; y < end; y++) {
    let i = y * size * 4;
    for (let x = 0; x < size; x++) {
      material.pixel(x * step, y * step, SEED, color, TILE);
      data[i] = color[0];
      data[i + 1] = color[1];
      data[i + 2] = color[2];
      data[i + 3] = 255;
      i += 4;
    }
  }
}

/** Makes the picture of a built-in texture, which repeats seamlessly. */
export async function generateFloorTile(
  materialId: string,
  onProgress: (done: number) => void = () => undefined,
  encode: Encode = canvasEncode,
): Promise<File> {
  const material = materialById(materialId);
  const data = new Uint8ClampedArray(TILE * TILE * 4);
  await inSlices(TILE, (row, end) => renderTile(material, data, TILE, row, end), onProgress);
  const blob = await encode({ data, width: TILE, height: TILE });
  const extension = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return new File([blob], `${material.label}.${extension}`, { type: blob.type });
}

/** How many pixels of a tile its swatch shows: a square and a half. */
const SWATCH = 1.5 * SQUARE;

/** Draws a corner of the material's tile over a canvas, for choosing it; nothing where there is no canvas (tests). */
export function drawSwatch(canvas: HTMLCanvasElement, material: Material): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }
  const size = Math.min(canvas.width, canvas.height);
  const image = ctx.createImageData(size, size);
  renderTile(material, image.data, size, 0, size, Math.max(1, Math.round(SWATCH / size)));
  ctx.putImageData(image, 0, 0);
}
