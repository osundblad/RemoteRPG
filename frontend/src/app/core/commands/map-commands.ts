import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CampaignApiService } from '../campaign-api.service';
import { withMapOrder } from '../board-state';
import {
  BoardGrowth,
  GridShape,
  MapLight,
  PlacementArea,
  SquareScale,
  TokenSnap,
  VttDocument,
  VttImported,
  VttImportOptions,
  ElevationLimits,
} from '../models';
import { BoardStore } from '../board.store';
import { CampaignImages } from './campaign-images';

/**
 * GM: the campaign's maps and the settings of the shown one: its picture, grid, size, fog of war and where new
 * things are put.
 */
@Injectable({ providedIn: 'root' })
export class MapCommands {
  private readonly store = inject(BoardStore);
  private readonly campaignApi = inject(CampaignApiService);
  private readonly campaignImages = inject(CampaignImages);

  addMap(name = ''): void {
    this.store.expectNewMap();
    this.store.send('maps/add', { name });
  }

  renameMap(mapId: string, name: string): void {
    this.store.send(`map/${mapId}/rename`, { name });
  }

  /** Puts the map tabs in a new order; {@code leftFirst} lists every map. */
  reorderMaps(leftFirst: string[]): void {
    this.store.updateBoard((board) => withMapOrder(board, leftFirst));
    this.store.send('maps/reorder', { mapIds: leftFirst });
  }

  /** Shows a map to the players, or hides it again. */
  setMapRevealed(mapId: string, revealed: boolean): void {
    this.store.send(`map/${mapId}/reveal`, { revealed });
  }

  removeMap(mapId: string): void {
    this.store.send(`map/${mapId}/remove`);
  }

  /** Fog of war options of the shown map. */
  updateFogSettings(fogEnabled: boolean, autoRecalculateFog: boolean): void {
    this.store.sendToMap('fog-settings', { fogEnabled, autoRecalculateFog });
  }

  /** Sets whether what a PC sees on its way is explored too, while the shown map's fog follows the PCs by itself. */
  setExploreAlongWay(exploreAlongWay: boolean): void {
    const map = this.store.activeMap();
    if (map) {
      const { fogEnabled, autoRecalculateFog } = map;
      this.store.sendToMap('fog-settings', { fogEnabled, autoRecalculateFog, exploreAlongWay });
    }
  }

  /** Sets the vision, in squares, PCs on the shown map get when their vision is activated. */
  setDefaultVision(visionRadius: number): void {
    this.store.sendToMap('default-vision', { visionRadius });
  }

  /** Sets whether the shown map is dark, and how it looks and what the PCs see then. */
  setMapLight(light: MapLight): void {
    this.store.sendToMap('light', light);
  }

  /** Draws the shown map with Dyson hatching in the rock outside its walls, or without, for everybody. */
  setHatching(on: boolean): void {
    this.store.sendToMap('hatching', { on });
  }

  /** The color the shown map's hatching is drawn in, as #rrggbb; null for the colors of the walls. */
  setHatchingColor(color: string | null): void {
    this.store.sendToMap('hatching-color', { color });
  }

  /** How long a square of the shown map is, for everybody; null for the campaign's. */
  setScale(scale: SquareScale | null): void {
    this.store.sendToMap('scale', { scale });
  }

  /** Where tokens may be put down on the shown map, for everybody. */
  setTokenSnap(tokenSnap: TokenSnap): void {
    this.store.sendToMap('token-snap', { tokenSnap });
  }

  /** Whether walls stop the tokens the players drag across them on the shown map. */
  setWallsStopTokens(wallsStopTokens: boolean): void {
    this.store.sendToMap('walls-stop-tokens', { wallsStopTokens });
  }

  /** Whether the players' tokens go round the walls that stop them on the shown map. */
  setWallsRouteTokens(wallsRouteTokens: boolean): void {
    this.store.sendToMap('walls-stop-tokens', { wallsRouteTokens });
  }

  /**
   * How far above and below the ground the PCs/NPCs on the map (the shown one unless named) may go, in squares, for
   * everybody; a limit left out stays as it is, so one sent right after the other does not undo it. The server moves
   * those within the old limits into the new ones.
   */
  setElevationLimits(limits: ElevationLimits, mapId?: string): void {
    this.store.sendToMap('elevation-limits', limits, mapId);
  }

  /**
   * GM: makes a map's grid squares or hexes, for everybody. Without {@code restore} the server moves its PCs/NPCs into
   * the new grid (when tokens may not land anywhere on it); with it (the GM's Undo of such a change), those tokens go
   * back exactly where they were and none other moves.
   */
  setGridShape(
    gridShape: GridShape,
    restore: { tokenId: string; x: number; y: number }[] | null = null,
    mapId?: string,
  ): void {
    this.store.sendToMap('grid-shape', { gridShape, restore }, mapId);
  }

  /** Shows or hides the grid over the shown map, for everybody. */
  setGridVisible(visible: boolean): void {
    this.store.sendToMap('grid', { visible });
  }

  /** Scales the picture of the shown map, or another (1 = natural size); see {@link BoardStore.sendThrottled}. */
  setImageScale(scale: number, mapId?: string): void {
    this.store.sendThrottled('image-scale', { scale }, mapId);
  }

  /** Sets how strongly the grid shows over the shown map (0.05 to 1); see {@link BoardStore.sendThrottled}. */
  setGridOpacity(opacity: number): void {
    this.store.sendThrottled('grid-opacity', { opacity });
  }

  /** Moves the picture of the shown map, or another, on its board, in pixels; see {@link BoardStore.sendThrottled}. */
  setImageOffset(x: number, y: number, mapId?: string): void {
    this.store.sendThrottled('image-offset', { x, y }, mapId);
  }

  /** Sets the color of the grid lines over the shown map, for everybody. */
  setGridColor(color: string): void {
    this.store.sendToMap('grid-color', { color });
  }

  /** Sets the color of the shown map's board where the picture does not cover it, for everybody. */
  setBackgroundColor(color: string): void {
    this.store.sendToMap('background-color', { color });
  }

  /** Grows or shrinks the shown map's board by whole squares on each side. */
  growMap(sides: BoardGrowth): void {
    this.store.sendToMap('size', sides);
  }

  /**
   * Fits the shown map's board to its picture as it lies now: the scale and offset still waiting for the pause between
   * sends go out first, so the server fits the picture the GM sees.
   */
  fitBoardToPicture(): void {
    const mapId = this.store.activeMap()?.id;
    if (mapId) {
      const waiting = [`map/${mapId}/image-scale`, `map/${mapId}/image-offset`];
      this.store.flushThrottled((key) => waiting.includes(key));
      this.store.sendToMap('fit-to-picture', {}, mapId);
    }
  }

  /**
   * Uploads a picture and makes it the background of a map, the shown one unless another is named; the board takes
   * the picture's size. With an undo id, the server keeps the picture before and the board for the GM's Undo. Resolves
   * to the stored picture's id, or to null when it was {@code stillWanted} no more once uploaded, and so was not set.
   */
  async setMapImage(file: File, mapId?: string, undoId?: string): Promise<string>;
  async setMapImage(
    file: File,
    mapId: string | undefined,
    undoId: string | undefined,
    stillWanted: () => boolean,
  ): Promise<string | null>;
  async setMapImage(
    file: File,
    mapId: string = this.store.requireMapId(),
    undoId?: string,
    stillWanted = () => true,
  ): Promise<string | null> {
    const sessionId = this.store.requireSessionId();
    const { width, height } = await imageSize(file);
    if (this.store.me()?.sessionId !== sessionId) {
      throw new Error('the campaign it was chosen in is no longer open');
    }
    const imageId = await this.campaignImages.uploadImage(file, 'BACKGROUND');
    if (!stillWanted()) {
      return null;
    }
    await firstValueFrom(
      this.campaignApi.setMapImage(sessionId, mapId, imageId, width, height, undoId),
    );
    return imageId;
  }

  /**
   * Reuses an already stored background image as the shown map's background (no re-upload); with an undo id, as
   * {@link setMapImage}.
   */
  async setMapImageFromExisting(
    imageId: string,
    undoId?: string,
    stillWanted = () => true,
  ): Promise<boolean> {
    const sessionId = this.store.requireSessionId();
    const mapId = this.store.requireMapId();
    const { width, height } = await imageSizeFromUrl(this.store.imageUrl(imageId));
    if (!stillWanted()) {
      return false;
    }
    await firstValueFrom(
      this.campaignApi.setMapImage(sessionId, mapId, imageId, width, height, undoId),
    );
    return true;
  }

  /**
   * Puts a stored picture on a map in place of one of the same size in pixels, which {@code width} and {@code height}
   * are; with an undo id, as {@link setMapImage}. The picture and the board are placed as for any new picture.
   */
  async swapMapImage(
    mapId: string,
    imageId: string,
    { width, height }: { width: number; height: number },
    undoId: string,
  ): Promise<void> {
    await firstValueFrom(
      this.campaignApi.setMapImage(
        this.store.requireSessionId(),
        mapId,
        imageId,
        width,
        height,
        undoId,
      ),
    );
  }

  /**
   * Makes a new map of a Universal VTT file (dd2vtt, or a zip with one) and shows it; says how much there was. A file
   * that cannot be used leaves no map behind.
   */
  async importVttAsNewMap(file: File, options: VttImportOptions): Promise<VttImported> {
    const { mapId, imported } = await firstValueFrom(
      this.campaignApi.importVttAsNewMap(this.store.requireSessionId(), file, options),
    );
    this.store.openMap(mapId);
    return imported;
  }

  /** A map as a file of our own. */
  exportMap(mapId: string, npcs: boolean, pcs: boolean): Promise<Blob> {
    return firstValueFrom(
      this.campaignApi.exportMap(this.store.requireSessionId(), mapId, npcs, pcs),
    );
  }

  /** A map for a Universal VTT file, but for its picture. */
  exportVtt(mapId: string, hidden: boolean): Promise<VttDocument> {
    return firstValueFrom(this.campaignApi.exportVtt(this.store.requireSessionId(), mapId, hidden));
  }

  /** Adds the map of a file of our own to the campaign, and shows it; the new map's id. */
  async importMap(file: File): Promise<string> {
    const { mapId } = await firstValueFrom(
      this.campaignApi.importMap(this.store.requireSessionId(), file),
    );
    this.store.openMap(mapId);
    return mapId;
  }

  /** Removes the shown map's background picture; the board keeps its size. With an undo id, the GM can put it back. */
  async clearMapImage(undoId?: string): Promise<void> {
    await firstValueFrom(
      this.campaignApi.clearMapImage(
        this.store.requireSessionId(),
        this.store.requireMapId(),
        undoId,
      ),
    );
  }

  /** GM: where the shown map puts new PCs, NPCs and objects; null for the default area. */
  setPlacementAreas(areas: {
    pcArea: PlacementArea | null;
    npcArea: PlacementArea | null;
    objectArea: PlacementArea | null;
  }): void {
    this.store.sendToMap('placement-areas', areas);
  }
}

/** The board is as large as the map image, which the server needs to know for the fog bitmaps. */
export async function imageSize(file: File): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

/** The natural size of an already stored image, read from its URL, for reusing it as a background. */
export function imageSizeFromUrl(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('Could not load image'));
    image.src = url;
  });
}
