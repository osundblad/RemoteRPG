import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { loadPicture, mapPicture, vttFile } from '../../board/map-picture';
import { BoardStore } from '../../core/board.store';
import { imageSize, MapCommands } from '../../core/commands/map-commands';
import { downloadBlob, safeFileName } from '../../core/download';
import { MapExportOptions, MapInfo, VttImported, VttImportOptions } from '../../core/models';
import { LimitsService } from '../../core/limits';
import { failure, uploadFailure } from '../../core/upload-failure';
import { BoardUndo } from './board-undo';
import { NoticeService } from '../../ui/notices';
import { BoardTool, mapContentTools } from '../../core/board-tools';
import { ToolSwitch } from '../../core/tool-switch';
import { mapIsBlank } from '../../core/board-state';
import { LARGE_MAP_BYTES, PictureUploads } from '../../uploads/picture-uploads.service';

/** Said when a RemoteRPG map took the place of the empty map that was shown. */
export const REPLACED_BLANK = 'The imported map took the place of the empty one.';

/**
 * What the board page does with whole maps and their files: uploads a map's picture or picks a stored one as its
 * background (each with Undo, which puts back the picture before and the board), makes a map of a Universal VTT file,
 * and exports and imports maps as files. Provided by the board page.
 */
@Injectable()
export class BoardMapFiles {
  private readonly store = inject(BoardStore);
  private readonly limits = inject(LimitsService);
  private readonly mapCommands = inject(MapCommands);
  private readonly pictures = inject(PictureUploads);
  private readonly undo = inject(BoardUndo);
  private readonly notices = inject(NoticeService);
  private readonly toolSwitch = inject(ToolSwitch);
  /** A map file is being imported as a new map. */
  readonly importing = signal(false);
  /** The map just imported, until it has come in: what it holds turns on the tools it needs. */
  private readonly awaited = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.awaited();
      const map = id ? this.store.board()?.maps.find((m) => m.id === id) : undefined;
      if (map) {
        untracked(() => {
          this.awaited.set(null);
          this.toolSwitch.needed(mapContentTools(map), 'the imported map');
        });
      }
    });
  }

  /** The latest choice of a picture for each map, or of none: one that takes long to make smaller gives way to it. */
  private readonly latestChoice = new Map<string | undefined, symbol>();

  /** Notes a choice of a picture for the map, or of none: one that fails is withdrawn, for the one before to count. */
  private choose(mapId: string | undefined): { isLatest: () => boolean; withdraw: () => void } {
    const before = this.latestChoice.get(mapId);
    const choice = Symbol();
    this.latestChoice.set(mapId, choice);
    const isLatest = () => this.latestChoice.get(mapId) === choice;
    const withdraw = () => {
      if (isLatest() && before) {
        this.latestChoice.set(mapId, before);
      }
    };
    return { isLatest, withdraw };
  }

  /** Uploads a picture as the shown map's background, in a smaller file when its own is large, with Undo. */
  async uploadMap(file: File): Promise<void> {
    const map = this.store.activeMap();
    const campaign = this.store.requireSessionId();
    const { isLatest, withdraw } = this.choose(map?.id);
    const undoId = crypto.randomUUID();
    let small: File | null;
    let imageId: string;
    try {
      small = await this.pictures.lighter(file, LARGE_MAP_BYTES);
      if (!isLatest()) {
        return; // another was chosen while this one was made smaller
      }
      const tooLarge = this.limits.sizeProblem('uploadBytes', (small ?? file).size);
      if (tooLarge) {
        throw new Error(tooLarge);
      }
      imageId = await this.mapCommands.setMapImage(small ?? file, map?.id, undoId);
    } catch (e) {
      withdraw();
      this.store.showError(uploadFailure('map', e));
      return;
    }
    this.undo.deleted(undoId, pictureChanged(map), this.pictureAgain(imageId), map?.id);
    if (small && map) {
      const made = { file: small, imageId };
      this.pictures.tell(file, small.size, () => this.useOriginal(file, made, map.id, campaign), {
        onBoard: true,
      });
    }
  }

  /**
   * Puts the original picture on the map in place of the one made smaller of it, with Undo. A new picture starts at the
   * board's corner at its own scale, and with nothing explored, so this is only done while the map is as the upload left
   * it: lined up with the grid since, it stays as it is.
   */
  private async useOriginal(
    original: File,
    made: { file: File; imageId: string },
    mapId: string,
    campaign: string,
  ): Promise<boolean> {
    const size = await imageSize(made.file).catch(() => null);
    const asUploaded = () => {
      const map = this.store.board()?.maps.find((m) => m.id === mapId);
      const still =
        !!map &&
        map.mapImageId === made.imageId &&
        [map.imageOffsetX, map.imageOffsetY, map.originX, map.originY].every((at) => at === 0) &&
        map.imageScale === 1 &&
        map.worldWidth === size?.width &&
        map.worldHeight === size?.height;
      if (!still) {
        this.notices.info(MAP_CHANGED_SINCE);
      }
      return still;
    };
    if (!size || !asUploaded()) {
      return true; // said why
    }
    const put = async (imageId: string) => {
      // Looked at again: a large original takes a while to upload.
      if (asUploaded()) {
        const undoId = crypto.randomUUID();
        await this.mapCommands.swapMapImage(mapId, imageId, size, undoId);
        this.undo.deleted(undoId, 'Map picture replaced', this.pictureAgain(imageId), mapId);
      }
    };
    return this.pictures.putBack(original, 'BACKGROUND', campaign, put, true);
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

  /**
   * Adds the map of a file of our own to the campaign; whether that worked (the reason is shown when not). One import
   * at a time, as {@link importVttAsNewMap}. With {@code replaceBlank} (a map file uploaded for the shown map), a
   * shown map with nothing on it is removed once the new one is there, so that it seems replaced.
   */
  async importMap(file: File, replaceBlank = false): Promise<boolean> {
    if (this.importing()) {
      this.notices.info(STILL_IMPORTING);
      return false;
    }
    const blank = replaceBlank ? this.blankShown() : null;
    this.importing.set(true);
    try {
      this.awaited.set(await this.mapCommands.importMap(file));
      if (this.removeBlank(blank)) {
        this.notices.success(REPLACED_BLANK);
      }
      return true;
    } catch (e) {
      this.store.showError(failure('import the map', e));
      return false;
    } finally {
      this.importing.set(false);
    }
  }

  /**
   * Makes a new map of a Universal VTT file and shows it, saying what it holds; one import at a time, so pressing
   * again while a large file uploads makes no second map. A file that cannot be used leaves no map behind. With
   * {@code replaceBlank}, as {@link importMap}.
   */
  async importVttAsNewMap(
    file: File,
    options: VttImportOptions,
    replaceBlank = false,
  ): Promise<void> {
    if (this.importing()) {
      this.notices.info(STILL_IMPORTING);
      return;
    }
    const blank = replaceBlank ? this.blankShown() : null;
    this.importing.set(true);
    try {
      const done = await this.mapCommands.importVttAsNewMap(file, options);
      this.removeBlank(blank);
      this.notices.success(importedText(done));
      this.toolSwitch.needed(vttTools(done), 'the imported map');
    } catch (e) {
      this.store.showError(uploadFailure('map', e));
    } finally {
      this.importing.set(false);
    }
  }

  /** The shown map's id when nothing is on it, so that a map file can take its place; null otherwise. */
  blankShown(): string | null {
    const map = this.store.activeMap();
    return map && mapIsBlank(map) ? map.id : null;
  }

  /**
   * Removes the blank map an import took the place of (now that the new map is shown); whether there was one. It is
   * looked at again first: a co-GM or a player may have put something on it while the file was uploading.
   */
  private removeBlank(blank: string | null): boolean {
    if (blank === null || blank === this.store.activeMapId()) {
      return false;
    }
    const map = this.store.board()?.maps.find((m) => m.id === blank);
    if (!map || !mapIsBlank(map)) {
      return false;
    }
    this.mapCommands.removeMap(blank);
    return true;
  }

  /** Makes a picture the campaign has the shown map's background, with Undo. */
  async chooseBackground(imageId: string): Promise<void> {
    const map = this.store.activeMap();
    const { withdraw } = this.choose(map?.id);
    const undoId = crypto.randomUUID();
    try {
      await this.mapCommands.setMapImageFromExisting(imageId, undoId);
    } catch {
      withdraw();
      this.store.showError('Could not set the background from the chosen image.');
      return;
    }
    this.undo.deleted(undoId, pictureChanged(map), this.pictureAgain(imageId), map?.id);
  }

  /** Removes the shown map's picture, with Undo. */
  async clearBackground(): Promise<void> {
    const map = this.store.activeMap();
    const { withdraw } = this.choose(map?.id);
    const undoId = crypto.randomUUID();
    try {
      await this.mapCommands.clearMapImage(undoId);
    } catch {
      withdraw();
      this.store.showError('Could not remove the background.');
      return;
    }
    const again = (undoId: string) =>
      void this.mapCommands
        .clearMapImage(undoId)
        .catch(() => this.store.showError('Could not remove the background.'));
    this.undo.deleted(undoId, 'Map picture removed', again, map?.id);
  }

  /**
   * Makes {@code imageId} the shown map's picture again, under a new undo id, to redo a change of the picture without
   * uploading it again (Ctrl+Shift+Z works on the map shown, the one the change was made on).
   */
  private pictureAgain(imageId: string): (undoId: string) => void {
    return (undoId) =>
      void this.mapCommands
        .setMapImageFromExisting(imageId, undoId)
        .catch(() => this.store.showError('Could not set the background again.'));
  }
}

/** Said when the original picture was asked for after the map was changed. */
export const MAP_CHANGED_SINCE =
  'The map has been changed since the upload, so its picture was left as it is.';

/** Said when a second map file is chosen while one is being imported. */
const STILL_IMPORTING = 'A map is still being imported: wait for it before importing another.';

/** The tools a Universal VTT map needs: Walls for its walls, doors and windows, Objects for its obstacles. */
export function vttTools(done: VttImported): BoardTool[] {
  return [
    ...(done.walls + done.doors + done.windows > 0 ? (['WALLS'] as const) : []),
    ...(done.obstacles ? (['OBJECTS'] as const) : []),
  ];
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
