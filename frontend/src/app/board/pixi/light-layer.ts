import { Container, Sprite, Texture } from 'pixi.js';
import type { Fog, Glow, Wall } from '../../core/models';
import { blocksView } from '../../core/walls';
import { colorNumber, parseColor, withAlphaByte } from '../color';
import type { RenderState } from './board-api';
import { canvasOf, FogPainter, sameWalls } from './fog-edges';
import { cellAlphas } from './fog-pixels';
import { GlowPictures, Placed } from './glow-pictures';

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
  /** Makes the pictures of what the PCs see, each from the one before. */
  private readonly painter = new FogPainter();
  /** The last of them, for as long as they see the same. */
  private seenCells: HTMLCanvasElement | null = null;
  private readonly lit = new GlowPictures();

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
    this.freePictures();
    if (!scene) {
      this.forget();
      return;
    }
    const cells: LitCells = {
      seen: scene.fog ? this.seen(scene.fog, scene.walls) : null,
      lit: (glow) => this.lit.of(glow),
    };
    this.lit.begin(scene.walls);
    this.sprite = picture(scene, cells, MAX_LIGHT_TEXTURE, paintLight);
    if (this.sprite) {
      this.sprite.blendMode = 'multiply';
      this.layer.addChild(this.sprite);
    }
    if (scene.roofs) {
      this.shadeSprite = picture(scene, cells, MAX_SHADE_TEXTURE, paintShade);
    }
    this.lit.end();
  }

  /** The cells the PCs see without light, in the color of what they see so, soft but stopping at the walls. */
  private seen(fog: Fog, walls: readonly Wall[]): Placed | null {
    const alphas = cellAlphas(dimCells(fog), fog.cols * fog.rows);
    const color = colorNumber(DARK_SIGHT_COLOR);
    const { picture, changed } = this.painter.paint(fog, alphas, color, walls);
    const canvas = changed || !this.seenCells ? canvasOf(picture) : this.seenCells;
    this.seenCells = canvas;
    return (
      canvas && {
        canvas,
        left: fog.originX,
        top: fog.originY,
        width: fog.cols * fog.cellSize,
        height: fog.rows * fog.cellSize,
      }
    );
  }

  /** Frees the light's picture, as the board is destroyed (destroying the app leaves textures alone). */
  destroy(): void {
    this.freePictures();
    this.forget();
  }

  /** Lets go of what is kept to make the next picture from. */
  private forget(): void {
    this.painter.forget();
    this.seenCells = null;
    this.lit.forget();
  }

  private freePictures(): void {
    this.sprite?.destroy({ texture: true, textureSource: true });
    this.sprite = null;
    this.shadeSprite?.destroy({ texture: true, textureSource: true });
    this.shadeSprite = null;
  }
}

/** The scene painted on a picture over the board, at most {@code most} texture pixels across; null without a canvas. */
function picture(
  scene: LightScene,
  cells: LitCells,
  most: number,
  paint: (ctx: CanvasRenderingContext2D, scene: LightScene, cells: LitCells, scale: number) => void,
): Sprite | null {
  const scale = Math.min(1, most / Math.max(scene.width, scene.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(scene.width * scale);
  canvas.height = Math.ceil(scene.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  paint(ctx, scene, cells, scale);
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
  /** The fog that says what the PCs see without light, shown dim rather than dark; null when that is nothing. */
  fog: Fog | null;
  /** The walls the light stops at. */
  walls: readonly Wall[];
  /** Whether there are pictures over the tokens, which need a {@link LightLayer.shade}. */
  roofs: boolean;
}

/** Pictures of the cells that are seen and lit. */
export interface LitCells {
  /** What the PCs see without light; null when that is nothing. */
  seen: Placed | null;
  /** What a lamp lights; null when it cannot be drawn. */
  lit(glow: Glow): Placed | null;
}

/** The cells the PCs see without light, bits as {@link Fog.visible}: all they see where the fog does not say. */
function dimCells(fog: Fog): string {
  return fog.dim ?? fog.visible;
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
    fog: !state.isGm && state.fog && dimCells(state.fog) ? state.fog : null,
    walls: state.walls.filter(blocksView),
    roofs: state.objects.some((o) => o.overheadImageId),
  };
}

function sameScene(a: LightScene | null, b: LightScene | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      sameWalls(a.walls, b.walls) &&
      sameDim(a.fog, b.fog) &&
      (Object.keys(a) as (keyof LightScene)[]).every(
        (key) => key === 'walls' || key === 'fog' || a[key] === b[key],
      ))
  );
}

/** Whether the PCs see the same cells without light. */
function sameDim(a: Fog | null, b: Fog | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      dimCells(a) === dimCells(b) &&
      (['originX', 'originY', 'cellSize', 'cols', 'rows'] as const).every((k) => a[k] === b[k]))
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
export function paintLight(
  ctx: CanvasRenderingContext2D,
  scene: LightScene,
  cells: LitCells,
  scale: number,
): void {
  ctx.scale(scale, scale);
  ctx.translate(-scene.originX, -scene.originY);
  ctx.fillStyle = scene.ambient;
  ctx.fillRect(scene.originX, scene.originY, scene.width, scene.height);
  ctx.globalCompositeOperation = 'lighten'; // so it is never darker than it was
  drawDarkSight(ctx, cells);
  // Two lights on the same spot add up, but never to more than full light.
  ctx.globalCompositeOperation = 'screen';
  drawGlows(ctx, scene, cells, (glow) => glow.color);
}

/** Paints how dark it is: black, as see-through as the ambient light is bright, and more so where a lamp shines. */
export function paintShade(
  ctx: CanvasRenderingContext2D,
  scene: LightScene,
  cells: LitCells,
  scale: number,
): void {
  ctx.scale(scale, scale);
  ctx.translate(-scene.originX, -scene.originY);
  ctx.fillStyle = withAlphaByte('#000000', 1 - brightest(scene.ambient));
  ctx.fillRect(scene.originX, scene.originY, scene.width, scene.height);
  ctx.globalCompositeOperation = 'destination-out';
  const dark = 1 - brightest(scene.ambient);
  const dim = 1 - brightest(DARK_SIGHT_COLOR);
  if (dark > dim) {
    ctx.globalAlpha = 1 - dim / dark;
    drawDarkSight(ctx, cells);
    ctx.globalAlpha = 1;
  }
  drawGlows(ctx, scene, cells, () => '#ffffff');
}

/** Draws what the PCs see without light. */
function drawDarkSight(ctx: CanvasRenderingContext2D, { seen }: LitCells): void {
  if (seen) {
    ctx.drawImage(seen.canvas, seen.left, seen.top, seen.width, seen.height);
  }
}

/** Draws each lamp's light in the color given on the cells it lights, fading out to where it ends. */
function drawGlows(
  ctx: CanvasRenderingContext2D,
  scene: LightScene,
  cells: LitCells,
  color: (glow: Glow) => string,
): void {
  for (const glow of scene.glows) {
    const lit = cells.lit(glow);
    const light = lit && shining(glow, lit, color(glow));
    if (light) {
      ctx.drawImage(light, lit.left, lit.top, lit.width, lit.height);
    }
  }
}

/** The lamp's light on a canvas as large as the picture of the cells it lights; null without one. */
function shining(glow: Glow, lit: Placed, color: string): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = lit.canvas.width;
  canvas.height = lit.canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  ctx.drawImage(lit.canvas, 0, 0);
  ctx.globalCompositeOperation = 'source-in'; // only where it is lit
  ctx.scale(canvas.width / lit.width, canvas.height / lit.height);
  ctx.translate(-lit.left, -lit.top);
  const fade = ctx.createRadialGradient(glow.x, glow.y, 0, glow.x, glow.y, glow.radius);
  for (const [at, strength] of FADE) {
    fade.addColorStop(at, withAlphaByte(color, strength * glow.intensity));
  }
  ctx.fillStyle = fade;
  ctx.fillRect(lit.left, lit.top, lit.width, lit.height);
  return canvas;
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
