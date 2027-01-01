import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubPictureSizes } from '../../../testing/picture-sizes';
import { boardSession, GM } from '../../../testing/board-session';
import { BoardStore } from '../board.store';
import { MapCommands } from './map-commands';

describe('MapCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('adds, renames, reveals and removes maps', async () => {
    const { sent } = await boardSession();
    const maps = TestBed.inject(MapCommands);

    maps.addMap('Cellar');
    maps.renameMap('m2', 'Deep cave');
    maps.setMapRevealed('m2', true);
    maps.removeMap('m2');

    expect(sent).toEqual([
      { destination: 'maps/add', body: { name: 'Cellar' } },
      { destination: 'map/m2/rename', body: { name: 'Deep cave' } },
      { destination: 'map/m2/reveal', body: { revealed: true } },
      { destination: 'map/m2/remove', body: undefined },
    ]);
  });

  it('puts the map tabs in their new order at once', async () => {
    const { store, last } = await boardSession();

    TestBed.inject(MapCommands).reorderMaps(['m2', 'm1']);

    expect(store.board()!.maps.map((m) => m.id)).toEqual(['m2', 'm1']);
    expect(last()).toEqual({ destination: 'maps/reorder', body: { mapIds: ['m2', 'm1'] } });
  });

  it("sets whether ways are explored, leaving the map's other fog options as they are", async () => {
    const { store, sent } = await boardSession();
    store.updateBoard((board) => ({
      ...board,
      maps: board.maps.map((m) => ({ ...m, fogEnabled: true, autoRecalculateFog: true })),
    }));

    TestBed.inject(MapCommands).setExploreAlongWay(false);

    expect(sent).toEqual([
      {
        destination: 'map/m1/fog-settings',
        body: { fogEnabled: true, autoRecalculateFog: true, exploreAlongWay: false },
      },
    ]);
  });

  it('sets the options of the map shown', async () => {
    const { sent } = await boardSession();
    const maps = TestBed.inject(MapCommands);
    const areas = {
      pcArea: { x: 0, y: 0, width: 140, height: 70 },
      npcArea: null,
      objectArea: null,
    };

    const light = { dark: true, ambientLight: '#101010', ambientSight: 30, bakedLighting: false };
    maps.updateFogSettings(true, false);
    maps.setDefaultVision(6);
    maps.setMapLight(light);
    maps.setGridVisible(false);
    maps.setHatching(true);
    maps.setHatchingColor('#3a2f25');
    maps.setHatchingColor(null);
    maps.setScale({ size: 1, unit: 'km' });
    maps.setScale(null);
    maps.setTokenSnap('HALF');
    maps.setElevationLimits({ highestAbove: 4, deepestBelow: 10 });
    maps.setElevationLimits({ deepestBelow: 2 }, 'm2');
    maps.setGridColor('#ffffff');
    maps.setBackgroundColor('#2b2d36');
    maps.growMap({ left: 1, top: 0, right: 2, bottom: -1 });
    maps.setPlacementAreas(areas);

    expect(sent).toEqual([
      { destination: 'map/m1/fog-settings', body: { fogEnabled: true, autoRecalculateFog: false } },
      { destination: 'map/m1/default-vision', body: { visionRadius: 6 } },
      {
        destination: 'map/m1/light',
        body: light,
      },
      { destination: 'map/m1/grid', body: { visible: false } },
      { destination: 'map/m1/hatching', body: { on: true } },
      { destination: 'map/m1/hatching-color', body: { color: '#3a2f25' } },
      { destination: 'map/m1/hatching-color', body: { color: null } },
      { destination: 'map/m1/scale', body: { scale: { size: 1, unit: 'km' } } },
      { destination: 'map/m1/scale', body: { scale: null } },
      { destination: 'map/m1/token-snap', body: { tokenSnap: 'HALF' } },
      { destination: 'map/m1/elevation-limits', body: { highestAbove: 4, deepestBelow: 10 } },
      { destination: 'map/m2/elevation-limits', body: { deepestBelow: 2 } },
      { destination: 'map/m1/grid-color', body: { color: '#ffffff' } },
      { destination: 'map/m1/background-color', body: { color: '#2b2d36' } },
      { destination: 'map/m1/size', body: { left: 1, top: 0, right: 2, bottom: -1 } },
      { destination: 'map/m1/placement-areas', body: areas },
    ]);
  });

  it('sends the picture’s scale, offset and the grid’s opacity as a slider moves: the first at once, then the last', async () => {
    const { sent } = await boardSession();
    const maps = TestBed.inject(MapCommands);

    maps.setImageScale(1.1);
    maps.setImageScale(1.2);
    maps.setImageScale(1.3);
    maps.setImageOffset(5, 5);
    maps.setGridOpacity(0.5);
    vi.advanceTimersByTime(100);

    expect(sent).toEqual([
      { destination: 'map/m1/image-scale', body: { scale: 1.1 } },
      { destination: 'map/m1/image-offset', body: { x: 5, y: 5 } },
      { destination: 'map/m1/grid-opacity', body: { opacity: 0.5 } },
      { destination: 'map/m1/image-scale', body: { scale: 1.3 } },
    ]);
  });

  it('fits the board to the picture after sending the scale and offset still waiting', async () => {
    const { sent } = await boardSession();
    const maps = TestBed.inject(MapCommands);

    maps.setImageScale(1.1);
    maps.setImageScale(1.5);
    maps.setImageOffset(5, 5);
    maps.setImageOffset(-35, 0);
    maps.fitBoardToPicture();
    vi.advanceTimersByTime(100);

    expect(sent).toEqual([
      { destination: 'map/m1/image-scale', body: { scale: 1.1 } },
      { destination: 'map/m1/image-offset', body: { x: 5, y: 5 } },
      { destination: 'map/m1/image-scale', body: { scale: 1.5 } },
      { destination: 'map/m1/image-offset', body: { x: -35, y: 0 } },
      { destination: 'map/m1/fit-to-picture', body: {} },
    ]);
  });

  it('uploads a picture as the background of the map shown, with its size', async () => {
    const api = {
      uploadImage: vi.fn(() => of({ imageId: 'img-1' })),
      setMapImage: vi.fn(() => of(undefined)),
    };
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1400, height: 1050, close: vi.fn() }));
    await boardSession({ api });
    const file = new File(['png'], 'town.png', { type: 'image/png' });

    expect(await TestBed.inject(MapCommands).setMapImage(file)).toBe('img-1');
    await TestBed.inject(MapCommands).setMapImage(file, 'm1', 'u1');

    expect(api.uploadImage).toHaveBeenCalledWith('s1', file, 'BACKGROUND');
    expect(api.setMapImage).toHaveBeenCalledWith('s1', 'm1', 'img-1', 1400, 1050, undefined);
    expect(api.setMapImage).toHaveBeenLastCalledWith('s1', 'm1', 'img-1', 1400, 1050, 'u1');
  });

  it('uploads no picture once the campaign it was chosen in has been left', async () => {
    const api = {
      uploadImage: vi.fn(() => of({ imageId: 'img-1' })),
      setMapImage: vi.fn(() => of(undefined)),
    };
    const { store } = await boardSession({ api });
    vi.stubGlobal('createImageBitmap', async () => {
      store.enter({ ...GM, sessionId: 's2' });
      return { width: 700, height: 700, close: vi.fn() };
    });
    const setting = TestBed.inject(MapCommands).setMapImage(new File(['png'], 'a.png'), 'm1');
    await expect(setting).rejects.toThrow('no longer open');
    expect(api.uploadImage).not.toHaveBeenCalled();
  });

  it('sets no uploaded picture that is not wanted any more', async () => {
    let wanted = true;
    const api = {
      uploadImage: vi.fn(() => {
        wanted = false;
        return of({ imageId: 'img-1' });
      }),
      setMapImage: vi.fn(() => of(undefined)),
    };
    vi.stubGlobal('createImageBitmap', async () => ({ width: 700, height: 700, close: vi.fn() }));
    await boardSession({ api });
    const file = new File(['png'], 'a.png');
    const maps = TestBed.inject(MapCommands);
    expect(await maps.setMapImage(file, 'm1', 'u1', () => wanted)).toBeNull();
    expect(api.setMapImage).not.toHaveBeenCalled();
  });

  it('puts a stored picture in place of one of the same size', async () => {
    const api = { setMapImage: vi.fn(() => of(undefined)) };
    await boardSession({ api });
    const size = { width: 1400, height: 1050 };
    await TestBed.inject(MapCommands).swapMapImage('m2', 'img-2', size, 'u1');
    expect(api.setMapImage).toHaveBeenCalledExactlyOnceWith('s1', 'm2', 'img-2', 1400, 1050, 'u1');
  });

  it('makes a picture the background of another map than the shown one, when named', async () => {
    const api = {
      uploadImage: vi.fn(() => of({ imageId: 'img-1' })),
      setMapImage: vi.fn(() => of(undefined)),
    };
    vi.stubGlobal('createImageBitmap', async () => ({ width: 700, height: 700, close: vi.fn() }));
    await boardSession({ api });

    await TestBed.inject(MapCommands).setMapImage(new File(['png'], 'a.png'), 'm2');

    expect(api.setMapImage).toHaveBeenCalledWith('s1', 'm2', 'img-1', 700, 700, undefined);
  });

  it('makes a new map of a Universal VTT file, and shows it', async () => {
    const done = { walls: 1, obstacles: 2, doors: 3, windows: 0, lights: 4, lightsLeftOut: 0 };
    const api = { importVttAsNewMap: vi.fn(() => of({ mapId: 'm3', imported: done })) };
    await boardSession({ api });
    const openMap = vi.spyOn(TestBed.inject(BoardStore), 'openMap');
    const file = new File(['{}'], 'cave.dd2vtt');
    const options = { obstacles: true, color: '#000000', lights: false };

    expect(await TestBed.inject(MapCommands).importVttAsNewMap(file, options)).toEqual(done);
    expect(api.importVttAsNewMap).toHaveBeenCalledWith('s1', file, options);
    expect(openMap).toHaveBeenCalledWith('m3');
  });

  it('exports a map, and shows the one imported', async () => {
    const blob = new Blob(['zip']);
    const document = { resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 1, y: 1 } } };
    const api = {
      exportMap: vi.fn(() => of(blob)),
      exportVtt: vi.fn(() => of(document)),
      importMap: vi.fn(() => of({ mapId: 'm2' })),
    };
    await boardSession({ api });
    const commands = TestBed.inject(MapCommands);
    const openMap = vi.spyOn(TestBed.inject(BoardStore), 'openMap');
    const file = new File(['x'], 'Cellar.rrpgmap.zip');

    expect(await commands.exportMap('m1', true, false)).toBe(blob);
    expect(api.exportMap).toHaveBeenCalledWith('s1', 'm1', true, false);
    expect(await commands.exportVtt('m1', true)).toBe(document);
    expect(api.exportVtt).toHaveBeenCalledWith('s1', 'm1', true);
    await commands.importMap(file);
    expect(api.importMap).toHaveBeenCalledWith('s1', file);
    expect(openMap).toHaveBeenCalledWith('m2');
  });

  it('uses a picture the campaign has as the background, with the size it loads at, or clears it', async () => {
    const api = {
      imageUrl: (_s: string, id: string) => `/images/${id}`,
      setMapImage: vi.fn(() => of(undefined)),
      clearMapImage: vi.fn(() => of(undefined)),
    };
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 700;
        naturalHeight = 350;
        onload: (() => void) | null = null;
        set src(url: string) {
          expect(url).toBe('/images/img-2');
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    await boardSession({ api });
    const maps = TestBed.inject(MapCommands);

    await maps.setMapImageFromExisting('img-2', 'u1');
    await maps.clearMapImage('u2');

    expect(api.setMapImage).toHaveBeenCalledWith('s1', 'm1', 'img-2', 700, 350, 'u1');
    expect(api.clearMapImage).toHaveBeenCalledWith('s1', 'm1', 'u2');
  });

  it('sets no picture the campaign has that is not wanted any more once loaded', async () => {
    stubPictureSizes(() => ({ width: 700, height: 700 }));
    const api = {
      imageUrl: (_s: string, id: string) => id,
      setMapImage: vi.fn(() => of(undefined)),
    };
    await boardSession({ api });
    const maps = TestBed.inject(MapCommands);
    expect(await maps.setMapImageFromExisting('img-2', 'u1', () => false)).toBe(false);
    expect(api.setMapImage).not.toHaveBeenCalled();
    expect(await maps.setMapImageFromExisting('img-2', 'u1')).toBe(true);
    expect(api.setMapImage).toHaveBeenCalledOnce();
  });

  it('says so when a picture the campaign has does not load', async () => {
    vi.stubGlobal(
      'Image',
      class {
        onerror: (() => void) | null = null;
        set src(_url: string) {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );
    await boardSession({ api: { imageUrl: () => '/images/gone' } });

    await expect(TestBed.inject(MapCommands).setMapImageFromExisting('gone')).rejects.toThrow(
      'Could not load image',
    );
  });
});
