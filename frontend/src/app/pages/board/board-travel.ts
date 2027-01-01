import {
  computed,
  effect,
  inject,
  Injectable,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { BoardStore, UnsavedWhy } from '../../core/board.store';
import { durationText } from '../../core/game-time';
import { imageSize, imageSizeFromUrl } from '../../core/commands/map-commands';
import { moveHides, SiteTexts, TravelCommands } from '../../core/commands/travel-commands';
import { hexCenter, isHexes } from '../../core/hexes';
import { NUMBERED_ORDER } from '../../core/name-order';
import { namesText } from '../../board/pc-arrival';
import {
  ImportableToken,
  MapState,
  TravelEncounter,
  Token,
  TravelParty,
  TravelPartyKind,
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
import { pictureOver } from '../../travel/paint-over';
import { firstParty, partyById, partyOf, peopleIn } from '../../travel/parties';
import {
  LARGE_MAP_BYTES,
  PicturePlace,
  PictureUploads,
  PutPicture,
} from '../../uploads/picture-uploads.service';
import { siteName } from '../../travel/site-kinds';
import { NoticeService } from '../../ui/notices';
import type { Settled } from '../../ui/unsaved-text';
import { BoardUndo } from './board-undo';
import { lazyBoardView } from './board-view';

/** What the GM changes of a site in its window: all but which it is, where, and whether it is hidden. */
export type SiteEdit = Partial<Omit<TravelSite, 'id' | 'hex' | 'place' | 'hidden'>>;

/**
 * The travel map shown: the hex picked on it, the site to be moved, the sites' open windows, and what the GM
 * does with the party, the sites and what is explored, each of which can be undone. Provided by the board page.
 */
@Injectable()
export class BoardTravel {
  private readonly store = inject(BoardStore);
  private readonly commands = inject(TravelCommands);
  private readonly pictures = inject(PictureUploads);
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

  /** The PCs and NPCs kept in the parties of the travel map shown: its own tokens, which stand nowhere on it. */
  readonly kept = computed<readonly Token[]>(() => {
    const map = this.store.activeMap();
    return map?.travel ? (map.tokens ?? []) : [];
  });
  /**
   * The PCs in the parties, each character once, by name, as far as the viewer knows: those kept there, and those the
   * players control, wherever they stand.
   */
  readonly pcs = computed<Token[]>(() => {
    const characters = new Map<string, Token>();
    const kept = this.kept();
    const elsewhere = (this.store.board()?.maps ?? [])
      .filter((map) => map.id !== this.store.activeMap()?.id || !map.travel)
      .flatMap((map) => map.tokens ?? [])
      .filter((token) => token.ownerParticipantId);
    for (const token of [...kept, ...elsewhere].filter(({ type }) => type === 'PC')) {
      // The players are not told which tokens are the same character: theirs of one name are taken to be
      const { characterId, ownerParticipantId, label, id } = token;
      const who = characterId ?? (ownerParticipantId ? `${ownerParticipantId} ${label}` : id);
      if (!characters.has(who)) {
        characters.set(who, token);
      }
    }
    return [...characters.values()].sort(byLabel);
  });
  /** Everybody in the parties, as far as the viewer knows: the PCs, and then the NPCs, each by name. */
  readonly people = computed<Token[]>(() => [
    ...this.pcs(),
    ...this.kept()
      .filter(({ type }) => type === 'NPC')
      .sort(byLabel),
  ]);
  /** Those of them whose sheets the viewer may see: for the GM all, for a player their own PCs. */
  readonly ownPeople = computed(() => (this.store.isGm() ? this.people() : this.ownPcs()));
  /** Those of the viewer: for the GM all of them. */
  readonly ownPcs = computed(() => {
    const me = this.store.isGm() ? null : this.store.me()?.participantId;
    return this.pcs().filter((pc) => !me || pc.ownerParticipantId === me);
  });

  /** The id of the party the GM selected on the map shown; null for none. */
  private readonly selectedParty = linkedSignal<unknown, string | null>({
    source: this.shown,
    computation: () => null,
  });
  /**
   * The party that travels, rests and is placed: the one the GM selected, for a player the one their PC is in, or else
   * the first; null on a map that is not a travel map.
   */
  readonly party = computed<TravelParty | null>(() => {
    const travel = this.travel();
    if (!travel) {
      return null;
    }
    const [own] = this.ownPcs();
    return (
      partyById(travel, this.selectedParty()) ??
      (this.store.isGm() || !own ? firstParty(travel) : partyOf(travel, own, this.kept()))
    );
  });
  /** Whether there is more than one party, so that it has to be said which is meant. */
  readonly severalParties = computed(() => (this.travel()?.parties.length ?? 0) > 1);

  readonly picked = computed(() => this.factsOf(this.pickedHex()));
  /** What the Travel section tells about: the hex picked, or else the one the selected party is in. */
  readonly here = computed(() => this.picked() ?? this.factsOf(this.party()?.hex ?? null));
  readonly openSites = computed(() =>
    this.openIds()
      .map((id) => this.site(id))
      .filter((site) => site !== null),
  );

  constructor() {
    // The sites' windows close as another map or view is shown: what was typed in them is saved
    effect(() => {
      this.shown();
      untracked(() => this.commands.flushSites());
    });
  }

  /** Where the middle of a hex of the map shown is, in board pixels. */
  centerOf(hex: number): Point | null {
    const grid = this.grid();
    return grid && hexCenter(grid.shape, grid.hex(hex));
  }

  private grid(map: MapState | null | undefined = this.store.activeMap()): LandGrid | null {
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

  // The parties, and what is explored.

  /** GM: the party that travels, rests and is placed from now on; {@code show}: it is brought into view. */
  selectParty(id: string, show = false): void {
    this.selectedParty.set(id);
    const hex = this.party()?.hex ?? null;
    const center = show && hex !== null ? this.centerOf(hex) : null;
    if (center) {
      this.view().centerOn(center.x, center.y);
    }
  }

  /** GM: puts the selected party in a hex, which explores what is around it if it is the players'. No time passes. */
  placeParty(hex: number): void {
    const party = this.party();
    if (party) {
      this.pickedHex.set(null);
      this.doStep(
        { does: 'party', partyId: party.id, hex, unexplore: null },
        `${party.name} placed here`,
      );
    }
  }

  /** GM: adds a party of PCs, in the hex of the first, or of NPCs, on no hex yet and hidden; it is selected. */
  addParty(kind: TravelPartyKind, name: string, members: readonly string[] = []): void {
    const travel = this.travel();
    if (!travel) {
      return;
    }
    const players = kind === 'PLAYERS';
    const party: TravelParty = {
      id: crypto.randomUUID(),
      ...{ kind, name, imageId: null, hidden: !players, members: [...members] },
      hex: players ? firstParty(travel).hex : null,
      behind: players ? firstParty(travel).behind : 0,
    };
    this.doStep({ does: 'add-party', party }, `${name} added`);
    this.selectParty(party.id);
  }

  /** Who is in a party of the map shown: the PCs, and then the NPCs. */
  peopleIn(party: TravelParty): Token[] {
    const travel = this.travel();
    return travel ? peopleIn(travel, party, this.people(), this.kept()) : [];
  }

  /** The other maps the PC or NPC stands on, by name, for the GM: none when it is only kept in its party. */
  mapsOf({ characterId }: Token): string[] {
    const shown = this.store.activeMapId();
    return (this.store.board()?.maps ?? [])
      .filter(
        (map) =>
          map.id !== shown &&
          !!characterId &&
          map.tokens?.some((t) => t.characterId === characterId),
      )
      .map(({ name }) => name);
  }

  /**
   * GM: everybody who can be added to the party, or is in it already: those on other maps, under the first one's name,
   * and those only kept in the parties here; no PCs for a party of NPCs.
   */
  addableTo(party: TravelParty): ImportableToken[] {
    const travel = this.travel();
    const board = this.store.board();
    if (!travel || !board) {
      return [];
    }
    const inParties = new Map(this.people().map((who) => [whose(who), who]));
    const other = board.maps.filter((map) => map.id !== this.store.activeMapId());
    const from = [
      ...other.filter((map) => !map.travel),
      ...other.filter((map) => map.travel),
    ].flatMap((map) => (map.tokens ?? []).map((token) => ({ token, mapName: map.name })));
    const here = this.kept().map((token) => ({ token, mapName: 'Only in the parties here' }));
    const seen = new Set<string>();
    return [...from, ...here]
      .filter(({ token }) => token.type === 'NPC' || party.kind === 'PLAYERS')
      .filter(({ token }) => !seen.has(whose(token)) && seen.add(whose(token)))
      .map(({ token, mapName }) => {
        const there = inParties.get(whose(token));
        const now = there && partyOf(travel, there, this.kept());
        const { id, label, type } = there ?? token;
        return {
          ...{ id, label, type, mapName },
          ...(now?.id === party.id
            ? { note: 'already here', here: true }
            : now
              ? { note: `in ${now.name}, moves here` }
              : {}),
        };
      });
  }

  /** GM: has those picked of {@link addableTo} be in the party: who is in another here moves, and others come too. */
  addFromMaps(party: TravelParty, tokenIds: readonly string[]): void {
    const map = this.store.activeMap();
    const moving = this.people().filter(({ id }) => tokenIds.includes(id));
    const coming = tokenIds.filter((id) => !moving.some((who) => who.id === id));
    if (moving.length) {
      this.joinParty(moving, party);
    }
    if (map && coming.length) {
      const requestId = this.undo.adding(map.id)('token');
      this.commands.bringToParty(map.id, party.id, coming, requestId);
    }
  }

  /** GM: takes a party off the map; its PCs are in the first again. */
  removeParty(party: TravelParty): void {
    this.doStep({ does: 'remove-party', partyId: party.id }, `${party.name} deleted`);
  }

  /** GM: PCs or NPCs join another party. */
  joinParty(who: readonly Token[], party: TravelParty): void {
    const characterIds = who.flatMap(({ characterId }) => characterId ?? []);
    if (characterIds.length) {
      this.doStep(
        { does: 'join', moves: [{ characterIds, partyId: party.id }] },
        `${namesText(who.map(({ label }) => label))} joined ${party.name}`,
      );
    }
  }

  /** GM: a party behind the in-game time waits for it. */
  waitForTime(party: TravelParty): void {
    this.doStep(
      { does: 'behind', partyId: party.id, behind: 0 },
      `${party.name} waited ${durationText(party.behind ?? 0)}`,
    );
  }

  /** GM: hides a party of NPCs from the players, or stops hiding it. */
  setPartyHidden(party: TravelParty, hidden: boolean): void {
    this.withMap((mapId) => this.commands.setPartyHidden(mapId, party, hidden));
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

  /** Gives a party of the map shown another name or another picture (null for none), one at a time. */
  setPartyLook(id: string, look: { name: string } | { imageId: string | null }): void {
    if ('imageId' in look) {
      this.pictures.set(this.partyPicture(id), look.imageId);
      return;
    }
    const party = this.partyOf(this.store.activeMap()?.id, id);
    if (party) {
      const { imageId } = party;
      this.withMap((mapId) => this.commands.setPartyLook(mapId, { id, name: look.name, imageId }));
    }
  }

  /** Uploads a picture file and makes it a party's, on the map shown as it was picked. */
  async setPartyPicture(id: string, file: File): Promise<void> {
    try {
      await this.pictures.uploadTo(this.partyPicture(id), file);
    } catch (e) {
      this.store.showError(uploadFailure('party picture', e));
    }
  }

  private partyOf(mapId: string | undefined, id: string): TravelParty | null | undefined {
    const travel = this.mapOf(mapId)?.travel;
    return travel && partyById(travel, id);
  }

  private mapOf(mapId: string | undefined): MapState | undefined {
    return this.store.board()?.maps.find((map) => map.id === mapId);
  }

  /** The picture of a party of the map shown now, also once another is shown. */
  private partyPicture(id: string): PicturePlace {
    const mapId = this.store.activeMap()?.id;
    const party = () => this.partyOf(mapId, id);
    return {
      key: `party ${mapId} ${id}`,
      type: 'TOKEN',
      now: () => party()?.imageId,
      put: (imageId) => {
        const now = party();
        if (mapId && now) {
          this.commands.setPartyLook(mapId, { id, name: now.name, imageId });
        }
      },
    };
  }

  // The picture the map is painted over.

  /** GM: uploads a picture file to paint the map shown over. */
  async uploadPicture(file: File): Promise<void> {
    try {
      await this.pictures.uploadTo(this.pictureUnder(this.store.activeMap()?.id), file);
    } catch (e) {
      this.store.showError(uploadFailure('picture', e));
    }
  }

  /** GM: paints the map shown over one of the campaign's pictures. */
  async choosePicture(imageId: string): Promise<void> {
    try {
      await this.pictures.set(this.pictureUnder(this.store.activeMap()?.id), imageId);
    } catch (e) {
      this.store.showError(failure('use the picture', e));
    }
  }

  /** The picture under the hexes of a map, also once another is shown. */
  private pictureUnder(mapId: string | undefined): PicturePlace {
    return {
      key: `travel ${mapId}`,
      type: 'BACKGROUND',
      large: LARGE_MAP_BYTES,
      now: () => {
        const travel = this.mapOf(mapId)?.travel;
        return travel ? (travel.picture?.imageId ?? null) : undefined;
      },
      put: (imageId, how) => this.paintOver(mapId, imageId, how),
      useOriginal: (original, small) => this.commands.swapPicture(small, original),
    };
  }

  /**
   * Puts a picture on the map, or takes it away; false when another was chosen while the sizes were read. It lies where
   * the one before does when it is as large, else fitted.
   */
  private async paintOver(
    mapId: string | undefined,
    imageId: string | null,
    { isLatest, file }: PutPicture,
  ): Promise<boolean> {
    const before = this.mapOf(mapId)?.travel?.picture;
    if (!imageId) {
      if (mapId && before) {
        this.commands.setPicture(mapId, { ...before, imageId });
      }
      return true;
    }
    const sizeOf = (id: string) => imageSizeFromUrl(this.store.imageUrl(id));
    const size = await (file ? imageSize(file) : sizeOf(imageId));
    const old = before?.imageId ? await sizeOf(before.imageId).catch(() => null) : null;
    if (!isLatest()) {
      return false;
    }
    this.pictures.requireCurrentBoard();
    const map = this.mapOf(mapId);
    const grid = this.grid(map);
    if (mapId && grid) {
      const now = map?.travel?.picture; // it may have been placed anew since
      const same =
        now &&
        now.imageId === before?.imageId &&
        old?.width === size.width &&
        old.height === size.height;
      this.commands.setPicture(
        mapId,
        same ? { ...now, imageId } : pictureOver(grid, imageId, size),
      );
    }
    return true;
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
        this.pictures.set(this.pictureUnder(mapId), null);
        this.notices.info('The picture is gone from under the hexes.', {
          label: 'Undo',
          run: () => {
            this.pictures.choose(`travel ${mapId}`);
            this.commands.setPicture(mapId, picture);
          },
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
      isNew: true,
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

  isOpen(id: string): boolean {
    return this.openIds().includes(id);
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

  /** GM: types in a site, which is saved after a pause or as the field is left. */
  typeSite(id: string, texts: SiteTexts): void {
    this.withMap((mapId) => this.commands.typeSite(mapId, id, texts));
  }

  /** What the GM typed in a site of the map shown and could not be saved. */
  unsavedOf(id: string): SiteTexts | null {
    const mapId = this.store.activeMapId();
    return mapId ? this.commands.unsavedOf(mapId, id) : null;
  }

  /** What was typed in it that is not saved yet (see {@link BoardStore.heldOf}). */
  heldOf(id: string): SiteTexts | null {
    const mapId = this.store.activeMapId();
    return mapId ? this.commands.heldOf(mapId, id) : null;
  }

  unsavedWhy(id: string): UnsavedWhy {
    return this.commands.unsavedWhy(this.store.activeMapId() ?? '', id);
  }

  settleUnsaved(id: string, settled: Settled): void {
    this.withMap((mapId) => this.commands.settleUnsaved(mapId, id, settled));
  }

  /** GM: changes what a site is, says or leads to. */
  editSite(id: string, edit: SiteEdit): void {
    this.withMap((mapId) => this.commands.editSite(mapId, id, edit));
  }

  /** GM: hides a site from the players, or stops hiding it. */
  setSiteHidden(id: string, hidden: boolean): void {
    this.withMap((mapId) => {
      if (hidden || this.commands.allSaved(mapId, id)) {
        this.commands.setSiteHidden(mapId, id, hidden);
      }
    });
  }

  /** Saves what the GM typed last in a site at once, rather than after a pause. */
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

/** Whose token it is: tokens of one character on several maps are the same. */
export function whose(token: Token): string {
  return token.characterId ?? token.id;
}

/** As the PCs and NPCs are listed: Orc 2 before Orc 10. */
function byLabel(a: Token, b: Token): number {
  return NUMBERED_ORDER.compare(a.label, b.label);
}
