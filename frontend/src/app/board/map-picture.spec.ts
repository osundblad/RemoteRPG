import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapExportOptions, MapObject, MapState, Stroke, VttDocument } from '../core/models';
import { floor } from '../../testing/pixi-board';
import { recordingContext } from '../../testing/recording-context';
import {
  loadPicture,
  mapPicture,
  Paintable,
  paintMap,
  pictureResolutions,
  vttFile,
} from './map-picture';

describe('a map as a picture', () => {
  const object = (id: string, fields: Partial<MapObject> = {}) =>
    ({
      id,
      imageId: id,
      overheadImageId: null,
      color: '#808080',
      x: 140,
      y: 70,
      width: 2,
      height: 1,
      rotation: 0,
      revealed: true,
      visionLimit: null,
      opacity: 1,
      round: false,
      stackOrder: 1,
      ...fields,
    }) as MapObject;
  const map = (fields: Partial<MapState> = {}) =>
    ({
      id: 'm1',
      originX: -70,
      originY: 0,
      worldWidth: 700,
      worldHeight: 455,
      backgroundColor: '#112233',
      mapImageId: null,
      imageScale: 0.5,
      imageOffsetX: 10,
      imageOffsetY: 20,
      objects: [],
      strokes: [],
      ...fields,
    }) as unknown as MapState;
  const options = (fields: Partial<MapExportOptions> = {}): MapExportOptions => ({
    format: 'vtt',
    npcs: false,
    pcs: false,
    hidden: false,
    roofs: false,
    drawings: false,
    pixelsPerSquare: 140,
    picture: 'image/png',
    ...fields,
  });
  const load = vi.fn(
    async (id: string) => ({ id, width: 200, height: 100 }) as unknown as Paintable,
  );

  async function paint(m: MapState, o: Partial<MapExportOptions> = {}) {
    const recorded = recordingContext(1, 1);
    await paintMap(recorded.ctx, m, options(o), load);
    const of = (name: string) => recorded.calls.filter((c) => c.name === name).map((c) => c.args);
    const painted = of('drawImage').map(([picture]) => (picture as { id: string }).id);
    return { of, painted };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    load.mockClear();
  });

  it('is the board in whole squares, in its color, with the picture where the board has it', async () => {
    const { of, painted } = await paint(map({ mapImageId: 'floor' }));

    expect(of('scale')).toEqual([[2, 2]]);
    expect(of('translate')).toEqual([[70, -0]]);
    expect(of('set fillStyle')).toEqual([['#112233']]);
    expect(of('fillRect')).toEqual([[-70, 0, 700, 490]]);
    expect(painted).toEqual(['floor']);
    expect(of('drawImage')[0].slice(1)).toEqual([10, 20, 100, 50]);
  });

  it('has the floors on the picture, under the drawings, their texture laid as on the board', async () => {
    vi.stubGlobal(
      'DOMMatrix',
      class {
        constructor(readonly values: number[]) {}
      },
    );
    const transforms: unknown[] = [];
    const recorded = recordingContext(1, 1);
    const pattern = { setTransform: (m: { values: number[] }) => transforms.push(m.values) };
    (recorded.ctx as unknown as { createPattern: unknown }).createPattern = (
      picture: { id: string },
      repeat: string,
    ) => (recorded.calls.push({ name: 'createPattern', args: [picture.id, repeat] }), pattern);
    const floors = [
      floor({
        id: 'f',
        imageId: 'planks',
        tileSquares: 2,
        opacity: 0.5,
        points: [0, 0, 70, 0, 70, 70],
      }),
    ];
    const line = { points: [0, 0, 9, 9], color: '#000000', width: 2 } as Stroke;
    await paintMap(
      recorded.ctx,
      map({ mapImageId: 'ground', floors, strokes: [line] }),
      options({ drawings: true }),
      load,
    );

    expect(recorded.calls.find((c) => c.name === 'createPattern')?.args).toEqual([
      'planks',
      'repeat',
    ]);
    // 200 pixels across cover two squares, 140 board pixels.
    expect(transforms).toEqual([[0.7, 0, -0, 0.7, 0, 0]]);
    expect(recorded.calls.filter((c) => c.name === 'set globalAlpha')[0].args).toEqual([0.5]);
    const at = (name: string) => recorded.calls.findIndex((c) => c.name === name);
    expect(at('drawImage')).toBeLessThan(at('createPattern'));
    expect(at('createPattern')).toBeLessThan(at('stroke'));
    vi.unstubAllGlobals();
  });

  it('has the objects from the bottom up, turned and as solid as they are', async () => {
    const { of, painted } = await paint(
      map({
        objects: [
          object('top', { stackOrder: 9, rotation: 180, opacity: 0.5 }),
          object('bottom', { stackOrder: 2 }),
        ],
      }),
    );

    expect(painted).toEqual(['bottom', 'top']);
    expect(of('drawImage')[1].slice(1)).toEqual([-70, -35, 140, 70]);
    expect(of('rotate')).toEqual([[0], [Math.PI]]);
    expect(of('set globalAlpha')).toEqual([[1], [0.5]]);
  });

  it('cuts a round object from the middle of its picture, and paints one without a picture in its color', async () => {
    const { of } = await paint(
      map({
        objects: [
          object('well', { round: true }),
          object('pillar', { imageId: null, color: '#aa3300' }),
        ],
      }),
    );

    expect(of('clip')).toHaveLength(1);
    expect(of('arc')[0].slice(0, 3)).toEqual([0, 0, 70]);
    expect(of('drawImage')[0].slice(1)).toEqual([-140, -70, 280, 140]);
    expect(of('set fillStyle').at(-1)).toEqual(['#aa3300']);
  });

  it('leaves out hidden objects, roofs and drawings unless asked for, and darkness always', async () => {
    const full = map({
      objects: [
        object('table'),
        object('hidden', { revealed: false }),
        object('dark', { visionLimit: 0 }),
        object('house', { overheadImageId: 'roof' }),
        object('crown', { imageId: null, overheadImageId: 'leaves' }),
      ],
      strokes: [
        { color: '#ff000080', width: 4, points: [0, 0, 10, 10] } as Stroke,
        { color: '#00ff00', width: 4, points: [5, 5] } as Stroke,
      ],
    });

    const plain = await paint(full);
    expect(plain.painted).toEqual(['table', 'house']);
    expect(plain.of('stroke')).toEqual([]);

    const all = await paint(full, { hidden: true, roofs: true, drawings: true });
    expect(all.painted).toEqual(['table', 'hidden', 'house', 'roof', 'leaves']);
    expect(all.of('set strokeStyle')).toEqual([['#ff0000']]);
    expect(all.of('set globalAlpha')[0][0]).toBeCloseTo(0.5, 2);
    expect(all.of('arc')[0].slice(0, 3)).toEqual([5, 5, 2]);
  });

  it('can have as many pixels per square as fit', () => {
    expect(pictureResolutions({ worldWidth: 700, worldHeight: 700 })).toEqual([70, 100, 140]);
    expect(pictureResolutions({ worldWidth: 200 * 70, worldHeight: 70 })).toEqual([70]);
    expect(pictureResolutions({ worldWidth: 20_000, worldHeight: 70 })).toEqual([57]);
  });

  describe('as a file', () => {
    function stubCanvas(blob: Blob | null) {
      const { ctx } = recordingContext(1, 1);
      const sizes: number[][] = [];
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
        this: HTMLCanvasElement,
        done,
      ) {
        sizes.push([this.width, this.height]);
        done(blob);
      });
      return sizes;
    }

    it('is painted once loaded, each picture once', async () => {
      const blob = new Blob(['png']);
      const sizes = stubCanvas(blob);
      const twins = map({
        objects: [object('a', { imageId: 'x' }), object('b', { imageId: 'x' })],
      });

      expect(await mapPicture(twins, options(), load)).toBe(blob);
      expect(sizes).toEqual([[1400, 980]]);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('fails with the reason when it is too large for the browser', async () => {
      stubCanvas(null);
      await expect(mapPicture(map(), options(), load)).rejects.toThrow('this large');
    });

    it('goes into the Universal VTT file with what the server knows', async () => {
      const document = {
        format: 0.3,
        resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 7 } },
        portals: [],
      } as VttDocument;

      const file = await vttFile(document, new Blob(['hello']), 140);

      expect(JSON.parse(await file.text())).toEqual({
        ...document,
        resolution: { ...document.resolution, pixels_per_grid: 140 },
        image: btoa('hello'),
      });
    });
  });
});

describe('loadPicture', () => {
  let shown: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    shown = [];
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:picture');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    // jsdom decodes no pictures: this one decodes what the server sent and fails on anything else.
    HTMLImageElement.prototype.decode = function (this: HTMLImageElement) {
      shown.push(this.src);
      return this.src === 'blob:picture' ? Promise.resolve() : Promise.reject(new Error('broken'));
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (HTMLImageElement.prototype as Partial<HTMLImageElement>).decode;
  });

  it('asks again for a picture the server was too busy to send, and paints what came back', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '3' } }))
      .mockResolvedValueOnce(new Response('picture'));
    vi.stubGlobal('fetch', fetch);
    const loading = loadPicture('/api/p.png');
    await vi.advanceTimersByTimeAsync(3_000);
    const image = (await loading) as HTMLImageElement;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(shown).toEqual(['blob:picture']);
    expect(image.src).toBe('blob:picture');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture');
  });

  it('fails for a picture that is not there, without asking again', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    await expect(loadPicture('/api/p.png')).rejects.toThrow(
      'a picture on the map could not be loaded',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(shown).toEqual([]);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });
});
