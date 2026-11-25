import { Container, Graphics, Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, floor, renderState } from '../../../testing/pixi-board';
import { Floor } from '../../core/models';
import { FloorLayer, textureKey } from './floor-layer';

describe('FloorLayer', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup() {
    const made = fakeBoard();
    const load = vi.fn((_url: string): Promise<Texture> => Promise.resolve(Texture.WHITE));
    made.board.loadFloorTexture = load as unknown as typeof made.board.loadFloorTexture;
    const release = vi.spyOn(made.board.textures, 'release');
    const layer = new FloorLayer(made.board);
    const show = (...floors: Floor[]) => {
      layer.sync(renderState({ floors }));
      return new Promise((resolve) => setTimeout(resolve)); // the textures have come
    };
    const shapes = () => layer.layer.children.map((c) => (c as Container).children[0] as Graphics);
    return { ...made, layer, load, release, show, shapes };
  }

  it('draws the floors bottom first, as solid as they are, and takes no presses', async () => {
    const { layer, show, shapes } = setup();
    await show(
      floor({ id: 'a' }),
      floor({ id: 'b', opacity: 0.5, points: [70, 70, 140, 70, 140, 140] }),
    );
    expect(layer.layer.eventMode).toBe('none');
    expect(shapes().map((s) => s.bounds.x)).toEqual([0, 70]);
    expect(layer.layer.children.map((c) => c.alpha)).toEqual([1, 0.5]);

    await show(floor({ id: 'b', points: [70, 70, 140, 70, 140, 140] }), floor({ id: 'a' }));
    expect(shapes().map((s) => s.bounds.x)).toEqual([70, 0]);
  });

  it('fills them with their texture, laid as the board has it, once it has come', async () => {
    const { layer, load, show, shapes, requestRender } = setup();
    const shown = show(floor({ id: 'a', imageId: 'planks', rotation: 90 }));
    const before = shapes()[0];
    expect(load).toHaveBeenCalledWith('/images/planks');
    await shown;

    expect(shapes()[0]).not.toBe(before);
    expect(requestRender).toHaveBeenCalled();
    const fill = (
      shapes()[0].context.instructions[0].data as {
        style: { texture: Texture; textureSpace: string; matrix: { a: number; b: number } };
      }
    ).style;
    expect(fill.texture).toBe(Texture.WHITE);
    expect(fill.textureSpace).toBe('global');
    expect(fill.matrix.a).toBeCloseTo(0);
    expect(fill.matrix.b).toBeGreaterThan(0);
    expect(layer.layer.children).toHaveLength(1);
  });

  it('draws again only what changed', async () => {
    const { show, shapes } = setup();
    const [a, b] = [floor({ id: 'a' }), floor({ id: 'b' })];
    await show(a, b);
    const [shapeA, shapeB] = shapes();
    await show(a, { ...b, rotation: 45 });
    expect(shapes()[0]).toBe(shapeA);
    expect(shapes()[1]).not.toBe(shapeB);
  });

  it('lets go of a texture with the floor that had it, and when the floor gets another', async () => {
    const { load, release, show } = setup();
    const a = floor({ id: 'a', imageId: 'planks' });
    await show(a);
    await show({ ...a, imageId: 'grass' });
    expect(release.mock.calls).toEqual([[textureKey('/images/planks')]]);
    expect(load.mock.calls).toEqual([['/images/planks'], ['/images/grass']]);
    await show();
    expect(release).toHaveBeenLastCalledWith(textureKey('/images/grass'));
  });

  it('does not draw a texture that comes after its floor has gone, or got another', async () => {
    const { layer, load, show, shapes } = setup();
    let late!: (texture: Texture) => void;
    load.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    const a = floor({ id: 'a', imageId: 'planks' });
    await show(a);
    await show({ ...a, imageId: 'grass' });
    const drawn = shapes()[0];
    late(Texture.EMPTY);
    await Promise.resolve();
    expect(shapes()[0]).toBe(drawn);

    load.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    await show(floor({ id: 'b' }));
    layer.destroy();
    late(Texture.EMPTY);
    await Promise.resolve(); // nothing is drawn on what is gone
  });

  it('keeps showing a floor whose texture does not load', async () => {
    const { load, show, shapes } = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    load.mockRejectedValueOnce(new Error('HTTP 404'));
    await show(floor({ id: 'a' }));
    expect(error).toHaveBeenCalled();
    expect(shapes()[0].bounds.width).toBe(140);
  });

  it('cuts a floor with a soft edge to a picture of it, but for while its corners are dragged', async () => {
    const { layer, show, shapes } = setup();
    vi.spyOn(Texture, 'from').mockReturnValue(new Texture());
    await show(floor({ id: 'a', softEdge: 1 }), floor({ id: 'b' }));
    expect(shapes().map((s) => !!s.mask)).toEqual([true, false]);

    layer.preview('a', [0, 0, 280, 0, 280, 280]);
    expect(shapes()[0].bounds.width).toBe(280);
    expect(shapes()[0].mask).toBeFalsy();
    layer.preview('a', null);
    expect(shapes()[0].bounds.width).toBe(140);
    expect(shapes()[0].mask).toBeTruthy();
    layer.preview('gone', null);
  });
});
