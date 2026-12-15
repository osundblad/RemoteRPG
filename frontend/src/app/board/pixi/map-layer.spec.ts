import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { fakeBoard, floor, renderState } from '../../../testing/pixi-board';
import { hexGridEdges } from '../hex-grid';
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

  it('sketches the grid in pencil over the part in sight, in its color and strength, just over the grid', () => {
    const { map } = layer();
    const world = new Container();
    const over = new Container();
    world.addChild(map.grid, over);
    map.sync(renderState({ gridColor: '#204060', gridOpacity: 0.6 }));
    const area = { x: 140, y: 70, width: 350, height: 210 };

    // Two sheet pixels to a map pixel, as at the natural zoom on a screen of twice the resolution.
    const sketch = map.sketchGrid(area, 2);

    expect(world.children).toEqual([map.grid, sketch, over]);
    expect([sketch.x, sketch.y, sketch.scale.x]).toEqual([140, 70, 0.5]);
    expect([sketch.texture.width, sketch.texture.height]).toEqual([700, 420]);
    expect(sketch.alpha).toBeCloseTo(0.6);
    const bytes = (sketch.texture.source as unknown as { resource: Uint8Array }).resource;
    // Graphite on the square edges, in the grid's color: some pixels marked, most of the paper bare.
    let marked = 0;
    for (let k = 0; k < bytes.length; k += 4) {
      if (bytes[k + 3] > 0) {
        marked++;
      }
      // The color, where there is enough graphite for its bytes to tell it.
      if (bytes[k + 3] > 64) {
        expect(bytes[k + 2] / bytes[k + 3]).toBeCloseTo(0x60 / 255, 1);
      }
    }
    expect(marked).toBeGreaterThan(0.02 * 700 * 420);
    expect(marked).toBeLessThan(0.3 * 700 * 420);
    sketch.destroy({ texture: true, textureSource: true });
  });

  it('sketches the grid in pen when asked: dark ink wherever it marks, where the pencil is mostly faint', () => {
    const { map } = layer();
    new Container().addChild(map.grid);
    map.sync(renderState({ gridColor: '#000000' }));
    const area = { x: 0, y: 0, width: 350, height: 210 };
    /** The share of the marked pixels that are nearly black. */
    const darkShare = (sketch: Sprite) => {
      const bytes = (sketch.texture.source as unknown as { resource: Uint8Array }).resource;
      let marked = 0;
      let dark = 0;
      for (let k = 3; k < bytes.length; k += 4) {
        marked += bytes[k] > 0 ? 1 : 0;
        dark += bytes[k] > 0.85 * 255 ? 1 : 0;
      }
      sketch.destroy({ texture: true, textureSource: true });
      return dark / marked;
    };

    const pen = darkShare(map.sketchGrid(area, 2, [], null, 'pen'));
    const pencil = darkShare(map.sketchGrid(area, 2));

    expect(pen).toBeGreaterThan(0.4);
    expect(pencil).toBeLessThan(pen / 2);
  });

  it('keeps the pencil grid to the rooms when asked: inside the floors, nowhere else', () => {
    const { map } = layer();
    new Container().addChild(map.grid);
    map.sync(renderState({}));
    const area = { x: 0, y: 0, width: 350, height: 210 };
    const room = floor({ id: 'room', points: [0, 0, 140, 0, 140, 140, 0, 140] });

    const sketch = map.sketchGrid(area, 1, [], [room]);

    const bytes = (sketch.texture.source as unknown as { resource: Uint8Array }).resource;
    let inside = 0;
    let outside = 0;
    for (let y = 0; y < 210; y++) {
      for (let x = 0; x < 350; x++) {
        const alpha = bytes[(y * 350 + x) * 4 + 3];
        if (x < 140 && y < 140) {
          inside += alpha;
        } else {
          outside += alpha;
        }
      }
    }
    expect(inside).toBeGreaterThan(0);
    expect(outside).toBe(0);
    sketch.destroy({ texture: true, textureSource: true });
  });

  it('rubs the pencil grid out where a door or window is', () => {
    const { map } = layer();
    new Container().addChild(map.grid);
    map.sync(renderState({}));
    const area = { x: 0, y: 0, width: 350, height: 210 };
    // A door across the grid line x = 140, from y 20 to 120, 12 thick.
    const door = [134, 20, 146, 20, 146, 120, 134, 120];

    const sketch = map.sketchGrid(area, 1, [door]);

    const bytes = (sketch.texture.source as unknown as { resource: Uint8Array }).resource;
    const alpha = (x: number, y: number) => bytes[(y * 350 + x) * 4 + 3];
    let inside = 0;
    for (let y = 25; y < 115; y++) {
      for (let x = 135; x < 146; x++) {
        inside += alpha(x, y);
      }
    }
    expect(inside).toBe(0);
    // The same line below the door is still drawn.
    let below = 0;
    for (let y = 130; y < 200; y++) {
      for (let x = 136; x < 145; x++) {
        below += alpha(x, y);
      }
    }
    expect(below).toBeGreaterThan(0);
    sketch.destroy({ texture: true, textureSource: true });
  });

  it('draws the grid in the chosen color alone, one screen pixel wide at any zoom', () => {
    const { map, board } = layer();
    const strokes = () =>
      map.grid.context.instructions
        .filter((i) => i.action === 'stroke')
        .map((i) => {
          const { width, color, alpha } = (
            i.data as { style: { width: number; color: number; alpha: number } }
          ).style;
          return { width, color, alpha };
        });

    // A grid darker than the ground: no light edge around its lines.
    map.sync(renderState({ gridColor: '#202020' }));
    expect(strokes()).toEqual([{ width: 1, color: 0x202020, alpha: 0.7 }]);

    board.view.applyView(700, 525, 2);
    map.drawGrid();
    expect(strokes()).toEqual([{ width: 0.5, color: 0x202020, alpha: 0.7 }]);

    map.sync(renderState({ gridColor: '#ffffff' }));
    expect(strokes()).toEqual([{ width: 0.5, color: 0xffffff, alpha: 0.7 }]);
  });

  it('draws hexes when the map has them, each side once, in the same strokes as squares', () => {
    const { map, board } = layer();
    const moves = () => map.grid.context.instructions.filter((i) => i.action === 'stroke').length;
    map.sync(renderState({ gridShape: 'HEX_FLAT' }));
    const sides = hexGridEdges('HEX_FLAT', board.view.board).length;
    const drawn = (map.grid.context.instructions[0]?.data as { path: { instructions: unknown[] } })
      .path.instructions.length;
    // A move and a line for each side.
    expect(drawn).toBe(2 * sides);
    expect(moves()).toBe(1);

    map.sync(renderState({ gridShape: 'SQUARES' }));
    const squares = (
      map.grid.context.instructions[0]?.data as { path: { instructions: unknown[] } }
    ).path.instructions.length;
    expect(squares).toBe(2 * (21 + 16));
  });

  it('fades the grid out as the squares get small on the screen', () => {
    const { map, board } = layer();
    map.sync(renderState({ gridOpacity: 1 }));
    expect(map.grid.alpha).toBe(1);

    board.view.applyView(700, 525, 0.1); // squares of 7 pixels
    map.drawGrid();
    expect(map.grid.alpha).toBeCloseTo(1 / 26);
  });

  it('paints the board in its color, and the window around it the same', () => {
    const { map, board } = layer();

    map.sync(renderState({ backgroundColor: '#336699' }));

    expect(board.app.renderer.background.color).toBe(0x336699);
    expect(map.backdrop.bounds).toMatchObject({ x: 0, y: 0, width: 1400, height: 1050 });
    expect(map.ground.mask).toBe(map.mapMask);
    expect(map.ground.children).toEqual([map.picture]);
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
    const release = vi.spyOn(board.textures, 'release');
    vi.spyOn(board, 'loadTexture').mockResolvedValue(picture(100, 100));

    map.sync(renderState({ mapUrl: '/maps/a.png' }));
    await loaded();
    map.sync(renderState({ mapUrl: '/maps/b.png' }));
    map.sync(renderState({ mapUrl: '/maps/c.png' })); // b is still loading
    await loaded();

    expect(release).toHaveBeenCalledWith('/maps/a.png');
    expect(release).toHaveBeenCalledWith('/maps/b.png');
    expect(release).not.toHaveBeenCalledWith('/maps/c.png');
  });

  describe('with the pictures loaded through the board’s texture cache, as on the board', () => {
    /** A map layer whose pictures load as the board loads them, each a texture that tells when it is freed. */
    function cached() {
      const made = layer();
      const textures = new Map<string, Texture>();
      vi.spyOn(made.board, 'loadTexture').mockImplementation((url) =>
        made.board.textures.get(url, async () => {
          const texture = picture(100, 100);
          vi.spyOn(texture, 'destroy');
          textures.set(url, texture);
          return { texture };
        }),
      );
      return { ...made, textures };
    }

    it('keeps a map picture that an object also shows when the map shows another', async () => {
      const { map, board, textures } = cached();
      map.sync(renderState({ mapUrl: '/images/statue' }));
      await board.loadTexture('/images/statue'); // an object on the map with the same picture, as the objects load it
      await loaded();

      map.sync(renderState({ mapUrl: '/maps/b.png' }));
      await loaded();

      expect(textures.get('/images/statue')!.destroy).not.toHaveBeenCalled();
    });

    it('still frees a map picture nothing else shows, also after leaving the map and coming back while loading', async () => {
      const { map, textures } = cached();
      map.sync(renderState({ mapUrl: '/maps/a.png' }));
      await loaded();
      map.sync(renderState({ mapUrl: '/maps/b.png' }));
      map.sync(renderState({ mapUrl: '/maps/a.png' })); // back before b has loaded
      await loaded();
      expect(textures.get('/maps/b.png')!.destroy).toHaveBeenCalled();
      expect(textures.get('/maps/a.png')!.destroy).not.toHaveBeenCalled();

      map.sync(renderState({ mapUrl: '/maps/c.png' }));
      await loaded();

      expect(textures.get('/maps/a.png')!.destroy).toHaveBeenCalled();
      expect(textures.get('/maps/c.png')!.destroy).not.toHaveBeenCalled();
    });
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
