import { computed, inject, Injectable, Signal, signal } from '@angular/core';
import type { BoardBox } from '../../board/rect';
import { LeftOff, leftOff } from '../../board/pixi/off-board';
import { StackPlace } from '../../board/object-menu';
import { WayChoice } from '../../board/stairs-ways';
import { Adding, MadeText } from '../../board/add-to-map';
import { NewObject, ObjectImage, ObjectPictureFile } from '../../board/panels/object-panel';
import { visionPlace } from '../../board/pc-arrival';
import { PlacementKind } from '../../board/placement-areas';
import { BoardStore } from '../../core/board.store';
import { CampaignCommands } from '../../core/commands/campaign-commands';
import { CampaignImages } from '../../core/commands/campaign-images';
import { MapCommands } from '../../core/commands/map-commands';
import { ObjectCommands } from '../../core/commands/object-commands';
import { SheetCommands } from '../../core/commands/sheet-commands';
import { TableCommands } from '../../core/commands/table-commands';
import { TokenCommands } from '../../core/commands/token-commands';
import { TurnCommands } from '../../core/commands/turn-commands';
import { WallCommands } from '../../core/commands/wall-commands';
import {
  BoardGrowth,
  CharacterSheet,
  ElevationLimits,
  GridShape,
  ImageInfo,
  ImageUrlBuilder,
  MapObject,
  NewToken,
  Participant,
  Role,
  SafetyCardKind,
  SessionSettings,
  SheetInput,
  SheetRollKind,
  SquareScale,
  TokenSnap,
  Token,
  UpdateObjectCommand,
  Light,
  MapExportOptions,
  MapLight,
  VttImportOptions,
} from '../../core/models';
import { BoardPlacing } from './board-placing';
import { BoardObjects } from './board-objects';
import { BoardGrid } from './board-grid';
import { GridLineUp, LineUpState } from './grid-line-up';
import { BoardTokens } from './board-tokens';
import { BoardMapFiles } from './board-map-files';
import { BoardSelection } from './board-selection';
import { BoardStairs, StairsInHand } from './board-stairs';
import { lazyBoardView } from './board-view';
import { ElevationRange, elevationRangeOf } from '../../board/elevation';
import { squareOf } from '../../board/distances';
import { tokenSnapOf } from '../../board/geometry';
import { sameJson } from '../../core/same-json';

/** The settings that say what the players may do, which everybody is told of when they change. */
const PLAYER_RULES: readonly (keyof SessionSettings)[] = [
  'playersMoveAnyPc',
  'playersAddTokens',
  'playersDraw',
  'playersFrozen',
];

/**
 * What the board's panels do: everything they change on the board and ask of the page, and the images they show and
 * search. Provided by the board page, so the panels inject it rather than handing outputs up and loaders down through
 * the panels around them; what they show still comes to them as inputs. It passes each action on to the page's
 * commands, the store, the selection or the page's own view; a panel's spec provides a stand-in.
 */
@Injectable()
export class BoardActions {
  private readonly store = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);
  private readonly campaignImages = inject(CampaignImages);
  private readonly mapCommands = inject(MapCommands);
  private readonly objectCommands = inject(ObjectCommands);
  private readonly sheetCommands = inject(SheetCommands);
  private readonly tableCommands = inject(TableCommands);
  private readonly tokenCommands = inject(TokenCommands);
  private readonly turnCommands = inject(TurnCommands);
  private readonly wallCommands = inject(WallCommands);
  private readonly placing = inject(BoardPlacing);
  private readonly objects = inject(BoardObjects);
  private readonly tokens = inject(BoardTokens);
  private readonly grid = inject(BoardGrid);
  private readonly lineUp = inject(GridLineUp);
  private readonly mapFiles = inject(BoardMapFiles);
  private readonly selection = inject(BoardSelection);
  private readonly stairs = inject(BoardStairs);
  private readonly view = lazyBoardView();

  /** Whether the player rules were changed here, and whether the viewer said they are back: see the takers below. */
  private changedRules = false;
  private backKnowingly = false;

  // The images and the board's view.

  /** Builds the URL for an image's bytes, for pictures and the image search thumbnails. */
  readonly imageUrl: ImageUrlBuilder = (imageId, size) => this.store.imageUrl(imageId, size);
  /** Loads the campaign's background images on demand, for the map background search. */
  readonly loadBackgrounds = (): Promise<readonly ImageInfo[]> =>
    this.campaignImages.listBackgroundImages();
  /** Loads the campaign's token images on demand, for the token picture search. */
  readonly loadTokenImages = (): Promise<readonly ImageInfo[]> =>
    this.campaignImages.listTokenImages();
  /** Loads the campaign's object images on demand, for the object picture search. */
  readonly loadObjectImages = (): Promise<readonly ImageInfo[]> =>
    this.campaignImages.listObjectImages();
  /** Creates a personal rejoin link for a participant (the viewer's own, or a guest player's for the GM). */
  readonly rejoinLink = (participant: Participant): Promise<string> =>
    this.campaignCommands.rejoinLink(participant);

  /** The area covered by everything on the shown map, for Fit to content. */
  contentBounds(): BoardBox | null {
    return this.view().contentBounds();
  }

  /** The shown map's background picture size in pixels, for fitting the picture to the grid. */
  pictureSize(): { width: number; height: number } | null {
    return this.view().pictureSize();
  }

  // People and the campaign's rules.

  /** GM only: asks to remove a player from the game; the page asks the GM to confirm first. */
  removeParticipant(participant: Participant): void {
    this.view().confirmRemoval(participant);
  }

  setParticipantRole(participantId: string, role: Role): void {
    this.campaignCommands.setParticipantRole(participantId, role);
  }

  /** Adds someone who has signed in by email; rejects with the server's error. */
  addMember(email: string): Promise<void> {
    return this.campaignCommands.addMember(email);
  }

  offerOwnership(participantId: string): void {
    this.campaignCommands.offerOwnership(participantId);
  }

  withdrawOffer(): void {
    this.campaignCommands.withdrawOffer();
  }

  /** Takes the campaign offered to the viewer, or says no to it; rejects with the server's error. */
  answerOffer(accept: boolean): Promise<void> {
    return this.campaignCommands.answerOffer(accept);
  }

  updateSettings(change: Partial<SessionSettings>): void {
    this.changedRules ||= PLAYER_RULES.some((rule) => rule in change);
    this.campaignCommands.updateSettings(change);
  }

  /** Whether the player rules were changed here since this was last asked, rather than by another GM. */
  takeChangedRules(): boolean {
    const changed = this.changedRules;
    this.changedRules = false;
    return changed;
  }

  // At the table: hands, away, and the safety card.

  /** Raises the viewer's hand (last in line), or lowers it. */
  raiseHand(up: boolean): void {
    this.tableCommands.raiseHand(up);
  }

  /** Lowers a participant's hand (a GM anybody's, anyone else their own), or (GM, null) every hand. */
  lowerHand(participantId: string | null): void {
    this.tableCommands.lowerHand(participantId);
  }

  /** Says the viewer is away for a moment, or back. */
  setAway(away: boolean): void {
    this.tableCommands.setAway(away);
  }

  /** GM: pauses the players' moves, for as long as it takes, and says the GM is away. */
  goAwayPausing(): void {
    this.updateSettings({ playersFrozen: true });
    this.setAway(true);
  }

  /** Says the GM is back while the moves are paused, knowing so: with or without letting the players move again. */
  comeBack(letPlayersMove: boolean): void {
    this.backKnowingly = true;
    if (letPlayersMove) {
      this.updateSettings({ playersFrozen: false });
    }
    this.setAway(false);
  }

  /** Whether the viewer has come back by {@link comeBack} since this was last asked. */
  takeBackKnowingly(): boolean {
    const knowingly = this.backKnowingly;
    this.backKnowingly = false;
    return knowingly;
  }

  /** Plays the safety card; it shows here when the server sends it to everybody. */
  playSafetyCard(kind: SafetyCardKind): void {
    this.tableCommands.playSafetyCard(kind);
  }

  // The shown map: its picture, size and grid, and its own options.

  /** A picture file for the shown map's background. */
  uploadMap(file: File): Promise<void> {
    return this.mapFiles.uploadMap(file);
  }

  /** Imports a RemoteRPG map file uploaded for the shown map: a new map, in place of the shown one while it is blank. */
  importMapInPlace(file: File): Promise<boolean> {
    return this.mapFiles.importMap(file, true);
  }

  /** Imports a Universal VTT file uploaded for the shown map: a new map, in place of the shown one while it is blank. */
  importVttInPlace(file: File, options: VttImportOptions): Promise<void> {
    return this.mapFiles.importVttAsNewMap(file, options, true);
  }

  /** Whether the shown map has nothing on it, so a map file uploaded for it takes its place. */
  shownMapIsBlank(): boolean {
    return this.mapFiles.blankShown() !== null;
  }

  /** Offers a map as a file for download; whether that worked, which the board says when not. */
  exportMap(mapId: string, options: MapExportOptions): Promise<boolean> {
    return this.mapFiles.exportMap(mapId, options);
  }

  /** An existing background image chosen from the search, to reuse as the shown map's background. */
  chooseBackground(imageId: string): Promise<void> {
    return this.mapFiles.chooseBackground(imageId);
  }

  /** Removes the shown map's background picture. */
  clearBackground(): Promise<void> {
    return this.mapFiles.clearBackground();
  }

  /** The color of the board where the picture does not cover it, as #rrggbb. */
  setBackgroundColor(color: string): void {
    this.mapCommands.setBackgroundColor(color);
  }

  /** Whole squares to add on each side of the board; negative numbers (from Fit to content) remove squares. */
  growMap(growth: BoardGrowth): void {
    this.mapCommands.growMap(growth);
  }

  /** Fits the shown map's board to its picture as it is scaled and placed, so all of it shows. */
  fitBoardToPicture(): void {
    this.mapCommands.fitBoardToPicture();
  }

  /**
   * What the shown map's board would leave off it, of what is on it now, were it moved to {@code to}; null when no map
   * is shown.
   */
  leftOffBoard(to: BoardBox): LeftOff | null {
    const map = this.store.activeMap();
    return map
      ? leftOff(
          { ...map, floors: map.floors ?? [] },
          {
            left: map.originX,
            top: map.originY,
            right: map.originX + map.worldWidth,
            bottom: map.originY + map.worldHeight,
          },
          to,
        )
      : null;
  }

  /** Draws the map with Dyson hatching outside its walls (true), or without. */
  setHatching(on: boolean): void {
    this.mapCommands.setHatching(on);
  }

  /** The color the map's hatching is drawn in, as #rrggbb; null for the colors of the walls. */
  setHatchingColor(color: string | null): void {
    this.mapCommands.setHatchingColor(color);
  }

  /** How long a square of the shown map is, for a map of another scale; null for the campaign's. */
  setScale(scale: SquareScale | null): void {
    this.mapCommands.setScale(scale);
  }

  /**
   * GM: makes the shown map's grid squares or hexes, for everybody; the PCs/NPCs it moves are told of, with Undo.
   */
  setGridShape(shape: GridShape): void {
    this.grid.setShape(shape);
  }

  /** Where tokens may be put down on the shown map, for everybody. */
  setTokenSnap(tokenSnap: TokenSnap): void {
    this.mapCommands.setTokenSnap(tokenSnap);
  }

  /** Whether walls stop the tokens the players drag across them on the shown map. */
  setWallsStopTokens(wallsStopTokens: boolean): void {
    this.mapCommands.setWallsStopTokens(wallsStopTokens);
  }

  setWallsRouteTokens(wallsRouteTokens: boolean): void {
    this.mapCommands.setWallsRouteTokens(wallsRouteTokens);
  }

  /**
   * Gives the shown map room above and below the ground, in squares, for everybody (a limit left out stays as it is);
   * those moved into the new limits are told of, with Undo.
   */
  setElevationLimits(limits: ElevationLimits): void {
    this.tokens.setElevationLimits(limits);
  }

  /** Shows (true) or hides the grid over the map. */
  setGridVisible(visible: boolean): void {
    this.mapCommands.setGridVisible(visible);
  }

  /** The color of the grid lines, as #rrggbb. */
  setGridColor(color: string): void {
    this.mapCommands.setGridColor(color);
  }

  /** The grid's opacity as a fraction (1 = fully opaque). */
  setGridOpacity(opacity: number): void {
    this.mapCommands.setGridOpacity(opacity);
  }

  /** The picture's scale as a fraction of its natural size (1 = natural). */
  setImageScale(scale: number): void {
    this.mapCommands.setImageScale(scale);
  }

  /** Where the picture's top left corner goes on the board, in pixels. */
  setImageOffset(x: number, y: number): void {
    this.mapCommands.setImageOffset(x, y);
  }

  updateFogSettings(fogEnabled: boolean, autoRecalculateFog: boolean): void {
    this.mapCommands.updateFogSettings(fogEnabled, autoRecalculateFog);
  }

  /** Whether what a PC sees on its way is explored too, while the shown map's fog follows the PCs by itself. */
  setExploreAlongWay(exploreAlongWay: boolean): void {
    this.mapCommands.setExploreAlongWay(exploreAlongWay);
  }

  /** Whether the shown map is dark, and how it looks and what the PCs see then. */
  setMapLight(light: MapLight): void {
    this.mapCommands.setMapLight(light);
  }

  /** The vision, in squares, PCs on the shown map get when their vision is activated. */
  setDefaultVision(visionRadius: number): void {
    this.mapCommands.setDefaultVision(visionRadius);
  }

  /** GM only: whether the shown map's placement areas are on the board to move and resize. */
  readonly editingAreas: Signal<boolean> = this.placing.editingAreas;

  /** GM only: shows the placement areas on the board to move and resize, or hides them. */
  setEditingAreas(on: boolean): void {
    this.placing.setEditingAreas(on);
  }

  /** GM only: how far Line up the grid... has got; null while the GM is not lining up the grid. */
  readonly lineUpState: Signal<LineUpState | null> = this.lineUp.state;

  /** GM only: starts Line up the grid... on the shown map: the board waits for the first click. */
  startLineUp(): void {
    this.lineUp.start();
  }

  /** GM only: stops Line up the grid..., leaving the picture as it is. */
  cancelLineUp(): void {
    this.lineUp.cancel();
  }

  /** GM only: ends Line up the grid... with how many squares or hexes apart the two clicks are. */
  finishLineUp(steps: number): void {
    this.lineUp.finish(steps);
  }

  /** GM only: puts a placement area of the shown map back where the board's size puts it. */
  resetPlacementArea(kind: PlacementKind): void {
    this.placing.setPlacementArea(kind, null);
  }

  /** Turns turn tracking on the shown map on or off. */
  setTurnsEnabled(enabled: boolean): void {
    this.turnCommands.setTurnsEnabled(enabled);
  }

  /** Turns the PC/NPC states on the shown map on or off. */
  setStatesEnabled(enabled: boolean): void {
    this.turnCommands.setStatesEnabled(enabled);
  }

  /** Whether the turns left on states are shown to the GM only, on the shown map. */
  setStateTurnsGmOnly(turnsGmOnly: boolean): void {
    this.turnCommands.setStateTurnsGmOnly(turnsGmOnly);
  }

  /**
   * GM: gives these PCs the shown map's default vision (Activate all, and a PC's own button), bringing those still in
   * the corner to the party first.
   */
  activateVision(tokenIds: readonly string[]): void {
    this.tokens.activateVision(tokenIds);
  }

  /** What turning on this PC's vision means where it stands on the shown map (see {@link visionPlace}). */
  visionPlace(tokenId: string): 'PARTY' | 'CORNER' | null {
    return visionPlace(this.store.activeMap(), tokenId);
  }

  /** Forgets what the players have explored on the shown map (the panel asks first). */
  resetExploration(): void {
    this.wallCommands.resetExploration();
  }

  // PCs and NPCs.

  /** A token picked in a list is selected (the view stays put); null clears the selection, for a new token. */
  pickToken(token: Token | null): void {
    this.selection.selectToken(token?.id ?? null);
  }

  /** Centers the board's view on a token. */
  centerToken(token: Token): void {
    this.view().centerOn(token.x, token.y);
  }

  /** Shows the selected PC/NPC's sheet in the tools panel, its one home. */
  showSheet(): void {
    this.view().showSheet();
  }

  /** Puts a new PC or NPC (or one per number of a range in its name) in the middle of the view. */
  addToken(token: NewToken): Promise<string[]> {
    return this.tokens.addToken(token);
  }

  /** Copies the chosen tokens from other maps onto the shown one. */
  importTokens(ids: string[]): void {
    this.tokens.importTokens(ids);
  }

  editToken(tokenId: string, label: string): void {
    this.tokens.editToken(tokenId, label);
  }

  setTokenColor(tokenId: string, color: string): void {
    this.tokens.setTokenColor(tokenId, color);
  }

  /** How many squares across the token is to be: the GM, or a player for a token they control. */
  setTokenSize(tokenId: string, size: number): void {
    this.tokens.setTokenSize(tokenId, size);
  }

  /** How high a PC/NPC is above the ground, in squares (below it when negative); Ctrl+Z puts it back. */
  setTokenElevation(tokenId: string, elevation: number): void {
    this.tokens.setElevation(tokenId, elevation);
  }

  /** Uploads a picture file and makes it the token's picture. */
  setTokenPicture(tokenId: string, file: File): Promise<void> {
    return this.tokens.setTokenPicture(tokenId, file);
  }

  /** Reuses an already stored token image as the token's picture (no re-upload). */
  setTokenImage(tokenId: string, imageId: string): void {
    this.tokens.setTokenImage(tokenId, imageId);
  }

  clearTokenPicture(tokenId: string): void {
    this.tokens.clearTokenPicture(tokenId);
  }

  /** Removes a token at once, unasked: the notice's Undo, or Ctrl+Z, brings it back. */
  removeToken(tokenId: string): void {
    this.tokens.removeToken(tokenId);
  }

  /** GM only: the player who controls a PC; null for nobody (GM only). */
  assignOwner(tokenId: string, ownerParticipantId: string | null): void {
    this.tokenCommands.assignOwner(tokenId, ownerParticipantId);
  }

  /** GM only: shows an NPC to the players or hides it again. */
  setTokenRevealed(tokenId: string, revealed: boolean): void {
    this.tokenCommands.setTokenRevealed(tokenId, revealed);
  }

  /** GM only: a PC's vision in squares; 0 turns it off. */
  setVision(tokenId: string, visionRadius: number): void {
    this.tokenCommands.setVision(tokenId, visionRadius);
  }

  /** GM only: how far of its vision a PC sees in the dark, in squares. */
  setDarkSight(token: Token, darkSight: number): void {
    this.tokenCommands.setVision(token.id, token.visionRadius, darkSight);
  }

  /** The light a token carries (null: none): the GM any, a player those they may move. */
  setTokenLight(tokenId: string, light: Light | null): void {
    this.tokenCommands.setTokenLight(tokenId, light);
  }

  /** Marks a PC/NPC as having acted this turn, or not: the GM any, a player those they control. */
  setActed(tokenId: string, acted: boolean): void {
    this.turnCommands.setActed(tokenId, acted);
  }

  /** GM only: the New turn button. */
  nextTurn(): void {
    this.turnCommands.nextTurn();
  }

  /** GM only: corrects the turn counter, leaving who has acted alone. */
  setTurn(turn: number): void {
    this.turnCommands.setTurn(turn);
  }

  // Stairs.

  /** The ways a PC or NPC of the shown map may take from the stairs it stands on; none when it stands on none. */
  stairsWaysOf(token: Token): readonly WayChoice[] {
    return this.stairs.waysOfToken(token);
  }

  /** Takes a PC or NPC up or down the stairs it stands on. */
  takeStairs(token: Token, choice: WayChoice): void {
    this.stairs.take(token, choice);
  }

  /** GM only: the + Stairs tool, which joins two places of the map; null while it is not in hand. */
  readonly stairsInHand: Signal<StairsInHand | null> = this.stairs.inHand.asReadonly();
  /** GM only: the tag the next stairs made with it get. */
  readonly nextStairsTag: Signal<string> = this.stairs.nextTag;

  /** GM only: takes the + Stairs tool in hand, or puts it away. */
  takeStairsInHand(on: boolean): void {
    this.stairs.setInHand(on);
  }

  /** GM only: the tag for the next stairs; empty for the next free letter. */
  setNextStairsTag(tag: string): void {
    this.stairs.setNextTag(tag);
  }

  // Objects.

  /** The objects selected, on the map or in the object list (they share one selection). */
  readonly selectedObjectIds: Signal<ReadonlySet<string>> = computed(() =>
    this.selection.selectedObjectIds(),
  );

  /** Selects just one object (the view stays put); null clears the selection. */
  selectObject(objectId: string | null): void {
    this.selection.selectObject(objectId);
  }

  /** Adds an object to the GM's selection, or takes it away (Ctrl/Cmd+click). */
  toggleObject(objectId: string): void {
    this.selection.toggleObject(objectId);
  }

  /** Selects these objects, the last one primary; with {@code add}, along with those already selected. */
  selectObjects(objectIds: readonly string[], add = false): void {
    this.selection.selectObjects(objectIds, add);
  }

  /** Centers the board's view on an object. */
  centerObject(object: MapObject): void {
    this.view().centerOn(object.x, object.y);
  }

  /** Uploads the image if a new one was chosen, then places the object in the middle of the view. */
  addObject(object: NewObject): Promise<void> {
    return this.objects.addObject(object);
  }

  /**
   * Adds what forms of table projects made (PCs, NPCs, objects) to the shown map, with the hit location tables the
   * NPCs name that the campaign lacks ({@code projectId}: the project they were rolled from); null while there is no
   * map.
   */
  addMade(texts: readonly MadeText[], projectId?: string): Adding {
    return this.placing.addMade(texts, projectId);
  }

  /** A zip from the object generator page, to put on the map. */
  importObjects(file: File): Promise<void> {
    return this.objects.importObjects(file);
  }

  updateObject(command: UpdateObjectCommand): void {
    this.objectCommands.updateObject(command);
  }

  /** Turns an object to an absolute angle in degrees, keeping it where it is. */
  rotateObjectTo(objectId: string, rotation: number): void {
    this.objects.rotateObjectTo(objectId, rotation);
  }

  /** Uploads a picture file and makes it the object's picture. */
  setObjectPicture(picture: ObjectPictureFile): Promise<void> {
    return this.objects.setObjectPicture(picture);
  }

  /** Makes a picture the campaign has the object's, or (null) takes it away. */
  setObjectImage(image: ObjectImage): void {
    this.objects.setObjectImage(image);
  }

  /** Removes objects at once, unasked: the notice's Undo, or Ctrl+Z, brings them back. */
  removeObjects(objects: readonly MapObject[]): void {
    this.objects.removeObjects(objects);
  }

  /** The new stacking order of the shown map's objects, the top one first. */
  reorderObjects(topFirst: string[]): void {
    this.objectCommands.reorderObjects(topFirst);
  }

  /** Brings objects to the front or sends them to the back, from their right-click menu. */
  restackObjects(objects: readonly MapObject[], place: StackPlace): void {
    this.objects.restackObjects(objects, place);
  }

  /** Copies objects, from their right-click menu, and selects the copies. */
  duplicateObjects(objects: readonly MapObject[]): void {
    this.objects.duplicateObjects(objects);
  }

  /** Reveals objects to the players, or hides them. */
  revealObjects(objects: readonly MapObject[], revealed: boolean): void {
    this.objects.revealObjects(objects, revealed);
  }

  /** Locks objects in place, or unlocks them. */
  lockObjects(objects: readonly MapObject[], locked: boolean): void {
    this.objects.lockObjects(objects, locked);
  }

  /** Lights the objects that shine, or puts them out. */
  lightObjects(objects: readonly MapObject[], lit: boolean): void {
    this.objects.lightObjects(objects, lit);
  }

  // Dice and sheets.

  /** Dice to roll; {@code forPcs} rolls for each PC on the shown map (GM only). */
  roll(notation: string, hidden: boolean, forPcs: boolean): void {
    this.tableCommands.roll(notation, hidden, forPcs);
  }

  /**
   * Rolls from a token's sheet: a skill by its name, a stat by its id, a weapon's damage by the id of its gear; a test
   * of a skill or stat as hard as the campaign's {@code difficulty} of that name (null: its first), with the roller's
   * {@code mod}.
   */
  sheetRoll(
    tokenId: string,
    kind: SheetRollKind,
    name: string,
    difficulty: string | null = null,
    mod = 0,
  ): void {
    this.tableCommands.sheetRoll(tokenId, kind, name, difficulty, mod);
  }

  /** Shows a hidden roll of the dice log to everybody (GM). */
  revealRoll(id: string): void {
    this.tableCommands.revealRoll(id);
  }

  /** The stat/skill search in the PC/NPC list needs the sheets of these tokens. */
  ensureSheets(tokenIds: readonly string[]): Promise<void> {
    return this.store.ensureSheets(tokenIds);
  }

  /** A + or - by a skill: adds experience (negative: takes some away), held when the GM gives it. */
  addExperience(tokenId: string, skill: string, add: number): Promise<void> {
    return this.sheetCommands.addExperience(tokenId, skill, add);
  }

  /** The tokens whose sheets are open in windows of their own, the one used last at the end (drawn on top). */
  private readonly openSheets = signal<readonly string[]>([]);
  readonly sheetWindows: Signal<readonly string[]> = this.openSheets.asReadonly();

  /** The tokens whose sheet windows are to open their form (Edit sheet), until the window takes the request. */
  private readonly editRequests = signal<ReadonlySet<string>>(new Set());
  readonly sheetEditRequests: Signal<ReadonlySet<string>> = this.editRequests.asReadonly();

  /**
   * Opens a token's sheet in a window of its own, or brings its window to the front; with {@code edit} the window
   * opens its form, as editing a character always happens in the full sheet.
   */
  openSheetWindow(tokenId: string, options: { edit?: boolean } = {}): void {
    if (options.edit) {
      this.editRequests.update((ids) => new Set([...ids, tokenId]));
    }
    if (this.openSheets().at(-1) !== tokenId) {
      this.openSheets.update((ids) => [...ids.filter((id) => id !== tokenId), tokenId]);
    }
  }

  /** The window of a token's sheet takes a request to open its form: whether there was one. */
  takeEditRequest(tokenId: string): boolean {
    if (!this.editRequests().has(tokenId)) {
      return false;
    }
    this.editRequests.update((ids) => new Set([...ids].filter((id) => id !== tokenId)));
    return true;
  }

  closeSheetWindow(tokenId: string): void {
    this.openSheets.update((ids) => ids.filter((id) => id !== tokenId));
    this.takeEditRequest(tokenId);
  }

  /** The real role: the GM's experience changes on a sheet are held back from the player until granted. */
  readonly isGm: Signal<boolean> = this.store.isGm;
  /** Who said they are away for a moment, by participant id. */
  readonly away: Signal<ReadonlySet<string>> = computed(
    () => new Set(this.store.board()?.signals?.away ?? []),
  );
  /** How long a square of the shown map is, its own or the campaign's: the vision and light fields show lengths. */
  readonly square: Signal<SquareScale> = computed(
    () => squareOf(this.store.activeMap(), this.store.board()?.settings.distances),
    { equal: sameJson },
  );
  /** Where tokens land on the shown map, its own placement or the campaign's from before: the Map panel's Grid shows it. */
  readonly tokenSnap: Signal<TokenSnap> = computed(() =>
    tokenSnapOf(this.store.activeMap(), this.store.board()?.settings),
  );
  /** Whether the shown map's grid is squares or hexes: the Map panel's Grid shows it. */
  readonly gridShape: Signal<GridShape> = this.grid.shape;
  /** How far above and below the ground the shown map lets its PCs/NPCs go: the editor and the Map panel show it. */
  readonly elevationRange: Signal<ElevationRange> = computed(
    () => elevationRangeOf(this.store.activeMap()),
    { equal: sameJson },
  );
  /** The latest sheet change the viewer may see. */
  readonly changedSheet: Signal<CharacterSheet | null> = this.store.changedSheet.asReadonly();

  loadSheet(tokenId: string): Promise<CharacterSheet> {
    return this.sheetCommands.loadSheet(tokenId);
  }

  /** Replaces the sheet of a token's character; rejects with the server's error. */
  uploadSheet(tokenId: string, sheet: SheetInput): Promise<CharacterSheet> {
    return this.sheetCommands.uploadSheet(tokenId, sheet);
  }

  /** Sets the current HP, in total ({@code locationId} null) or of a hit location. */
  setCurrentHp(
    tokenId: string,
    locationId: string | null,
    current: number,
  ): Promise<CharacterSheet> {
    return this.sheetCommands.setCurrentHp(tokenId, locationId, current);
  }

  setExperience(tokenId: string, skill: string, experience: number): Promise<CharacterSheet> {
    return this.sheetCommands.setExperience(tokenId, skill, experience);
  }

  /** Sets the temporary modifier of one of the stats; rejects with the server's error. */
  setStatModifier(tokenId: string, statId: string, modifier: number): Promise<CharacterSheet> {
    return this.sheetCommands.setStatModifier(tokenId, statId, modifier);
  }

  /** Turns a piece of the gear on a sheet on or off. */
  setSheetGearActive(tokenId: string, gearId: string, active: boolean): Promise<CharacterSheet> {
    return this.sheetCommands.setSheetGearActive(tokenId, gearId, active);
  }

  /** Sets what is left of the durability of a weapon on a sheet. */
  setSheetWeaponDurability(
    tokenId: string,
    gearId: string,
    durability: number,
  ): Promise<CharacterSheet> {
    return this.sheetCommands.setSheetWeaponDurability(tokenId, gearId, durability);
  }
}
