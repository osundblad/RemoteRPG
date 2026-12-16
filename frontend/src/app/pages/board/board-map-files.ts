import { inject, Injectable } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { filter, firstValueFrom, take, timeout } from 'rxjs';
import { loadPicture, mapPicture, vttFile } from '../../board/map-picture';
import { BoardStore } from '../../core/board.store';
import { MapCommands } from '../../core/commands/map-commands';
import { downloadBlob, safeFileName } from '../../core/download';
import { MapExportOptions, MapInfo, MapState, VttImported, VttImportOptions } from '../../core/models';
import { failure, uploadFailure } from '../../core/upload-failure';
import { BoardUndo } from './board-undo';
import { NoticeService } from '../../ui/notices';

/**
 * What the board page does with whole maps and their files: uploads a map's picture or picks a stored one as its
 * background (each with Undo, which puts back the picture before and the board), makes a map of a Universal VTT file,
 * and exports and imports maps as files. Provided by the board page.
 */
@Injectable()
export class BoardMapFiles {
  private readonly store = inject(BoardStore);
  private readonly activeMap$ = toObservable(this.store.activeMap);
  private readonly mapCommands = inject(MapCommands);
  private readonly undo = inject(BoardUndo);
  private readonly notices = inject(NoticeService);

  /** Uploads a picture as the shown map's background, with Undo. */
  async uploadMap(file: File): Promise<void> {
    const map = this.store.activeMap();
    const undoId = crypto.randomUUID();
    try {
      await this.mapCommands.setMapImage(file, map?.id, undoId);
    } catch {
      this.store.showError(
        'Could not upload the map. Use a PNG, JPEG, GIF or WebP image under 100 MB.',
      );
      return;
    }
    this.undo.deleted(undoId, pictureChanged(map), map?.id);
  }

  /** Makes a map what a Universal VTT file holds; what that was, or null (with the reason shown) when it failed. */
  async importVtt(
    mapId: string,
    file: File,
    options: VttImportOptions,
  ): Promise<VttImported | null> {
    try {
      const floors = this.store.board()?.maps.find((m) => m.id === mapId)?.floors?.length ?? 0;
      if (options.keepFloors || !floors) {
        return await this.mapCommands.importVtt(mapId, file, options);
      }
      const undoId = crypto.randomUUID();
      const imported = await this.mapCommands.importVtt(mapId, file, { ...options, undoId });
      this.undo.deleted(undoId, floors === 1 ? 'Floor removed' : `${floors} floors removed`, mapId);
      return imported;
    } catch (e) {
      this.store.showError(uploadFailure('map', e));
      return null;
    }
  }

  /** Offers a map as a file for download; whether that worked (the reason is shown when not). */
  async exportMap(mapId: string, options: MapExportOptions): Promise<boolean> {
    const map = this.store.board()?.maps.find((m) => m.id === mapId);
    if (!map) {
      return false;
    }
    try {
      const name = safeFileName(map.name, 'map');
      if (options.format === 'rrpg') {
        const file = await this.mapCommands.exportMap(mapId, options.npcs, options.pcs);
        downloadBlob(`${name}.rrpgmap.zip`, file);
      } else {
        const document = await this.mapCommands.exportVtt(mapId, options.hidden);
        const picture = await mapPicture(map, options, (id) =>
          loadPicture(this.store.imageUrl(id)),
        );
        downloadBlob(`${name}.dd2vtt`, await vttFile(document, picture, options.pixelsPerSquare));
      }
      return true;
    } catch (e) {
      this.store.showError(failure('export the map', e));
      return false;
    }
  }

  /** Adds the map of a file of our own to the campaign; whether that worked (the reason is shown when not). */
  async importMap(file: File): Promise<boolean> {
    try {
      await this.mapCommands.importMap(file);
      return true;
    } catch (e) {
      this.store.showError(failure('import the map', e));
      return false;
    }
  }

  /** Creates a fresh map, imports the Universal VTT file into it, and leaves every existing map untouched. */
  async importVttAsNewMap(file: File, options: VttImportOptions): Promise<void> {
    const existing = new Set(this.store.board()?.maps.map((map) => map.id) ?? []);
    this.mapCommands.addMap();
    let map: MapState;
    try {
      map = await firstValueFrom(
        this.activeMap$.pipe(
          filter((candidate): candidate is MapState => !!candidate && !existing.has(candidate.id)),
          take(1),
          timeout({ first: 15_000 }),
        ),
      );
    } catch {
      this.store.showError('Could not create a new map for this import.');
      return;
    }

    const imported = await this.importVtt(map.id, file, {
      ...options,
      keepWalls: false,
      keepLights: false,
      keepFloors: false,
    });
    if (imported) {
      this.notices.success(importedText(imported));
    } else {
      this.mapCommands.removeMap(map.id);
    }
  }

  /** Makes a picture the campaign has the shown map's background, with Undo. */
  async chooseBackground(imageId: string): Promise<void> {
    const map = this.store.activeMap();
    const undoId = crypto.randomUUID();
    try {
      await this.mapCommands.setMapImageFromExisting(imageId, undoId);
    } catch {
      this.store.showError('Could not set the background from the chosen image.');
      return;
    }
    this.undo.deleted(undoId, pictureChanged(map), map?.id);
  }

  /** Removes the shown map's picture, with Undo. */
  async clearBackground(): Promise<void> {
    const map = this.store.activeMap();
    const undoId = crypto.randomUUID();
    try {
      await this.mapCommands.clearMapImage(undoId);
    } catch {
      this.store.showError('Could not remove the background.');
      return;
    }
    this.undo.deleted(undoId, 'Map picture removed', map?.id);
  }
}

/** What was imported, in words: "Imported 70 walls, 35 obstacles, 8 doors and 17 lights." */
function importedText(done: VttImported): string {
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
  const parts = [
    count(done.walls, 'wall'),
    ...(done.obstacles ? [count(done.obstacles, 'obstacle')] : []),
    count(done.doors, 'door'),
    ...(done.windows ? [count(done.windows, 'window')] : []),
    ...(done.lights ? [count(done.lights, 'light')] : []),
  ];
  const all = `Imported ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`;
  return done.lightsLeftOut
    ? `${all} ${count(done.lightsLeftOut, 'light')} had no place on the map.`
    : all;
}

/** What the Undo notice says of a new picture on the map: one in place of another, or its first. */
function pictureChanged(map: MapInfo | null): string {
  return map?.mapImageId ? 'Map picture replaced' : 'Map picture added';
}
