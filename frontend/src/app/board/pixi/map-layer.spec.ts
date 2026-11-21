import { Sprite, Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { fakeBoard, renderState } from '../../../testing/pixi-board';
import { MapLayer } from './map-layer';

/** A map layer on the board of the tests, the view at its natural size. */
function layer() {
  const made = fakeBoard();
  made.board.view.setBoard(0, 0, 1400, 1050);
  made.board.view.applyView(700, 525, 1);
  return { ...made, map: new MapLayer(made.board) };
}

/** A picture of this size, as it would load: a canvas of that size, as Pixi takes pictures from canvases too. */
function picture(width: number, height: number): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return Texture.from(canvas, true);
}

/** Lets the pictures being loaded arrive. */
const loaded = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('MapLayer', () => {
  it('shows the grid or not, as strong as chosen, and the picture where and as large as chosen', () => {
    const { map } = layer();

    map.sync(
      renderState({
        showGrid: false,
        gridOpacity: 0.4,
        imageScale: 2,
        imageOffsetX: 35,
        imageOffsetY: -70,
      }),
    );

    expect(map.grid.visible).toBe(false);
    expect(map.grid.alpha).toBeCloseTo(0.4);
    expect(map.picture.scale.x).toBe(2);
    expect(map.picture.position).toMatchObject({ x: 35, y: -70 });
  });

  it('fades the grid out as the squares get small on the screen', () => {
    const { map, board } = layer();
    map.sync(renderState({ gridOpacity: 1 }));
    expect(map.grid.alpha).toBe(1);

    board.view.applyView(700, 525, 0.1); // squares of 7 pixels
    map.drawGrid();
    expect(map.grid.alpha).toBeCloseTo(1 / 26);
  });

  it('paints the board in its colour, and the window around it the same', () => {
    const { map, board } = layer();

    map.sync(renderState({ backgroundColor: '#336699' }));

    expect(board.app.renderer.background.color).toBe(0x336699);
    expect(map.backdrop.bounds).toMatchObject({ x: 0, y: 0, width: 1400, height: 1050 });
    expect(map.picture.mask).toBe(map.mapMask);
  });

  it('shows the map picture once it has loaded, and says how large it is', async () => {
    const { map, board, callbacks } = layer();
    vi.spyOn(board, 'loadTexture').mockResolvedValue(picture(2000, 1500));

    map.sync(renderState({ mapUrl: '/maps/cave.png' }));
    expect(callbacks.pictureChanged).toHaveBeenCalledWith(null); // until it has loaded
    expect(map.pictureSize()).toBeNull();
    await loaded();

    expect(map.picture.children[0]).toBeInstanceOf(Sprite);
    expect(map.pictureSize()).toEqual({ width: 2000, height: 1500 });
    expect(callbacks.pictureChanged).toHaveBeenLastCalledWith({ width: 2000, height: 1500 });
  });

  it('lets go of a picture another one replaces, and of one that loaded after another was chosen', async () => {
    const { map, board } = layer();
    const forget = vi.spyOn(board.textures, 'forget');
    vi.spyOn(board, 'loadTexture').mockResolvedValue(picture(100, 100));

    map.sync(renderState({ mapUrl: '/maps/a.png' }));
    await loaded();
    map.sync(renderState({ mapUrl: '/maps/b.png' }));
    map.sync(renderState({ mapUrl: '/maps/c.png' })); // b is still loading
    await loaded();

    expect(forget).toHaveBeenCalledWith('/maps/a.png');
    expect(forget).toHaveBeenCalledWith('/maps/b.png');
    expect(forget).not.toHaveBeenCalledWith('/maps/c.png');
  });

  it('takes the picture away when the map has none, and shows none once destroyed', async () => {
    const { map, board, callbacks } = layer();
    vi.spyOn(board, 'loadTexture').mockResolvedValue(picture(100, 100));
    map.sync(renderState({ mapUrl: '/maps/a.png' }));
    await loaded();

    map.sync(renderState({ mapUrl: null }));
    expect(map.picture.children).toHaveLength(0);
    expect(callbacks.pictureChanged).toHaveBeenLastCalledWith(null);

    map.destroy();
    map.sync(renderState({ mapUrl: '/maps/b.png' }));
    await loaded();
    expect(map.picture.children).toHaveLength(0);
  });
});
