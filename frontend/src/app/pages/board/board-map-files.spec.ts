import { describe, expect, it, vi } from 'vitest';
import { MapExportOptions } from '../../core/models';
import { setupBoardCommands as setup } from '../../../testing/board-commands';

describe('BoardMapFiles', () => {
  it('imports a Universal VTT file, and says why when it cannot', async () => {
    const { mapFiles, store } = setup();
    const importVtt = vi.fn();
    Object.assign(store, { importVtt });
    const file = new File(['{}'], 'cave.dd2vtt');
    const options = {
      obstacles: true,
      keepWalls: false,
      color: '#000000',
      lights: true,
      keepLights: false,
      keepFloors: true,
    };
    const done = { walls: 1, obstacles: 0, doors: 0, windows: 0, lights: 0, lightsLeftOut: 0 };

    importVtt.mockResolvedValueOnce(done);
    expect(await mapFiles.importVtt('m1', file, options)).toEqual(done);
    expect(importVtt).toHaveBeenCalledWith('m1', file, options);

    // Without floors on the map there is nothing to remove, or to undo.
    importVtt.mockResolvedValueOnce(done);
    await mapFiles.importVtt('m1', file, { ...options, keepFloors: false });
    expect(importVtt).toHaveBeenLastCalledWith('m1', file, { ...options, keepFloors: false });

    importVtt.mockRejectedValueOnce(new Error('The file holds no picture'));
    expect(await mapFiles.importVtt('m1', file, options)).toBeNull();
    expect(store.latestError()?.text).toBe('Could not upload the map: The file holds no picture');
  });

  describe("the map's picture, with Undo", () => {
    function withPictures() {
      const made = setup();
      const pictures = {
        setMapImage: vi.fn(async () => 'img-new'),
        setMapImageFromExisting: vi.fn(async () => undefined),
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
      expect(undo.deleted).toHaveBeenCalledExactlyOnceWith(undoId, 'Map picture added', 'm1');

      maps.update(([m1, m2]) => [{ ...m1, mapImageId: 'img-new' }, m2]);
      await mapFiles.uploadMap(file);
      const [, , next] = pictures.setMapImage.mock.calls[1] as unknown as [File, string, string];
      expect(next).not.toBe(undoId);
      expect(undo.deleted).toHaveBeenLastCalledWith(next, 'Map picture replaced', 'm1');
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
      expect(undo.deleted).toHaveBeenCalledExactlyOnceWith(undoId, 'Map picture replaced', 'm1');
    });

    it('removes it, with Undo', async () => {
      const { mapFiles, pictures, undo } = withPictures();

      await mapFiles.clearBackground();

      const [undoId] = pictures.clearMapImage.mock.calls[0] as unknown as [string];
      expect(undoId).toEqual(expect.any(String));
      expect(undo.deleted).toHaveBeenCalledExactlyOnceWith(undoId, 'Map picture removed', 'm1');
    });

    it('offers no Undo for what did not happen, and says why', async () => {
      const { mapFiles, pictures, store, undo } = withPictures();
      pictures.setMapImage.mockRejectedValueOnce(new Error('too large'));
      pictures.setMapImageFromExisting.mockRejectedValueOnce(new Error('gone'));
      pictures.clearMapImage.mockRejectedValueOnce(new Error('offline'));

      await mapFiles.uploadMap(new File(['x'], 'huge.png'));
      expect(store.latestError()?.text).toBe(
        'Could not upload the map. Use a PNG, JPEG, GIF or WebP image under 100 MB.',
      );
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
