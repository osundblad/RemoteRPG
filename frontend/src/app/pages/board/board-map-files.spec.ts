import { EnvironmentInjector, runInInjectionContext } from '@angular/core';
import { LimitsService } from '../../core/limits';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { MapExportOptions, MapState } from '../../core/models';
import { MAP_CHANGED_SINCE, REPLACED_BLANK, vttTools } from './board-map-files';
import { setupBoardCommands as setup } from '../../../testing/board-commands';
import { NoticeService } from '../../ui/notices';
import { BoardMapFiles } from './board-map-files';

describe('BoardMapFiles', () => {
  const done = { walls: 3, obstacles: 1, doors: 1, windows: 0, lights: 0, lightsLeftOut: 0 };
  const options = { obstacles: true, color: '#000000', lights: true };

  describe('importing a map file as a new map', () => {
    it('says what a Universal VTT file held, and why when it could not be used', async () => {
      const { mapFiles, store } = setup();
      const importVttAsNewMap = vi.fn();
      Object.assign(store, { importVttAsNewMap });
      const notices = TestBed.inject(NoticeService);
      const file = new File(['{}'], 'cave.dd2vtt');

      importVttAsNewMap.mockResolvedValueOnce(done);
      await mapFiles.importVttAsNewMap(file, options);
      expect(importVttAsNewMap).toHaveBeenCalledWith(file, options);
      expect(notices.notices().at(-1)?.text).toContain('3 walls');

      importVttAsNewMap.mockRejectedValueOnce(new Error('The file holds no picture'));
      await mapFiles.importVttAsNewMap(file, options);
      expect(store.latestError()?.text).toBe('Could not upload the map: The file holds no picture');
      expect(mapFiles.importing()).toBe(false);
    });

    it('takes one file at a time, of either kind, so pressing again makes no second map', async () => {
      const { mapFiles, store } = setup();
      let finish = (_: unknown) => undefined as void;
      const importVttAsNewMap = vi.fn(() => new Promise((resolve) => (finish = resolve)));
      const importMap = vi.fn(async () => undefined);
      Object.assign(store, { importVttAsNewMap, importMap });
      const notices = TestBed.inject(NoticeService);
      const file = new File(['{}'], 'cave.dd2vtt');

      const first = mapFiles.importVttAsNewMap(file, options);
      expect(mapFiles.importing()).toBe(true);
      await mapFiles.importVttAsNewMap(file, options);
      expect(await mapFiles.importMap(new File(['x'], 'Cellar.rrpgmap.zip'))).toBe(false);
      expect(importVttAsNewMap).toHaveBeenCalledTimes(1);
      expect(importMap).not.toHaveBeenCalled();
      expect(notices.notices().at(-1)?.text).toContain('still being imported');

      finish(done);
      await first;
      expect(mapFiles.importing()).toBe(false);
      expect(await mapFiles.importMap(new File(['x'], 'Cellar.rrpgmap.zip'))).toBe(true);
    });
  });

  describe('a map file uploaded for the shown map', () => {
    /** A map with nothing on it, as a new campaign's first. */
    const blank = (id: string, more: Partial<MapState> = {}) =>
      ({
        id,
        mapImageId: null,
        walls: [],
        strokes: [],
        objects: [],
        floors: [],
        notes: [],
        tokens: [],
        ...more,
      }) as unknown as MapState;

    /** Map files over a campaign whose shown map is {@code shown}; the imports open the new map, as the server's do. */
    function over(shown: MapState) {
      const made = setup();
      made.maps.set([shown]);
      made.shownMap.set(shown.id);
      const removeMap = vi.fn();
      const importMap = vi.fn(async () => {
        made.shownMap.set('new');
        return 'new';
      });
      const importVttAsNewMap = vi.fn(async () => {
        made.shownMap.set('new');
        return done;
      });
      Object.assign(made.store, { removeMap, importMap, importVttAsNewMap });
      return { ...made, removeMap, importMap, importVttAsNewMap };
    }

    it('takes the place of a blank shown map, which goes once the new map is there', async () => {
      const rrpg = over(blank('m1'));
      expect(await rrpg.mapFiles.importMap(new File(['x'], 'Cellar.rrpgmap.zip'), true)).toBe(true);
      expect(rrpg.removeMap).toHaveBeenCalledExactlyOnceWith('m1');
      expect(
        TestBed.inject(NoticeService)
          .notices()
          .map((n) => n.text),
      ).toContain(REPLACED_BLANK);

      TestBed.resetTestingModule();
      const vtt = over(blank('m1'));
      await vtt.mapFiles.importVttAsNewMap(new File(['{}'], 'cave.dd2vtt'), options, true);
      expect(vtt.removeMap).toHaveBeenCalledExactlyOnceWith('m1');
    });

    it('keeps a shown map with anything on it: a PC, a wall, a picture, a note', async () => {
      const kinds: Partial<MapState>[] = [
        { tokens: [{ id: 't' }] as never },
        { walls: [{ id: 'w' }] as never },
        { mapImageId: 'img' },
        { notes: [{ id: 'n' }] as never },
      ];
      for (const more of kinds) {
        TestBed.resetTestingModule();
        const made = over(blank('m1', more));
        await made.mapFiles.importMap(new File(['x'], 'Cellar.rrpgmap.zip'), true);
        expect(made.removeMap, JSON.stringify(more)).not.toHaveBeenCalled();
      }
    });

    it('keeps it when something was put on it while the file was uploading', async () => {
      const made = over(blank('m1'));
      made.importMap.mockImplementationOnce(async () => {
        // A player's PC lands on the blank map during the upload; then the new map opens.
        made.maps.set([blank('m1', { tokens: [{ id: 't' }] as never })]);
        made.shownMap.set('new');
        return 'new';
      });
      expect(await made.mapFiles.importMap(new File(['x'], 'Cellar.rrpgmap.zip'), true)).toBe(true);
      expect(made.removeMap).not.toHaveBeenCalled();
      expect(
        TestBed.inject(NoticeService)
          .notices()
          .map((n) => n.text),
      ).not.toContain(REPLACED_BLANK);
    });

    it('keeps it when the import fails, and when the map is added from the + menu', async () => {
      const failed = over(blank('m1'));
      failed.importMap.mockRejectedValueOnce(new Error('The file is not a map file'));
      expect(await failed.mapFiles.importMap(new File(['x'], 'Cellar.rrpgmap.zip'), true)).toBe(
        false,
      );
      expect(failed.removeMap).not.toHaveBeenCalled();

      TestBed.resetTestingModule();
      const added = over(blank('m1'));
      await added.mapFiles.importMap(new File(['x'], 'Cellar.rrpgmap.zip'));
      await added.mapFiles.importVttAsNewMap(new File(['{}'], 'cave.dd2vtt'), options);
      expect(added.removeMap).not.toHaveBeenCalled();
    });
  });

  describe('tools the imported map needs', () => {
    it('turns on Walls and Objects for a Universal VTT map with walls and obstacles', async () => {
      const { mapFiles, store, tools } = setup();
      tools.set(['DRAW']);
      Object.assign(store, { importVttAsNewMap: vi.fn(async () => done) });
      await mapFiles.importVttAsNewMap(new File(['{}'], 'cave.dd2vtt'), options);
      expect(store.setTools).toHaveBeenCalledExactlyOnceWith({ WALLS: true, OBJECTS: true });
      expect(TestBed.inject(NoticeService).notices().at(-1)?.text).toBe(
        'Walls and Objects turned on for the imported map.',
      );
    });

    it('names the tools a Universal VTT map needs', () => {
      const none = { ...done, walls: 0, doors: 0, obstacles: 0 };
      expect(vttTools(none)).toEqual([]);
      expect(vttTools({ ...none, windows: 2 })).toEqual(['WALLS']);
      expect(vttTools({ ...none, obstacles: 1 })).toEqual(['OBJECTS']);
    });

    it('turns on what a map file of our own holds, once the map has come in', async () => {
      const { mapFiles, store, tools, maps } = setup();
      tools.set([]);
      Object.assign(store, { importMap: vi.fn(async () => 'm3') });
      expect(await mapFiles.importMap(new File(['x'], 'Cellar.rrpgmap.zip'))).toBe(true);
      TestBed.tick();
      expect(store.setTools).not.toHaveBeenCalled();

      maps.update((all) => [
        ...all,
        {
          id: 'm3',
          tokens: [],
          walls: [{}],
          notes: [],
          objects: [],
          floors: [{}],
        } as unknown as MapState,
      ]);
      TestBed.tick();
      expect(store.setTools).toHaveBeenCalledExactlyOnceWith({ WALLS: true, FLOORS: true });
      maps.update((all) => [...all]);
      TestBed.tick();
      expect(store.setTools).toHaveBeenCalledTimes(1);
    });
  });

  describe("the map's picture, with Undo", () => {
    function withPictures() {
      const made = setup();
      const pictures = {
        setMapImage: vi.fn(async () => 'img-new'),
        setMapImageFromExisting: vi.fn(async () => true),
        clearMapImage: vi.fn(async () => undefined),
      };
      Object.assign(made.store, pictures);
      return { ...made, pictures };
    }

    it('uploads one on the map shown, kept with an undo id that the Undo offered puts back', async () => {
      const { mapFiles, maps, pictures, undo } = withPictures();
      const file = new File(['x'], 'cave.png');

      await mapFiles.uploadMap(file);
      const [, mapId, undoId] = pictures.setMapImage.mock.calls[0] as unknown as [
        File,
        string,
        string,
      ];
      expect(mapId).toBe('m1');
      expect(undoId).toEqual(expect.any(String));
      expect(undo.deleted).toHaveBeenCalledExactlyOnceWith(
        undoId,
        'Map picture added',
        expect.any(Function),
        'm1',
      );
      // Redone, the uploaded picture is made the map's again, not uploaded again.
      const uploaded = await pictures.setMapImage.mock.results[0].value;
      undo.deleted.mock.calls[0][2]('again');
      expect(pictures.setMapImageFromExisting).toHaveBeenCalledExactlyOnceWith(uploaded, 'again');
      expect(pictures.setMapImage).toHaveBeenCalledOnce();

      maps.update(([m1, m2]) => [{ ...m1, mapImageId: 'img-new' }, m2]);
      await mapFiles.uploadMap(file);
      const [, , next] = pictures.setMapImage.mock.calls[1] as unknown as [File, string, string];
      expect(next).not.toBe(undoId);
      expect(undo.deleted).toHaveBeenLastCalledWith(
        next,
        'Map picture replaced',
        expect.any(Function),
        'm1',
      );
    });

    it('chooses one the campaign has, with Undo', async () => {
      const { mapFiles, maps, pictures, undo } = withPictures();
      maps.update(([m1, m2]) => [{ ...m1, mapImageId: 'img-old' }, m2]);

      await mapFiles.chooseBackground('img-2');

      const [imageId, undoId] = pictures.setMapImageFromExisting.mock.calls[0] as unknown as [
        string,
        string,
      ];
      expect(imageId).toBe('img-2');
      expect(undo.deleted).toHaveBeenCalledExactlyOnceWith(
        undoId,
        'Map picture replaced',
        expect.any(Function),
        'm1',
      );
      undo.deleted.mock.calls[0][2]('again'); // redone
      expect(pictures.setMapImageFromExisting).toHaveBeenLastCalledWith('img-2', 'again');
    });

    it('offers no Undo for one that gave way to a later choice while it was loaded', async () => {
      const { mapFiles, pictures, undo } = withPictures();
      pictures.setMapImageFromExisting.mockImplementationOnce((async (...args: unknown[]) => {
        await mapFiles.clearBackground();
        return (args[2] as () => boolean)();
      }) as never);
      await mapFiles.chooseBackground('img-2');
      expect(undo.deleted.mock.calls.map(([, what]) => what)).toEqual(['Map picture removed']);
    });

    it('removes it, with Undo', async () => {
      const { mapFiles, pictures, undo } = withPictures();

      await mapFiles.clearBackground();

      const [undoId] = pictures.clearMapImage.mock.calls[0] as unknown as [string];
      expect(undoId).toEqual(expect.any(String));
      expect(undo.deleted).toHaveBeenCalledExactlyOnceWith(
        undoId,
        'Map picture removed',
        expect.any(Function),
        'm1',
      );
      undo.deleted.mock.calls[0][2]('again'); // redone
      expect(pictures.clearMapImage).toHaveBeenLastCalledWith('again');
    });

    it('sends no picture larger than the server takes now', async () => {
      vi.stubGlobal('fetch', async () => Response.json({ uploadBytes: 2 * 1024 * 1024 }));
      const { mapFiles, pictures, store } = withPictures();
      await TestBed.inject(LimitsService).load();
      vi.unstubAllGlobals();

      await mapFiles.uploadMap(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'huge.png'));

      expect(store.latestError()?.text).toBe(
        'Could not upload the map: A file can be at most 2 MB',
      );
      expect(pictures.setMapImage).not.toHaveBeenCalled();
    });

    it('takes a picture larger than that when it gets small enough', async () => {
      vi.stubGlobal('fetch', async () => Response.json({ uploadBytes: 2 * 1024 * 1024 }));
      const { mapFiles, pictures, lighten, store } = withPictures();
      await TestBed.inject(LimitsService).load();
      const small = new File(['x'], 'huge.jpg');
      lighten.mockResolvedValueOnce(small);
      const file = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'huge.png');

      await mapFiles.uploadMap(file);

      expect(lighten).toHaveBeenCalledWith(file, 5 * 1024 * 1024);
      expect(pictures.setMapImage).toHaveBeenCalledWith(
        small,
        'm1',
        expect.any(String),
        expect.any(Function),
      );
      expect(store.latestError()).toBeFalsy();
      // The server would not take the original.
      const [notice] = TestBed.inject(NoticeService).notices();
      expect(notice).toMatchObject({ text: 'Picture made smaller: 2 MB to 1 B.', action: null });
      vi.unstubAllGlobals();
    });

    it('gives way to a picture chosen for the same map while it is made smaller', async () => {
      const { mapFiles, pictures, lighten, shownMap } = withPictures();
      const finish: ((small: File) => void)[] = [];
      const slowly = () => new Promise<File>((resolve) => finish.push(resolve));
      lighten.mockImplementationOnce(slowly).mockImplementationOnce(slowly);
      const first = mapFiles.uploadMap(new File(['x'], 'large.png'));
      shownMap.set('m2');
      const other = mapFiles.uploadMap(new File(['x'], 'other map.png'));
      shownMap.set('m1');
      const second = new File(['x'], 'small.png');
      await mapFiles.uploadMap(second);
      const small = new File(['x'], 'small.jpg');
      finish.forEach((done) => done(small));
      await Promise.all([first, other]);
      expect(
        (pictures.setMapImage.mock.calls as unknown[][]).map(([file, map]) => [file, map]),
      ).toEqual([
        [second, 'm1'],
        [small, 'm2'],
      ]);
    });

    it('is not put on the map, and said so, when another was chosen while it was uploaded', async () => {
      const { mapFiles, pictures, undo } = withPictures();
      // As the real one: null when it is not wanted once uploaded.
      pictures.setMapImage.mockImplementationOnce((async (...args: unknown[]) => {
        await mapFiles.clearBackground();
        return (args[3] as () => boolean)() ? 'img-new' : null;
      }) as never);
      await mapFiles.uploadMap(new File(['x'], 'cave.png'));
      expect(undo.deleted.mock.calls.map(([, what]) => what)).toEqual(['Map picture removed']);
      const told = TestBed.inject(NoticeService).notices();
      expect(told.map((n) => n.text)).toEqual([
        'cave.png was not used, as something else was chosen after it.',
      ]);
    });

    it('stays given up when the board page was left and opened again', async () => {
      const { mapFiles, pictures, lighten } = withPictures();
      let finish!: (small: File) => void;
      lighten.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
      const first = mapFiles.uploadMap(new File(['x'], 'large.png'));
      const reopened = runInInjectionContext(
        TestBed.inject(EnvironmentInjector),
        () => new BoardMapFiles(),
      );
      await reopened.clearBackground();
      finish(new File(['x'], 'small.jpg'));
      await first;
      expect(pictures.setMapImage).not.toHaveBeenCalled();
    });

    it('says that the campaign was left, not that the map was changed, when asked for the original then', async () => {
      const { mapFiles, lighten, store, maps } = withPictures();
      lighten.mockResolvedValueOnce(new File(['x'], 'cave.jpg'));
      await mapFiles.uploadMap(new File(['xxx'], 'cave.png'));
      store.me.set({ sessionId: 's2' });
      maps.set([]);
      const notices = TestBed.inject(NoticeService);
      notices.act(notices.notices()[0].id);
      await new Promise((resolve) => setTimeout(resolve));
      expect(notices.notices().map((n) => n.text)).toEqual([
        expect.stringContaining('no longer open'),
      ]);
    });

    it('stays given up when the choice after it seems to fail', async () => {
      const { mapFiles, pictures, lighten, store } = withPictures();
      let finish!: (small: File) => void;
      lighten.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
      const first = mapFiles.uploadMap(new File(['x'], 'with secrets.png'));
      // The server may have set it, and only its answer been lost.
      pictures.setMapImageFromExisting.mockRejectedValueOnce(new Error('offline'));
      await mapFiles.chooseBackground('img-2');
      expect(store.latestError()?.text).toContain('Could not set the background');
      finish(new File(['x'], 'small.jpg'));
      await first;
      expect(pictures.setMapImage).not.toHaveBeenCalled();
    });

    it('is uploaded without an error when the campaign is left just then', async () => {
      const { mapFiles, pictures, lighten, store } = withPictures();
      lighten.mockResolvedValueOnce(new File(['x'], 'cave.jpg'));
      pictures.setMapImage.mockImplementationOnce(async () => {
        store.requireSessionId = () => {
          throw new Error('Not in a session');
        };
        return 'img-new';
      });
      await expect(mapFiles.uploadMap(new File(['xxx'], 'cave.png'))).resolves.toBeUndefined();
    });

    describe('made smaller, and the original asked for', () => {
      async function asked(since: Partial<MapState>) {
        const made = withPictures();
        const swapMapImage = vi.fn(async () => undefined);
        Object.assign(made.store, { swapMapImage });
        vi.stubGlobal('createImageBitmap', async () => ({
          width: 2100,
          height: 1400,
          close: vi.fn(),
        }));
        made.lighten.mockResolvedValueOnce(new File(['x'], 'cave.jpg'));
        const original = new File(['xxx'], 'cave.png');
        await made.mapFiles.uploadMap(original);
        const uploaded = {
          mapImageId: 'img-new',
          imageScale: 1,
          imageOffsetX: 0,
          imageOffsetY: 0,
          ...since,
        };
        made.maps.update(([m1, m2]) => [{ ...m1, ...uploaded }, m2]);
        made.shownMap.set('m2'); // another map may be shown by then
        made.undo.deleted.mockClear();
        const notices = TestBed.inject(NoticeService);
        notices.act(notices.notices()[0].id);
        await new Promise((resolve) => setTimeout(resolve));
        return { ...made, notices, original, swapMapImage };
      }

      it('puts it on the map it was uploaded for, with Undo', async () => {
        const { store, upload, original, swapMapImage, undo } = await asked({});
        expect(store.uploadImage).toHaveBeenCalledExactlyOnceWith(original, 'BACKGROUND');
        await upload('img-original');
        const size = { width: 2100, height: 1400 };
        expect(swapMapImage).toHaveBeenCalledExactlyOnceWith(
          'm1',
          'img-original',
          size,
          expect.any(String),
        );
        expect(undo.deleted).toHaveBeenCalledExactlyOnceWith(
          (swapMapImage.mock.calls[0] as unknown[])[3],
          'Map picture replaced',
          expect.any(Function),
          'm1',
        );
      });

      it.each<[string, Partial<MapState>]>([
        ['scaled', { imageScale: 1.4 }],
        ['moved', { imageOffsetX: 12 }],
        ['made larger', { worldWidth: 2170 }],
        ['given another picture', { mapImageId: 'other' }],
      ])('leaves a map %s since as it is, and says so', async (_what, since) => {
        const { store, notices } = await asked(since);
        expect(store.uploadImage).not.toHaveBeenCalled();
        expect(notices.notices().at(-1)?.text).toBe(MAP_CHANGED_SINCE);
      });

      it('leaves a map whose picture was taken away just now, before the board shows it', async () => {
        const { mapFiles, shownMap, upload, notices, swapMapImage } = await asked({});
        shownMap.set('m1');
        await mapFiles.clearBackground();
        await upload('img-original');
        expect(swapMapImage).not.toHaveBeenCalled();
        expect(notices.notices().at(-1)?.text).toBe(MAP_CHANGED_SINCE);
      });

      it('leaves a map lined up while the original is on its way as it is', async () => {
        const { maps, upload, notices, swapMapImage } = await asked({});
        maps.update(([m1, m2]) => [{ ...m1, imageScale: 1.4 }, m2]);
        await upload('img-original');
        expect(swapMapImage).not.toHaveBeenCalled();
        expect(notices.notices().at(-1)?.text).toBe(MAP_CHANGED_SINCE);
      });
    });

    it('offers no Undo for what did not happen, and says why', async () => {
      const { mapFiles, pictures, store, undo } = withPictures();
      pictures.setMapImage.mockRejectedValueOnce(new Error('too large'));
      pictures.setMapImageFromExisting.mockRejectedValueOnce(new Error('gone'));
      pictures.clearMapImage.mockRejectedValueOnce(new Error('offline'));

      await mapFiles.uploadMap(new File(['x'], 'huge.png'));
      expect(store.latestError()?.text).toBe('Could not upload the map: too large');
      await mapFiles.chooseBackground('img-2');
      expect(store.latestError()?.text).toBe('Could not set the background from the chosen image.');
      await mapFiles.clearBackground();
      expect(store.latestError()?.text).toBe('Could not remove the background.');
      expect(undo.deleted).not.toHaveBeenCalled();
    });
  });

  describe('map files', () => {
    const options: MapExportOptions = {
      format: 'rrpg',
      npcs: true,
      pcs: false,
      hidden: true,
      roofs: false,
      drawings: false,
      pixelsPerSquare: 100,
      picture: 'image/png',
    };

    function withFiles() {
      const made = setup();
      const files = { exportMap: vi.fn(), exportVtt: vi.fn(), importMap: vi.fn() };
      Object.assign(made.store, files);
      const downloads: string[] = [];
      URL.createObjectURL = vi.fn(() => 'blob:file');
      URL.revokeObjectURL = vi.fn();
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        downloads.push(this.download);
      });
      return { ...made, files, downloads };
    }

    afterEach(() => vi.restoreAllMocks());

    it('downloads a map as a file of our own', async () => {
      const { mapFiles, maps, files, downloads } = withFiles();
      maps.update(([m1, m2]) => [{ ...m1, name: 'Cellar: 1/2' }, m2]);
      files.exportMap.mockResolvedValue(new Blob(['zip']));

      expect(await mapFiles.exportMap('m1', options)).toBe(true);

      expect(files.exportMap).toHaveBeenCalledWith('m1', true, false);
      expect(downloads).toEqual(['Cellar_ 1_2.rrpgmap.zip']);
    });

    it('says why a map cannot be exported, as a picture that cannot be painted', async () => {
      const { mapFiles, maps, store, files, downloads } = withFiles();
      maps.update(([m1, m2]) => [{ ...m1, name: 'Cellar' }, m2]);
      files.exportVtt.mockResolvedValue({ resolution: {} });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

      expect(await mapFiles.exportMap('m1', { ...options, format: 'vtt' })).toBe(false);

      expect(files.exportVtt).toHaveBeenCalledWith('m1', true);
      expect(store.latestError()?.text).toContain(
        'Could not export the map: this browser cannot paint',
      );
      expect(await mapFiles.exportMap('gone', options)).toBe(false);
      expect(downloads).toEqual([]);
    });

    it('imports a map, and says why when it cannot', async () => {
      const { mapFiles, store, files } = withFiles();
      const file = new File(['x'], 'Cellar.rrpgmap.zip');

      files.importMap.mockResolvedValueOnce(undefined);
      expect(await mapFiles.importMap(file)).toBe(true);
      expect(files.importMap).toHaveBeenCalledWith(file);

      files.importMap.mockRejectedValueOnce(new Error('The file is not a map file'));
      expect(await mapFiles.importMap(file)).toBe(false);
      expect(store.latestError()?.text).toBe(
        'Could not import the map: The file is not a map file',
      );
    });
  });
});
