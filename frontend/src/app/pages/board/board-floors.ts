import {
  computed,
  effect,
  inject,
  Injectable,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { builtinKey, builtinMaterial, TILE_SQUARES } from '../../backgrounds/floor-tile';
import { JustAddedTokens } from '../../core/token-maker-tab';
import { FloorTextures } from '../../backgrounds/floor-textures.service';
import { GRID_SIZE } from '../../board/pixi/board-context';
import { errorText } from '../../core/api-error';
import { BoardStore } from '../../core/board.store';
import { CampaignImages } from '../../core/commands/campaign-images';
import { FloorCommands } from '../../core/commands/floor-commands';
import { Floor, ImageInfo, LibraryImage } from '../../core/models';
import { PicturePrompt } from '../../uploads/picture-prompt.service';
import { PictureUploads } from '../../uploads/picture-uploads.service';
import { BoardSelection } from './board-selection';
import { BoardUndo } from './board-undo';

/** How a floor is laid, besides its shape, name and texture. */
export type FloorLook = Pick<
  Floor,
  'tileSquares' | 'rotation' | 'offsetX' | 'offsetY' | 'softEdge' | 'opacity'
>;

/** A floor's texture: one of the app's own, by its material, or a picture of the campaign's. */
export type FloorTexture = { material: string } | { imageId: string; name: string };

/** The fewest and most squares a repeat of a texture may cover, and the widest soft edge; as the server has them. */
export const MIN_TILE_SQUARES = 0.25;
export const MAX_TILE_SQUARES = 40;
export const MAX_SOFT_EDGE = 10;
/** How many pixels a square of a picture is taken to be, for how many squares it should cover to begin with. */
const PIXELS_PER_SQUARE = 2 * GRID_SIZE;
const DEFAULT_TEXTURE: FloorTexture = { material: 'planks' };

const PLAIN: FloorLook = {
  tileSquares: TILE_SQUARES,
  rotation: 0,
  offsetX: 0,
  offsetY: 0,
  softEdge: 0,
  opacity: 1,
};

/**
 * Laying floors on the shown map, for the GM: the texture and settings of the next one, the floor selected, and the
 * campaign's textures. The app's own textures are made here and uploaded the first time one is used, so that every floor's is an
 * ordinary picture of the campaign's. Provided by the board page.
 */
@Injectable()
export class BoardFloors {
  private readonly store = inject(BoardStore);
  private readonly images = inject(CampaignImages);
  private readonly pictures = inject(PictureUploads);
  private readonly prompt = inject(PicturePrompt);
  private readonly maker = inject(FloorTextures);
  private readonly commands = inject(FloorCommands);
  private readonly selection = inject(BoardSelection);
  private readonly undo = inject(BoardUndo);

  /** The texture of the next floor. */
  readonly nextTexture = signal<FloorTexture>(DEFAULT_TEXTURE);
  /** The settings of the next floor. */
  readonly nextLook = signal<FloorLook>(PLAIN);

  /** The campaign's floor pictures, newest first; null until they have been asked for. */
  readonly textures = signal<readonly ImageInfo[] | null>(null);
  private loading: Promise<void> | null = null;
  /** The textures of the app's own being made, by key, so that one is made once. */
  private readonly made = new Map<string, Promise<string>>();
  /** The name of a texture being made or uploaded, to tell what is waited for. */
  readonly busy = signal<string | null>(null);

  /**
   * Why what was asked last was refused (a floor drawn, a texture deleted); null once a floor is laid, or another map
   * is shown.
   */
  readonly refusal = linkedSignal<unknown, string | null>({
    source: this.store.activeMapId,
    computation: () => null,
  });

  /** The map's floors, the top one first. */
  readonly topFirst = computed(() => [...(this.store.activeMap()?.floors ?? [])].reverse());

  /** The floor selected; none once another map is shown, or the view changes. */
  readonly selectedId = linkedSignal<unknown, string | null>({
    source: () => [this.store.activeMapId(), this.store.seesAsGm()],
    computation: () => null,
  });
  readonly selected = computed(
    () => this.topFirst().find((floor) => floor.id === this.selectedId()) ?? null,
  );

  /** The settings shown: the selected floor's, or the next one's. */
  readonly look = computed<FloorLook>(() => this.selected() ?? this.nextLook());

  /** The texture shown as picked: the selected floor's, or the next one's. */
  readonly texture = computed<FloorTexture>(() => {
    const floor = this.selected();
    if (!floor) {
      return this.nextTexture();
    }
    const image = this.textures()?.find((i) => i.id === floor.imageId);
    const material = image?.builtin ? builtinMaterial(image.builtin) : null;
    return material
      ? { material: material.id }
      : { imageId: floor.imageId, name: image?.name ?? '' };
  });

  constructor() {
    // A token or object selected takes the selection from a floor, as from each other.
    effect(() => {
      if (this.selection.selectedId() || this.selection.selectedObjectId()) {
        untracked(() => this.selectedId.set(null));
      }
    });
    // Textures added in another tab, by the picture tool, are among those to choose.
    const added = inject(JustAddedTokens);
    effect(() => {
      if (added.times() && untracked(this.textures)) {
        untracked(() => void this.refreshTextures());
      }
    });
  }

  /** Loads the campaign's floor pictures, the first time. */
  ensureTextures(): Promise<void> {
    this.loading ??= this.images
      .listFloorImages()
      .then((images) => this.textures.set(images))
      .catch(() => {
        this.loading = null; // asked for again next time
      });
    return this.loading;
  }

  /**
   * Loads the campaign's floor pictures again, as another GM may have added or deleted some since: each time the
   * Floors section is shown.
   */
  refreshTextures(): Promise<void> {
    this.loading = this.images
      .listFloorImages()
      .then((images) => this.textures.set(images))
      .catch(() => {
        this.loading = null; // the list shown stays; asked for again next time
      });
    return this.loading;
  }

  /**
   * Picks one of the campaign's own textures from the palette, once a fresh list says it is still there: another GM
   * may have deleted it since the list was loaded. Gone, it leaves the palette and the texture picked before stays.
   */
  async pickOwn(image: ImageInfo): Promise<void> {
    this.refusal.set(null);
    await this.refreshTextures();
    if (this.textures() && !this.textures()!.some((i) => i.id === image.id)) {
      this.refusal.set(
        `${image.name} is no longer one of the campaign's textures: it was deleted.`,
      );
      return;
    }
    await this.pick({ imageId: image.id, name: image.name });
  }

  select(id: string | null): void {
    if (id) {
      this.selection.selectToken(null);
      void this.ensureTextures();
    }
    this.selectedId.set(id);
  }

  /** Lays a floor with these corners (x and y of each in turn) with the texture and settings of the next one. */
  async lay(points: number[]): Promise<void> {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.refusal.set(null);
    // As they are now: making the texture may take a moment, in which another may be picked or another map shown.
    const texture = this.nextTexture();
    const look = this.nextLook();
    const imageId = await this.imageOf(texture);
    if (!imageId) {
      return;
    }
    const id = crypto.randomUUID();
    this.commands.addFloor({ id, name: nameOf(texture), points, imageId, ...look }, mapId);
    this.undo.rememberAdded('remove-floors', [id], mapId);
  }

  /** The selected floor, or another, gets other corners. */
  reshape(id: string, points: number[]): void {
    const floor = this.topFirst().find((f) => f.id === id);
    this.refusal.set(null);
    if (floor) {
      this.update(floor, { points });
    }
  }

  /** Changes the settings of the selected floor, or else of the next one. */
  setLook(look: Partial<FloorLook>): void {
    const floor = this.selected();
    if (floor) {
      this.update(floor, look);
    } else {
      this.nextLook.update((next) => ({ ...next, ...look }));
    }
  }

  rename(id: string, name: string): void {
    const floor = this.topFirst().find((f) => f.id === id);
    const trimmed = name.trim().slice(0, 50);
    if (floor && trimmed) {
      this.update(floor, { name: trimmed });
    }
  }

  /** Picks a texture for the selected floor, or else for the next one; it then covers as many squares as suits it. */
  async pick(texture: FloorTexture): Promise<void> {
    const floor = this.selected();
    if (!floor) {
      this.nextTexture.set(texture);
      const tileSquares = await this.squaresOf(texture);
      if (this.nextTexture() === texture) {
        this.nextLook.update((next) => ({ ...next, tileSquares }));
      }
      return;
    }
    const imageId = await this.imageOf(texture);
    const tileSquares = await this.squaresOf(texture);
    const now = this.topFirst().find((f) => f.id === floor.id);
    if (imageId && now && !this.store.boardIsCurrent()) {
      // The whole floor is sent, which the board here may have as it was.
      this.store.showError('The board was not loaded just then. Choose the texture again.');
    } else if (imageId && now) {
      // A name that was only the old texture's follows.
      const image = this.textures()?.find((i) => i.id === now.imageId);
      const name = image && now.name === image.name ? nameOf(texture) : now.name;
      this.update(now, { imageId, tileSquares, name });
    }
  }

  /** Uploads a picture as a texture, and picks it. */
  async upload(picked: File): Promise<void> {
    const file = this.prompt.shows() ? await this.prompt.choose(picked, 'FLOOR') : picked;
    if (!file) {
      return;
    }
    const name = file.name.replace(/\.[^.]*$/, '') || 'Texture';
    const remember = (id: string) =>
      this.remember({
        id,
        name,
        folder: '',
        type: 'FLOOR',
        contentType: file.type,
        createdAt: new Date().toISOString(),
      });
    const imageId = await this.waitFor(name, () =>
      this.pictures.upload(file, 'FLOOR', (original, small) => {
        remember(original);
        this.swapTexture(small, { imageId: original, name });
        return true; // among the textures at least
      }),
    );
    if (imageId) {
      remember(imageId);
      await this.pick({ imageId, name });
    }
  }

  /** Gives the floors that have a texture, on any map, and the next floor, another of the same size in pixels. */
  private swapTexture(from: string, texture: { imageId: string; name: string }): void {
    for (const { id: mapId, floors } of this.store.board()?.maps ?? []) {
      for (const floor of (floors ?? []).filter((f) => f.imageId === from)) {
        this.commands.updateFloor({ ...floor, imageId: texture.imageId }, mapId);
        this.undo.floorEdited(floor, mapId);
      }
    }
    const next = this.nextTexture();
    if ('imageId' in next && next.imageId === from) {
      this.nextTexture.set(texture);
    }
  }

  /** Copies a picture of the image library to the campaign as a texture, and picks it. */
  async useLibrary(picture: LibraryImage): Promise<void> {
    const image = await this.waitFor(picture.name, () =>
      this.images.useLibraryImage(picture, 'FLOOR'),
    );
    if (image) {
      this.remember(image);
      await this.pick({ imageId: image.id, name: image.name });
    }
  }

  /**
   * Deletes one of the campaign's own textures. The server refuses while a floor on any map has it, and the panel says
   * why; the next floor gets the default texture if it was to have this one.
   */
  async deleteTexture(image: ImageInfo): Promise<void> {
    this.refusal.set(null);
    try {
      await this.images.deleteFloorTexture(image.id);
    } catch (e) {
      this.refusal.set(errorText(e, `Could not delete the texture ${image.name}.`));
      return;
    }
    this.textures.update((list) => list?.filter((i) => i.id !== image.id) ?? list);
    const next = this.nextTexture();
    if ('imageId' in next && next.imageId === image.id) {
      this.nextTexture.set(DEFAULT_TEXTURE);
    }
  }

  /** Deletes a floor, which can be undone. */
  remove(floor: Floor): void {
    const send = (undoId: string) => this.commands.removeFloor(floor.id, undoId);
    const undoId = crypto.randomUUID();
    send(undoId);
    this.undo.deleted(undoId, `${floor.name} deleted`, send);
    if (this.selectedId() === floor.id) {
      this.selectedId.set(null);
    }
  }

  /** Restacks the map's floors, the top one first. */
  reorder(topFirst: string[]): void {
    this.commands.reorderFloors(topFirst);
  }

  private update(floor: Floor, change: Partial<Floor>): void {
    const changed = { ...floor, ...change };
    if (JSON.stringify(changed) !== JSON.stringify(floor)) {
      this.commands.updateFloor(changed);
      this.undo.floorEdited(floor);
    }
  }

  private remember(image: ImageInfo): void {
    this.textures.update((all) => [image, ...(all ?? []).filter((i) => i.id !== image.id)]);
  }

  /** The campaign's picture of a texture; one of the app's own is made now, if it has not been. Null when that fails. */
  private async imageOf(texture: FloorTexture): Promise<string | null> {
    if ('imageId' in texture) {
      return texture.imageId;
    }
    await this.ensureTextures();
    const key = builtinKey(texture.material);
    const present = this.textures()?.find((i) => i.builtin === key);
    if (present) {
      return present.id;
    }
    let making = this.made.get(key);
    if (!making) {
      making = this.make(texture.material, key);
      this.made.set(key, making);
      making.catch(() => this.made.delete(key));
    }
    const wait = making;
    return this.waitFor(nameOf(texture), () => wait);
  }

  private async make(material: string, key: string): Promise<string> {
    const file = await this.maker.make(material);
    const id = await this.images.uploadFloorTexture(file, key);
    this.remember({
      id,
      name: nameOf({ material }),
      folder: 'Floors',
      type: 'FLOOR',
      contentType: file.type,
      createdAt: new Date().toISOString(),
      builtin: key,
    });
    return id;
  }

  /** Says what is waited for; null, with the reason told, when it fails. */
  private async waitFor<T>(name: string, work: () => Promise<T>): Promise<T | null> {
    this.busy.set(name);
    try {
      return await work();
    } catch (e) {
      this.store.showError(errorText(e, `Could not get the texture ${name}.`));
      return null;
    } finally {
      this.busy.set(null);
    }
  }

  /** How many squares a repeat of the texture should cover to begin with. */
  private async squaresOf(texture: FloorTexture): Promise<number> {
    if ('material' in texture) {
      return TILE_SQUARES;
    }
    try {
      const width = await this.maker.widthOf(this.store.imageUrl(texture.imageId));
      return Math.min(MAX_TILE_SQUARES, Math.max(1, Math.round(width / PIXELS_PER_SQUARE)));
    } catch {
      return 4;
    }
  }
}

/** What a floor is called after its texture. */
function nameOf(texture: FloorTexture): string {
  const name =
    'material' in texture
      ? builtinMaterial(builtinKey(texture.material))?.label
      : texture.name.trim().slice(0, 50);
  return name || 'Floor';
}
