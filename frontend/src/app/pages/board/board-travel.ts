import { computed, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { BoardStore } from '../../core/board.store';
import { CampaignImages } from '../../core/commands/campaign-images';
import { imageSize, imageSizeFromUrl } from '../../core/commands/map-commands';
import { moveHides, TravelCommands } from '../../core/commands/travel-commands';
import { hexCenter, isHexes } from '../../core/hexes';
import {
  TravelEncounter,
  TravelParty,
  TravelPicture,
  TravelRules,
  TravelSite,
  TravelTimes,
} from '../../core/models';
import type { Point } from '../../core/point';
import { ToolSwitch } from '../../core/tool-switch';
import { failure, uploadFailure } from '../../core/upload-failure';
import { HexFacts, hexFacts } from '../../travel/hex-facts';
import { Land } from '../../travel/land';
import { LandGrid } from '../../travel/land-grid';
import { PictureSize, pictureOver } from '../../travel/paint-over';
import { siteName } from '../../travel/site-kinds';
import { NoticeService } from '../../ui/notices';
import { BoardUndo } from './board-undo';
import { lazyBoardView } from './board-view';

/** What the GM changes of a site in its window: all but which it is and where. */
export type SiteEdit = Partial<Omit<TravelSite, 'id' | 'hex' | 'place'>>;

/**
 * The travel map shown: the hex picked on it, the site to be moved, the sites' open windows, and what the GM
 * does with the party, the sites and what is explored, each of which can be undone. Provided by the board page.
 */
@Injectable()
export class BoardTravel {
  private readonly store = inject(BoardStore);
  private readonly commands = inject(TravelCommands);
  private readonly images = inject(CampaignImages);
  private readonly tools = inject(ToolSwitch);
  private readonly undo = inject(BoardUndo);
  private readonly notices = inject(NoticeService);
  private readonly view = lazyBoardView();

  /** The travel map shown; null while another map is. */
  readonly travel = computed(() => this.store.activeMap()?.travel ?? null);
  /** Whether the viewer changes the map: the GM in their own view, while the campaign has travel maps. */
  readonly mayChange = computed(() => this.store.seesAsGm() && this.tools.has('TRAVEL'));
  readonly isGm = this.store.seesAsGm;

  /** The map shown and the view it is shown in: what is picked, placed or open goes when either changes. */
  private readonly shown = () => [this.store.activeMapId(), this.store.viewAsPlayers()];

  /** The hex clicked, told about in a card beside it; null for none. */
  readonly pickedHex = linkedSignal<unknown, number | null>({
    source: this.shown,
    computation: () => null,
  });
  /** GM: the site to be moved to the next hex clicked; null for none. */
  readonly placing = linkedSignal<unknown, { readonly siteId: string } | null>({
    source: () => [this.shown(), this.mayChange()],
    computation: () => null,
  });
  /** The sites whose windows are open, in the order they were opened, and from back to front. */
  private readonly openIds = linkedSignal<unknown, readonly string[]>({
    source: this.shown,
    computation: () => [],
  });
  private readonly stack = signal<readonly string[]>([]);
  /** The site put on the map last, whose window opens with the cursor in its name. */
  readonly newSiteId = signal<string | null>(null);

  /** Whether the GM has the Paint section open, where no hex is picked: its card would send the party off. */
  readonly painting = signal(false);

  readonly picked = computed(() => this.factsOf(this.pickedHex()));
  /** What the Travel section tells about: the hex picked, or else the one the party is in. */
  readonly here = computed(() => this.picked() ?? this.factsOf(this.travel()?.party.hex ?? null));
  readonly openSites = computed(() =>
    this.openIds()
      .map((id) => this.site(id))
      .filter((site) => site !== null),
  );

  /** Where the middle of a hex of the map shown is, in board pixels. */
  centerOf(hex: number): Point | null {
    const grid = this.grid();
    return grid && hexCenter(grid.shape, grid.hex(hex));
  }

  private grid(): LandGrid | null {
    const map = this.store.activeMap();
    return map?.travel && isHexes(map.gridShape)
      ? new LandGrid(map.gridShape, map.travel.columns, map.travel.rows)
      : null;
  }

  private factsOf(hex: number | null): HexFacts | null {
    const travel = this.travel();
    return travel && hex !== null && hex < travel.columns * travel.rows
      ? hexFacts(travel, hex)
      : null;
  }

  private site(id: string): TravelSite | null {
    return this.travel()?.sites.find((site) => site.id === id) ?? null;
  }

  /** A hex was double-clicked: its site opens, and nothing else happens. */
  openHex(hex: number): void {
    const site = this.factsOf(hex)?.site;
    if (site) {
      this.open(site.id);
    }
  }

  /** Brings a site into the middle of the view, its hex picked as if clicked: the card tells the way there. */
  showSite(id: string): void {
    const site = this.site(id);
    const center = site && this.centerOf(site.hex);
    if (site && center) {
      this.view().centerOn(center.x, center.y);
      if (!this.placing()) {
        this.pickHex(site.hex);
      }
    }
  }

  /** A hex was clicked: its card opens, but not while the land is painted. */
  pickHex(hex: number | null): void {
    if (!this.painting()) {
      this.pickedHex.set(hex);
    }
  }

  // The party, and what is explored.

  /** GM: puts the party in a hex, which explores what is around it. No time passes. */
  placeParty(hex: number): void {
    const travel = this.travel();
    if (travel) {
      this.pickedHex.set(null);
      this.doStep(
        { does: 'party', hex, unexplore: null },
        travel.party.hex === null ? 'The party starts here' : 'The party was placed here',
      );
    }
  }

  /** GM: hexes were marked as explored, or as not, in one stroke. */
  explore(mapId: string, hexes: readonly number[], explored: boolean): void {
    const count = hexes.length === 1 ? '1 hex' : `${hexes.length} hexes`;
    this.undo.travel(
      mapId,
      { does: 'explore', hexes, explored },
      `${count} marked as ${explored ? 'explored' : 'unexplored'}`,
    );
  }

  setExploredAround(exploredAround: number): void {
    this.setRules({ exploredAround });
  }

  /** GM: how long the hexes take, those left out as they are. */
  setTimes(change: Partial<TravelTimes>): void {
    const times = this.travel()?.rules?.times;
    if (times) {
      this.setRules({ times: { ...times, ...change } });
    }
  }

  /** GM: what the party may meet on the way. */
  setEncounters(encounters: TravelEncounter[]): void {
    this.setRules({ encounters });
  }

  private setRules(change: Partial<TravelRules>): void {
    const rules = this.travel()?.rules;
    if (rules) {
      this.withMap((mapId) => this.commands.setRules(mapId, { ...rules, ...change }));
    }
  }

  setPartyLook(look: Partial<Pick<TravelParty, 'name' | 'imageId'>>): void {
    const party = this.travel()?.party;
    if (party) {
      const { name, imageId } = { ...party, ...look };
      this.withMap((mapId) => this.commands.setPartyLook(mapId, { name, imageId }));
    }
  }

  /** Uploads a picture file and makes it the party's, on the map shown as it was picked. */
  async setPartyPicture(file: File): Promise<void> {
    const mapId = this.store.activeMap()?.id;
    try {
      const imageId = await this.images.uploadImage(file, 'TOKEN');
      const party = this.store.board()?.maps.find((map) => map.id === mapId)?.travel?.party;
      if (mapId && party) {
        this.commands.setPartyLook(mapId, { name: party.name, imageId });
      }
    } catch (e) {
      this.store.showError(uploadFailure('party picture', e));
    }
  }

  // The picture the map is painted over.

  /** GM: uploads a picture file to paint the map shown over. */
  async uploadPicture(file: File): Promise<void> {
    const mapId = this.store.activeMap()?.id;
    try {
      const size = await imageSize(file);
      const imageId = await this.images.uploadImage(file, 'BACKGROUND');
      await this.paintOver(mapId, imageId, size);
    } catch (e) {
      this.store.showError(uploadFailure('picture', e));
    }
  }

  /** GM: paints the map shown over one of the campaign's pictures. */
  async choosePicture(imageId: string): Promise<void> {
    const mapId = this.store.activeMap()?.id;
    try {
      const size = await imageSizeFromUrl(this.store.imageUrl(imageId));
      await this.paintOver(mapId, imageId, size);
    } catch (e) {
      this.store.showError(failure('use the picture', e));
    }
  }

  /** Puts a picture on the map while it is still shown: where the one before lay when it is as large, else fitted. */
  private async paintOver(
    mapId: string | undefined,
    imageId: string,
    size: PictureSize,
  ): Promise<void> {
    const before = this.travel()?.picture;
    const old = before?.imageId
      ? await imageSizeFromUrl(this.store.imageUrl(before.imageId)).catch(() => null)
      : null;
    const grid = this.grid();
    if (mapId && grid && mapId === this.store.activeMap()?.id) {
      const same = before && old?.width === size.width && old.height === size.height;
      this.commands.setPicture(
        mapId,
        same ? { ...before, imageId } : pictureOver(grid, imageId, size),
      );
    }
  }

  /** GM: scales or moves the picture under the hexes. */
  placePicture(change: Partial<Omit<TravelPicture, 'imageId'>>): void {
    const picture = this.travel()?.picture;
    if (picture) {
      this.withMap((mapId) => this.commands.setPicture(mapId, { ...picture, ...change }));
    }
  }

  /** GM: paints on without the picture; the notice's Undo brings it back. */
  removePicture(): void {
    const picture = this.travel()?.picture;
    if (picture) {
      this.withMap((mapId) => {
        this.commands.setPicture(mapId, { ...picture, imageId: null });
        this.notices.info('The picture is gone from under the hexes.', {
          label: 'Undo',
          run: () => this.commands.setPicture(mapId, picture),
        });
      });
    }
  }

  // The sites.

  /** GM: the site given moves to the next hex clicked; the same again puts the tool away. */
  startPlacing(siteId: string): void {
    const now = this.placing();
    this.pickedHex.set(null);
    this.placing.set(now?.siteId === siteId ? null : { siteId });
  }

  /** Lets go of the site to be put somewhere, or else of the hex picked. Whether there was either. */
  escape(): boolean {
    if (this.placing()) {
      this.placing.set(null);
      return true;
    }
    if (this.pickedHex() !== null) {
      this.pickedHex.set(null);
      return true;
    }
    return false;
  }

  /** GM: puts a new site in the hex, at a place in it (0: its middle), and opens it; or moves there the one being moved. */
  placeSite(hex: number, place = 0): void {
    const travel = this.travel();
    if (!travel || !this.mayChange()) {
      return;
    }
    const moved = this.placing()?.siteId ?? null;
    if (this.isTaken(hex, moved)) {
      return;
    }
    this.placing.set(null);
    this.pickedHex.set(null);
    if (moved) {
      this.moveSite(moved, hex, place);
      return;
    }
    const id = crypto.randomUUID();
    this.doStep({
      does: 'site',
      id,
      site: {
        id,
        hex,
        place,
        type: 'VILLAGE',
        name: '',
        playerText: '',
        gmText: '',
        // The players would see it at once in a hex they have explored: the GM shows it when it is ready.
        hidden: Land.of(travel).isExplored(hex),
        localMapId: null,
      },
    });
    this.newSiteId.set(id);
    this.open(id);
  }

  /**
   * GM: moves a site to a hex, at a place in it. Moving never shows the players a site they have not seen: one that
   * comes to a hex they have explored, from one they have not, is hidden until the GM shows it.
   */
  moveSite(id: string, hex: number, place: number): void {
    const travel = this.travel();
    const site = this.site(id);
    if (!travel || !site || !this.mayChange() || this.isTaken(hex, id)) {
      return;
    }
    if (site.hex === hex && site.place === place) {
      return;
    }
    this.doStep(
      { does: 'move', id, hex, place },
      moveHides(travel, site, hex)
        ? `${siteName(site)} moved, and hidden: the players have explored that hex.`
        : `${siteName(site)} moved`,
    );
  }

  /** Whether another site than {@code except} is in the hex, which the GM is then told. */
  private isTaken(hex: number, except: string | null): boolean {
    const there = this.travel()?.sites.find((site) => site.hex === hex);
    if (!there || there.id === except) {
      return false;
    }
    this.notices.info(`${siteName(there)} is in that hex already. A hex has one site at most.`);
    return true;
  }

  open(id: string): void {
    this.pickedHex.set(null);
    this.openIds.update((ids) => (ids.includes(id) ? ids : [...ids, id]));
    this.bringToFront(id);
  }

  close(id: string): void {
    this.commands.flushSite(id);
    this.openIds.update((ids) => ids.filter((open) => open !== id));
    this.stack.update((ids) => ids.filter((open) => open !== id));
  }

  bringToFront(id: string): void {
    if (this.stack().at(-1) !== id) {
      this.stack.update((ids) => [...ids.filter((open) => open !== id), id]);
    }
  }

  /** How far forward a site's window lies among those open: 0 for the one furthest back. */
  depthOf(id: string): number {
    return Math.max(0, this.stack().indexOf(id));
  }

  /** GM: changes what a site is, says or leads to. */
  editSite(id: string, edit: SiteEdit): void {
    const site = this.site(id);
    if (site) {
      this.withMap((mapId) => this.commands.saveSite(mapId, { ...site, ...edit }));
    }
  }

  /** Sends what the GM typed last of a site at once, rather than when the pause between sends is over. */
  flush(id: string): void {
    this.commands.flushSite(id);
  }

  /** GM: deletes a site at once; the notice's Undo, or Ctrl+Z, brings it back. */
  deleteSite(id: string): void {
    const site = this.site(id);
    if (site) {
      this.close(id);
      this.doStep({ does: 'site', id, site: null }, `${siteName(site)} deleted`);
    }
  }

  private doStep(step: Parameters<BoardUndo['travel']>[1], told?: string): void {
    this.withMap((mapId) => this.undo.travel(mapId, step, told));
  }

  private withMap(act: (mapId: string) => void): void {
    const map = this.store.activeMap();
    if (map?.travel) {
      act(map.id);
    }
  }
}
