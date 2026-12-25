import { Sprite } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { renderState, wall } from '../../../testing/pixi-board';
import { recordingContext } from '../../../testing/recording-context';
import { Fog } from '../../core/models';
import { FogLayer } from './fog-layer';

/** Bits as the server sends them: little-endian, Base64. */
function bits(...bytes: number[]): string {
  return btoa(String.fromCharCode(...bytes));
}

/** Fog of four by two cells of 70 pixels from (70, 0): the first cell seen, the first three explored. */
const fog: Fog = {
  originX: 70,
  originY: 0,
  cellSize: 70,
  cols: 4,
  rows: 2,
  visible: bits(0b00000001),
  explored: bits(0b00000111),
};

describe('FogLayer', () => {
  it('draws nothing and knows nothing without fog of war', () => {
    const layer = new FogLayer();

    layer.sync(renderState({ fog: null }));

    expect(layer.picture).toBeNull();
    expect(layer.mask).toBeNull();
    expect(layer.layer.eventMode).toBe('none');
  });

  it('lays a picture of the cells over the fog’s part of the board, and says what is explored and seen', () => {
    const layer = new FogLayer();

    layer.sync(renderState({ fog }));

    const picture = layer.picture!;
    expect(picture).toBeInstanceOf(Sprite);
    expect(picture.position).toMatchObject({ x: 70, y: 0 });
    expect(picture.scale.x).toBe(2); // 35 pixels a cell
    expect(layer.mask!.isVisibleAt(100, 30)).toBe(true);
    expect(layer.mask!.isVisibleAt(180, 30)).toBe(false);
    expect(layer.mask!.isExploredAt(250, 30)).toBe(true);
    expect(layer.mask!.isExploredAt(320, 30)).toBe(false);
  });

  it('draws the fog anew only when it changed, and takes it away when it is switched off', () => {
    const layer = new FogLayer();
    layer.sync(renderState({ fog }));
    const first = layer.picture!;

    layer.sync(renderState({ fog }));
    expect(layer.picture).toBe(first);

    layer.sync(renderState({ fog: { ...fog, explored: bits(0b11111111) } }));
    expect(layer.picture).not.toBe(first);
    expect(first.destroyed).toBe(true);

    layer.sync(renderState({ fog: null }));
    expect(layer.picture).toBeNull();
    expect(layer.layer.children.filter((c) => !c.destroyed)).toHaveLength(0);
  });

  it('is at most 2048 pixels across on a large board', () => {
    const layer = new FogLayer();

    layer.sync(renderState({ fog: { ...fog, cols: 100, rows: 2 } }));

    expect(layer.picture!.scale.x).toBe(70 / 20);
    expect(layer.picture!.position).toMatchObject({ x: 70, y: 0 });
  });

  it('is clear where the PCs see, up to the walls they know, and never beyond them', () => {
    const put: ImageData[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      const { ctx } = recordingContext(1, 1);
      ctx.putImageData = (image: ImageData) => put.push(image);
      return ctx as never;
    });
    /** How dark the fog drawn last is over a board point, 0 to 255. */
    const at = (x: number, y: number) => {
      const image = put.at(-1)!;
      return image.data[(Math.floor(y / 2) * image.width + Math.floor((x - 70) / 2)) * 4 + 3];
    };
    const layer = new FogLayer();

    layer.sync(renderState({ fog, isGm: false }));
    expect(at(100, 30)).toBe(0);
    expect(at(138, 30), 'soft at the edge of what is seen').toBeGreaterThan(20);
    expect(at(142, 30)).toBeLessThan(130);

    const walls = [wall({ id: 'w', x1: 140, y1: 0, x2: 140, y2: 140 })];
    layer.sync(renderState({ fog, walls, isGm: false }));
    expect(at(137, 30), 'up to the wall').toBe(0);
    expect(at(143, 30), 'explored, but not seen now').toBe(153);
    vi.restoreAllMocks();
  });

  it('keeps its picture when a fog comes that looks the same, and makes it anew once it was gone', () => {
    const layer = new FogLayer();
    layer.sync(renderState({ fog }));
    const first = layer.picture;
    const same = { ...fog };
    layer.sync(renderState({ fog: same }));
    expect(layer.picture).toBe(first);
    expect(layer.mask!.fog).toBe(same);

    layer.sync(renderState({ fog: null }));
    layer.sync(renderState({ fog: same }));
    expect(layer.picture).not.toBeNull();
    expect(layer.picture).not.toBe(first);

    layer.destroy();
    expect(layer.picture).toBeNull();
  });

  it('draws nothing without a canvas, and the picture once there is one', () => {
    const layer = new FogLayer();
    const none = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    layer.sync(renderState({ fog }));
    expect(layer.picture).toBeNull();
    none.mockRestore();
    layer.sync(renderState({ fog: { ...fog } }));
    expect(layer.picture).not.toBeNull();
  });

  it('draws the fog anew when the walls it stops at change, and not for others', () => {
    const layer = new FogLayer();
    const walls = [wall({ id: 'w', x1: 140, y1: 0, x2: 140, y2: 140 })];
    layer.sync(
      renderState({
        fog,
        walls,
      }),
    );
    const first = layer.picture!;
    layer.sync(renderState({ fog: layer.mask!.fog, walls: [{ ...walls[0] }] }));
    expect(layer.picture).toBe(first);
    layer.sync(
      renderState({
        fog: layer.mask!.fog,
        walls: [...walls, wall({ id: 'd', kind: 'DOOR', doorOpen: true })],
      }),
    );
    expect(layer.picture).toBe(first);
    layer.sync(renderState({ fog: layer.mask!.fog, walls: [{ ...walls[0], x1: 210 }] }));
    expect(layer.picture).not.toBe(first);
  });
});
