import { Container, Sprite, Texture } from 'pixi.js';
import type { Glow } from '../../core/models';
import { decodePolygon, decodeSights } from '../fog-mask';
import { parseColor } from '../geometry';
import type { RenderState } from './board-api';
import { clipToCircle, tracePolygon } from './sight-paths';

/** Longest side, in texture pixels, of the light's picture: light is soft, so a smaller one than the fog's will do. */
const MAX_LIGHT_TEXTURE = 2048;

/** The same of the darkness over the pictures over the tokens. */
const MAX_SHADE_TEXTURE = 1024;

/** How what the PCs see without light looks at the least: dim. */
const DARK_SIGHT_COLOR = '#646a78';

/** How much of the darkness the game master sees: they must find their way on a pitch dark map. */
const GM_DARKNESS = 0.5;

/**
 * The light of a dark map: a picture of how light it is everywhere, multiplied with what lies beneath it. White leaves
 * that as it is, the ambient light darkens it, and each lamp lights it up in its color as far as it shines. What players
 * may see at all is the fog's matter, not this.
 */
export class LightLayer {
  readonly layer = new Container();
  private sprite: Sprite | null = null;
  private shadeSprite: Sprite | null = null;
  /** What the picture shown was made of. */
  private shown: LightScene | null = null;

  constructor() {
    this.layer.eventMode = 'none';
  }

  /** The light's picture over the board; null when the map is not dark. */
  get picture(): Sprite | null {
    return this.sprite;
  }

  /**
   * The darkness over the board, to cut the darkness over the pictures over the tokens from: black, as see-through as it
   * is light, since a picture cannot be multiplied where it is cut to a shape. Never on the board itself.
   */
  get shade(): Sprite | null {
    return this.shadeSprite;
  }

  sync(state: RenderState): void {
    const scene = state.dark && !state.bakedLighting ? sceneOf(state) : null;
    if (sameScene(scene, this.shown)) {
      return;
    }
    this.shown = scene;
    this.destroy();
    if (!scene) {
      return;
    }
    this.sprite = picture(scene, MAX_LIGHT_TEXTURE, paintLight);
    if (this.sprite) {
      this.sprite.blendMode = 'multiply';
      this.layer.addChild(this.sprite);
    }
    if (scene.roofs) {
      this.shadeSprite = picture(scene, MAX_SHADE_TEXTURE, paintShade);
    }
  }

  /** Frees the light's picture, as the board is destroyed (destroying the app leaves textures alone). */
  destroy(): void {
    this.sprite?.destroy({ texture: true, textureSource: true });
    this.sprite = null;
    this.shadeSprite?.destroy({ texture: true, textureSource: true });
    this.shadeSprite = null;
  }
}

/** The scene painted on a picture over the board, at most {@code most} texture pixels across; null without a canvas. */
function picture(
  scene: LightScene,
  most: number,
  paint: (ctx: CanvasRenderingContext2D, scene: LightScene, scale: number) => void,
): Sprite | null {
  const scale = Math.min(1, most / Math.max(scene.width, scene.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(scene.width * scale);
  canvas.height = Math.ceil(scene.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  paint(ctx, scene, scale);
  const texture = Texture.from(canvas, true); // not kept in Pixi's global cache
  texture.source.scaleMode = 'linear';
  const sprite = new Sprite(texture);
  sprite.scale.set(1 / scale);
  sprite.position.set(scene.originX, scene.originY);
  return sprite;
}

/** What the light's picture is made of. */
export interface LightScene {
  originX: number;
  originY: number;
  width: number;
  height: number;
  /** As #rrggbb: what it looks like where nothing shines. */
  ambient: string;
  glows: readonly Glow[];
  /** What the PCs see without light, as {@link Fog.sight}, shown dim rather than dark. */
  sight: string;
  /** Whether there are pictures over the tokens, which need a {@link LightLayer.shade}. */
  roofs: boolean;
}

function sceneOf(state: RenderState): LightScene {
  return {
    originX: state.originX,
    originY: state.originY,
    width: state.worldWidth,
    height: state.worldHeight,
    ambient: state.isGm ? lightened(state.ambientLight, 1 - GM_DARKNESS) : state.ambientLight,
    glows: state.glows,
    // The game master sees in the dark anyway.
    sight: state.isGm ? '' : (state.fog?.sight ?? ''),
    roofs: state.objects.some((o) => o.overheadImageId),
  };
}

function sameScene(a: LightScene | null, b: LightScene | null): boolean {
  return (
    a === b ||
    (!!a && !!b && (Object.keys(a) as (keyof LightScene)[]).every((key) => a[key] === b[key]))
  );
}

/** The color, {@code part} of the way (0 to 1) to white. */
export function lightened(color: string, part: number): string {
  const { color: rgb } = parseColor(color);
  const channel = (shift: number) => {
    const value = (rgb >> shift) & 0xff;
    return Math.round(value + (255 - value) * part)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

/** Paints how light it is: the ambient light, and each lamp's on top, fading out to where it ends. */
export function paintLight(ctx: CanvasRenderingContext2D, scene: LightScene, scale: number): void {
  ctx.scale(scale, scale);
  ctx.translate(-scene.originX, -scene.originY);
  ctx.fillStyle = scene.ambient;
  ctx.fillRect(scene.originX, scene.originY, scene.width, scene.height);
  ctx.globalCompositeOperation = 'lighten'; // so it is never darker than it was
  ctx.fillStyle = DARK_SIGHT_COLOR;
  fillSights(ctx, scene);
  // Two lights on the same spot add up, but never to more than full light.
  ctx.globalCompositeOperation = 'screen';
  paintGlows(ctx, scene, (glow) => glow.color);
}

/** Paints how dark it is: black, as see-through as the ambient light is bright, and more so where a lamp shines. */
export function paintShade(ctx: CanvasRenderingContext2D, scene: LightScene, scale: number): void {
  ctx.scale(scale, scale);
  ctx.translate(-scene.originX, -scene.originY);
  ctx.fillStyle = withAlpha('#000000', 1 - brightest(scene.ambient));
  ctx.fillRect(scene.originX, scene.originY, scene.width, scene.height);
  ctx.globalCompositeOperation = 'destination-out';
  const dark = 1 - brightest(scene.ambient);
  const dim = 1 - brightest(DARK_SIGHT_COLOR);
  if (dark > dim) {
    ctx.fillStyle = withAlpha('#ffffff', 1 - dim / dark);
    fillSights(ctx, scene);
  }
  paintGlows(ctx, scene, () => '#ffffff');
}

/** Fills what the PCs see without light: each field of vision, within its circle. */
function fillSights(ctx: CanvasRenderingContext2D, scene: LightScene): void {
  for (const sight of decodeSights(scene.sight)) {
    ctx.save();
    clipToCircle(ctx, sight);
    tracePolygon(ctx, sight.polygon);
    ctx.fill();
    ctx.restore();
  }
}

/** Paints each lamp as far as it shines, fading out, in the color given. */
function paintGlows(
  ctx: CanvasRenderingContext2D,
  scene: LightScene,
  color: (glow: Glow) => string,
): void {
  for (const glow of scene.glows) {
    ctx.save();
    tracePolygon(ctx, decodePolygon(glow.polygon));
    ctx.clip();
    const fade = ctx.createRadialGradient(glow.x, glow.y, 0, glow.x, glow.y, glow.radius);
    for (const [at, strength] of FADE) {
      fade.addColorStop(at, withAlpha(color(glow), strength * glow.intensity));
    }
    ctx.fillStyle = fade;
    ctx.fillRect(glow.x - glow.radius, glow.y - glow.radius, 2 * glow.radius, 2 * glow.radius);
    ctx.restore();
  }
}

/** How strong a light is at each part of its way out: bright well around it, then falling off to nothing. */
const FADE: readonly (readonly [number, number])[] = [
  [0, 1],
  [0.4, 0.85],
  [0.7, 0.5],
  [0.9, 0.18],
  [1, 0],
];

/** How bright a color is at its brightest channel, from 0 to 1. */
function brightest(color: string): number {
  const { color: rgb } = parseColor(color);
  return Math.max(rgb >> 16, (rgb >> 8) & 0xff, rgb & 0xff) / 255;
}

function withAlpha(color: string, alpha: number): string {
  return (
    color +
    Math.round(alpha * 255)
      .toString(16)
      .padStart(2, '0')
  );
}
