import { fbm, warp } from './noise';
import {
  baseSpec,
  channels,
  flag,
  mixColors,
  numberSetting,
  ObjectGenerator,
  ObjectSpec,
  PX_PER_SQUARE,
  Settings,
  text,
} from './object-generator';

/**
 * Spell effects and the like, as round objects. Darkness is the board's own darkness object (see USAGE.md), a plain
 * dark disc without a picture; fog, smoke, poison gas and fire are see-through noise textures.
 */

interface Effect {
  name: string;
  label: string;
  /** The color of a cloud; fire has a ramp of its own. */
  color: string;
  /** Whether the PCs cannot see through it unless the GM says otherwise. */
  blocks: boolean;
}

export const EFFECTS: Record<string, Effect> = {
  darkness: { name: 'Darkness', label: 'Darkness', color: '#000000', blocks: false },
  fog: { name: 'Fog', label: 'Fog', color: '#d8dde3', blocks: true },
  smoke: { name: 'Smoke', label: 'Smoke', color: '#4a4a4f', blocks: true },
  poison: { name: 'Poison gas', label: 'Poison gas', color: '#8fbf3a', blocks: false },
  fire: { name: 'Fire', label: 'Fire', color: '#ff6a00', blocks: false },
};

/** The textures are worked out at most this many pixels across, then scaled up: they are soft anyway. */
export const TEXTURE_PIXELS = 400;

const effectOf = (settings: Settings) => text(settings, 'effect', 'darkness');
const isDarkness = (settings: Settings) => effectOf(settings) === 'darkness';
const hasTexture = (settings: Settings) => !isDarkness(settings) && effectOf(settings) !== 'fire';

export const EFFECT_GENERATOR: ObjectGenerator = {
  id: 'effect',
  label: 'Effects',
  fields: [
    {
      key: 'effect',
      label: 'Effect',
      type: 'select',
      options: Object.entries(EFFECTS).map(([value, e]) => ({ value, label: e.label })),
    },
    { key: 'size', label: 'Size (squares across)', type: 'number', min: 1, max: 30, step: 0.5 },
    {
      key: 'visionLimit',
      label: 'Vision inside (squares)',
      title: 'How far a PC sees into the darkness; 0 for nothing at all',
      type: 'number',
      min: 0,
      max: 10,
      step: 1,
      showIf: isDarkness,
    },
    {
      key: 'blocksVision',
      label: 'Blocks vision',
      title: 'With fog of war, the PCs cannot see past it',
      type: 'checkbox',
      showIf: hasTexture,
    },
  ],
  defaults: { effect: 'darkness', size: 4, visionLimit: 0, blocksVision: true },

  spec(settings: Settings): ObjectSpec {
    const key = effectOf(settings);
    const effect = EFFECTS[key] ?? EFFECTS['darkness'];
    const size = numberSetting(EFFECT_GENERATOR, 'size', settings);
    const darkness = key === 'darkness';
    return baseSpec({
      name: effect.name,
      width: size,
      height: size,
      round: true,
      color: effect.color,
      // Darkness as the board makes it: faint enough for the GM to see the map under it.
      opacity: darkness ? 0.6 : 1,
      blocksVision: hasTexture(settings) && flag(settings, 'blocksVision'),
      visionLimit: darkness
        ? Math.round(numberSetting(EFFECT_GENERATOR, 'visionLimit', settings))
        : null,
      image: !darkness,
    });
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const key = effectOf(settings);
    if (key === 'darkness') {
      return;
    }
    const full = numberSetting(EFFECT_GENERATOR, 'size', settings) * PX_PER_SQUARE;
    const pixels = Math.min(Math.round(full), TEXTURE_PIXELS);
    const image = ctx.createImageData(pixels, pixels);
    image.data.set(effectPixels(key, pixels, seed));
    ctx.putImageData(image, 0, 0);
    if (pixels < full) {
      // Scaled up onto the whole canvas, replacing the small copy in its corner.
      ctx.save();
      ctx.globalCompositeOperation = 'copy';
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(ctx.canvas, 0, 0, pixels, pixels, 0, 0, full, full);
      ctx.restore();
    }
  },
};

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** Fire from dark embers through orange flames to a yellow-white heart, by heat from 0 to 1. */
function fireColor(heat: number): [number, number, number] {
  const ramp = ['#3a0500', '#9a1a00', '#ff6a00', '#ffc23a', '#fff4c8'];
  const at = Math.max(0, Math.min(1, heat)) * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(at));
  return channels(mixColors(ramp[i], ramp[i + 1], at - i));
}

/**
 * The RGBA pixels, row by row, of an effect's texture {@code pixels} across: a disc whose edge is broken up by noise,
 * its body billowing (warped fractal noise). Outside the disc everything is see-through.
 */
export function effectPixels(effect: string, pixels: number, seed: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(pixels * pixels * 4);
  const color = channels((EFFECTS[effect] ?? EFFECTS['fog']).color);
  const fire = effect === 'fire';
  const billow = effect === 'smoke' ? 1.4 : 1;
  for (let py = 0; py < pixels; py++) {
    for (let px = 0; px < pixels; px++) {
      // u and v from -1 to 1 across the disc.
      const u = ((px + 0.5) / pixels) * 2 - 1;
      const v = ((py + 0.5) / pixels) * 2 - 1;
      const p = warp(u, v, 0.6, 0.25 * billow, seed);
      const n = fbm(p.x, p.y, 0.7, seed + 3, 5);
      const edge = 1 - Math.hypot(u, v) + n * 0.28;
      const body = smoothstep(0, 0.3, edge);
      const i = (py * pixels + px) * 4;
      if (fire) {
        const heat = body * (0.55 + n * 0.6) + smoothstep(0.35, 1, edge) * 0.4;
        const [r, g, b] = fireColor(heat);
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = Math.round(255 * body * smoothstep(0.05, 0.35, heat));
      } else {
        const density = body * (0.62 + 0.38 * smoothstep(-0.5, 0.6, n));
        const light = 1 + n * 0.18;
        data[i] = color[0] * light;
        data[i + 1] = color[1] * light;
        data[i + 2] = color[2] * light;
        data[i + 3] = Math.round(255 * density * 0.92);
      }
    }
  }
  return data;
}
