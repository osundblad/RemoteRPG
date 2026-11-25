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

/** The fields of vision as the server sends them: x, y, radius and the polygon's corners, as 32-bit floats. */
function sights(values: number[]): string {
  const view = new DataView(new ArrayBuffer(values.length * 4));
  values.forEach((value, i) => view.setFloat32(i * 4, value));
  return btoa(String.fromCharCode(...new Uint8Array(view.buffer)));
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
  sight: '',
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
    expect(picture.scale.x).toBe(70);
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

  it('cuts the PCs’ fields of vision out of a picture at board size, at most 2048 pixels across', () => {
    const layer = new FogLayer();
    const wide: Fog = {
      ...fog,
      cols: 64,
      rows: 2,
      sight: sights([105, 35, 70, 3, 70, 0, 140, 0, 140, 70]),
    };

    layer.sync(renderState({ fog: wide }));

    const picture = layer.picture!;
    const scale = 2048 / (64 * 70); // the board is 4480 pixels wide
    expect(picture.scale.x).toBeCloseTo(1 / scale);
    expect(picture.position).toMatchObject({ x: 70, y: 0 });
  });

  it('lets the PCs see on a dark map what is lit: the visible cells, within their fields of vision', () => {
    const contexts: { size: string; calls: { name: string; args: unknown[] }[] }[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const { ctx, calls } = recordingContext(1, 1);
      const size = `${this.width}x${this.height}`;
      contexts.push({ size, calls });
      return ctx as never;
    });
    const layer = new FogLayer();
    const field = sights([105, 35, 70, 3, 70, 0, 140, 0, 140, 70]);

    layer.sync(renderState({ fog: { ...fog, litSight: field } }));

    const board = contexts.find((c) => c.size === '280x140')!.calls;
    expect(board.filter((c) => c.name === 'drawImage')).toHaveLength(2); // the fog, and what is lit
    expect(board.filter((c) => c.name === 'clip')).toHaveLength(2); // to the circle, and the polygon

    // Nothing lit at all: the fog has no hole, but it is not drawn as one from before there were fields of vision.
    contexts.length = 0;
    layer.sync(renderState({ fog: { ...fog, litSight: '' } }));
    // The cells, the fog at board size, and the cells blended softly (but not across walls) drawn on it.
    expect(contexts.map((c) => c.size)).toEqual(['4x2', '280x140', '140x70']);
    vi.restoreAllMocks();
  });

  it('draws the fog anew when the walls it stops at change, and not for others', () => {
    const layer = new FogLayer();
    const walls = [wall({ id: 'w', x1: 140, y1: 0, x2: 140, y2: 140 })];
    layer.sync(
      renderState({
        fog: { ...fog, sight: sights([105, 35, 70, 3, 70, 0, 140, 0, 140, 70]) },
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
    layer.sync(renderState({ fog: layer.mask!.fog, walls: [{ ...walls[0], x2: 210 }] }));
    expect(layer.picture).not.toBe(first);
  });
});
