import { DestroyRef, inject, Injectable } from '@angular/core';
import { TokenMove } from '../../board/board-canvas';
import {
  elevationOf,
  elevationRangeOf,
  ElevationRange,
  keepsOnTheGround,
  MAX_ELEVATION,
  movedByLimits,
  steppedElevation,
  towardRange,
} from '../../board/elevation';
import { freeSpots, Spot } from '../../board/free-spots';
import { Arrival, arrivals, namesText, Standing, visionPlan } from '../../board/pc-arrival';
import { normalizeDegrees } from '../../board/pixi-board';
import { BoardStore } from '../../core/board.store';
import { MapCommands } from '../../core/commands/map-commands';
import { TokenCommands } from '../../core/commands/token-commands';
import { TravelCommands } from '../../core/commands/travel-commands';
import { hasTool } from '../../core/board-tools';
import { partyOf } from '../../travel/parties';
import {
  AddTokenCommand,
  ElevationLimits,
  ImportableToken,
  MapState,
  NewToken,
  Token,
  UpdateTokenCommand,
} from '../../core/models';
import { numberNames, ToName, withoutNumber } from '../../core/number-names';
import { expandRange, isRange } from '../../core/range-names';
import { mayRemoveToken } from '../../core/token-rules';
import { playersMayAdd } from '../../core/player-rules';
import { uploadFailure } from '../../core/upload-failure';
import { PicturePlace, PictureUploads } from '../../uploads/picture-uploads.service';
import { NoticeService } from '../../ui/notices';
import { mapOfMove } from './board-commands';
import { BoardPlacing } from './board-placing';
import { BoardSelection } from './board-selection';
import { BoardUndo } from './board-undo';
import { lazyBoardView } from './board-view';

/** How far apart new tokens are put, in board pixels, so they do not land on top of each other (see freeSpots). */
const SPREAD = 80;
/** The longest name a token may have, as the server allows. */
const MAX_LABEL = 50;
/** How long an NPC added counts as on its map before the server has told of it, for numbering the next ones. */
const LATELY_MS = 10_000;
/** The most NPCs one add makes, as a range does. */
export const MAX_COUNT = 50;

/** How long after the last change of a PC/NPC's height (a key held, or pressed again) it goes to the server. */
export const ELEVATION_SEND_MS = 400;

/**
 * What the board page does to tokens: adds them (one per number of an NPC's range, in the map's PC or NPC area),
 * copies them from other maps, changes their names, colors and pictures, moves, turns and removes them, remembering
 * what can be undone; and who may mark, move or remove one. Provided by the board page; the panels reach these through
 * BoardActions.
 */
@Injectable()
export class BoardTokens {
  private readonly store = inject(BoardStore);
  private readonly pictures = inject(PictureUploads);
  private readonly tokenCommands = inject(TokenCommands);
  private readonly travelCommands = inject(TravelCommands);
  private readonly placing = inject(BoardPlacing);
  private readonly selection = inject(BoardSelection);
  private readonly undo = inject(BoardUndo);
  private readonly view = lazyBoardView();
  private readonly notices = inject(NoticeService);
  private readonly mapCommands = inject(MapCommands);
  /**
   * The notice of the PCs/NPCs moved by new limits, while it shows: their map, the limits before the first change it
   * tells and how high each was before it, so changes made one after the other are taken back together.
   */
  private movedNotice: {
    id: number;
    mapId: string;
    before: ElevationRange;
    heights: Map<string, number>;
  } | null = null;
  /** The maps whose keeping everybody on the ground a key press has told of since the board was opened. */
  private readonly toldOnTheGround = new Set<string>();
  /** The NPCs added lately, by map, which the map may not hold yet. */
  private lately: { mapId: string; name: string; at: number }[] = [];
  /**
   * The PCs and NPCs raised or lowered here whose new height has not been sent yet, by id: the map each is on, how high
   * it was before and is to be, and the wait for the next change.
   */
  private readonly rising = new Map<
    string,
    { mapId: string; before: number; to: number; timer: ReturnType<typeof setTimeout> }
  >();

  constructor() {
    // A height still waiting goes out when the board is left.
    inject(DestroyRef).onDestroy(() =>
      [...this.rising.keys()].forEach((id) => this.sendElevation(id)),
    );
  }

  /**
   * The GM may mark any PC or NPC as acted or in a state; a player only the ones they control. A GM viewing the board
   * as the players gets the players' rights here too.
   */
  mayMark(token: Token): boolean {
    return (
      this.store.seesAsGm() ||
      (!!token.ownerParticipantId &&
        token.ownerParticipantId === this.store.viewer()?.participantId)
    );
  }

  /** Whether the viewer may remove the token, as its row's trash button does (see {@link mayRemoveToken}). */
  mayRemoveToken(token: Token): boolean {
    return mayRemoveToken(token, this.store.viewer(), playersMayAdd(this.store.board()?.settings));
  }

  /**
   * Whoever may drag a token may turn it: the GM, and players their own PCs, or every PC when the GM allows it, but
   * none while the GM has paused their moves.
   */
  mayMoveToken(token: Token): boolean {
    const me = this.store.viewer();
    const settings = this.store.board()?.settings;
    return (
      me?.role === 'GM' ||
      (token.type === 'PC' &&
        !settings?.playersFrozen &&
        (!!settings?.playersMoveAnyPc || token.ownerParticipantId === me?.participantId))
    );
  }

  /** Turns a token to an absolute angle in degrees, keeping it where it is. */
  rotateTokenTo(tokenId: string, rotation: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token) {
      this.tokenCommands.moveToken(tokenId, token.x, token.y, normalizeDegrees(rotation), true);
    }
  }

  moveToken(move: TokenMove): void {
    const map = mapOfMove(this.store, move);
    if (move.mapId && !map) {
      return; // the map it was dragged on is gone, and the token with it
    }
    const mapId = map?.id;
    const token = map?.tokens.find((t) => t.id === move.tokenId);
    if (mapId && token) {
      this.undo.moving({
        kind: 'token',
        id: token.id,
        mapId,
        x: token.x,
        y: token.y,
        rotation: token.rotation ?? 0,
      });
    }
    this.tokenCommands.moveToken(
      move.tokenId,
      move.x,
      move.y,
      move.rotation,
      move.done,
      mapId,
      move.waypoints,
      {
        ...(move.wallsStop ? { wallsStop: true } : {}),
        ...(move.placed ? { placed: true } : {}),
      },
    );
    if (mapId && move.done) {
      this.undo.moved({
        kind: 'token',
        id: move.tokenId,
        mapId,
        x: move.x,
        y: move.y,
        rotation: move.rotation,
      });
    }
  }

  /**
   * GM: gives these PCs the shown map's default vision (the Map section's Activate all, and a PC's own button). One
   * still waiting in the corner while the party is elsewhere is moved beside it first, with a notice to undo it, as it
   * would explore the corner; without a place there it waits, and the GM is told (see {@link visionPlan}).
   */
  activateVision(tokenIds: readonly string[]): void {
    const map = this.store.activeMap();
    const radius = map?.defaultVisionRadius;
    if (!map || !radius) {
      return;
    }
    const { here, join, wait } = visionPlan(map, tokenIds);
    here.forEach((t) => this.tokenCommands.setVision(t.id, radius));
    if (join.length) {
      this.undo.joinParty({
        kind: 'join',
        mapId: map.id,
        joined: join.map(({ token, spot }) => ({
          id: token.id,
          name: token.label,
          corner: { x: token.x, y: token.y },
          party: spot,
          visionRadius: radius,
        })),
      });
    }
    if (wait.length) {
      const names = namesText(wait.map((t) => t.label));
      this.notices.info(
        here.length
          ? `${names} ${wait.length === 1 ? 'is' : 'are'} still in the corner, seeing nothing. Activate again to bring ${names} to the party.`
          : `There is no free place in view beside the party for ${names}. Drag ${names} there, then activate vision.`,
      );
    }
  }

  /** Adds the token, or the NPCs, and gives the names they got (none when the picture could not be uploaded). */
  async addToken(token: NewToken): Promise<string[]> {
    // A GM naming an NPC "Orc [2-5]" adds one token per number in the range, and a count adds that many numbered on
    // from those of the map. Each goes on a free square of the map's PC or NPC area, or a PC beside the party, so new
    // tokens neither land on top of those there nor where a PC would see what the players should not yet. Where they
    // go is decided now: another map may be shown by the time the picture is uploaded.
    const map = this.store.activeMap();
    const rolled = token.type === 'NPC' ? token.rolled : undefined;
    const labels =
      token.type !== 'NPC'
        ? [token.label]
        : rolled && !token.label.trim()
          ? this.numbered(
              map,
              rolled.map((r) => ({ name: r.name?.trim() || 'NPC' })),
            )
          : this.npcNames(map, token.label, rolled?.length ?? token.count ?? 1);
    // The server gives a player's PC to that player, whatever is sent.
    const viewer = this.store.viewer();
    const ownerParticipantId =
      viewer?.role === 'PLAYER' ? viewer.participantId : token.ownerParticipantId;
    const { partyId } = token;
    const spots: Arrival[] = partyId
      ? labels.map(() => ({ x: 0, y: 0, beside: false })) // nowhere on the travel map
      : map
        ? arrivals(
            map,
            token.type,
            labels.map(() => ({ size: token.size, ownerParticipantId })),
          )
        : freeSpots(this.view().viewCenter(), labels.length, [], SPREAD).map((spot) => ({
            ...spot,
            beside: false,
          }));
    // Those there before, which keep their picture when the new ones get the original of theirs.
    const had = new Set(this.allTokens().map((t) => t.id));
    let imageId: string | null = token.imageId;
    if (token.image) {
      try {
        imageId = await this.pictures.upload(token.image, 'TOKEN', (original, small) => {
          const have = this.allTokens().filter(
            (t) => t.imageId === small && labels.includes(t.label) && !had.has(t.id),
          );
          have.forEach((t) => this.changeToken(t.id, { imageId: original }));
          return have.length > 0;
        });
      } catch (e) {
        this.store.showError(uploadFailure('token image', e));
        return [];
      }
    }
    const next = this.undo.adding(map?.id, !!partyId);
    labels.forEach((label, i) => {
      const command: AddTokenCommand = {
        type: token.type,
        label,
        description: token.description ?? rolled?.[i]?.description ?? null,
        x: spots[i].x,
        y: spots[i].y,
        color: token.color,
        // The server assigns players' own tokens to them whatever is sent here.
        ownerParticipantId: token.ownerParticipantId,
        imageId,
        sheet: rolled?.[i]?.sheet ?? token.sheet ?? null,
        size: token.size ?? null,
      };
      if (partyId && map) {
        this.travelCommands.addToParty(map.id, partyId, command, next('token'));
      } else {
        this.tokenCommands.addToken(command, map?.id, next('token'));
      }
    });
    if (!partyId) {
      this.placing.announceArrivals(token.type, labels, spots);
    }
    return labels;
  }

  /**
   * The names of NPCs to add: those of a range in the name as they are, or {@code count} of the name numbered on from
   * the map's (and those added lately), as random-table forms number theirs: a lone Orc stays Orc, and three after an
   * Orc 4 are Orc 5 to Orc 7. A name ending in a number is the first's, the others numbered on after it: three Orc 3
   * are Orc 3, Orc 4 and Orc 5.
   */
  private npcNames(map: MapState | null, label: string, count: number): string[] {
    const range = expandRange(label);
    if (isRange(range, label)) {
      return range;
    }
    const many = Math.max(1, Math.min(MAX_COUNT, Math.floor(count)));
    const others = withoutNumber(label);
    return this.numbered(
      map,
      Array.from({ length: many }, (_, i) => ({ name: i === 0 ? label : others })),
    );
  }

  /** The names numbered on from the map's NPCs and those added lately (see {@link numberNames}). */
  private numbered(map: MapState | null, toName: ToName[]): string[] {
    const now = Date.now();
    this.lately = this.lately.filter((l) => now - l.at < LATELY_MS);
    const names = numberNames(
      toName.slice(0, MAX_COUNT),
      [
        ...(map?.tokens.flatMap((t) => t.label ?? []) ?? []),
        ...this.lately.filter((l) => l.mapId === map?.id).map((l) => l.name),
      ],
      MAX_LABEL,
    );
    if (map) {
      this.lately.push(...names.map((name) => ({ mapId: map.id, name, at: now })));
    }
    return names;
  }

  /**
   * Copies the chosen tokens from other maps onto the shown one, keeping their look, owner and description: to free
   * squares of the map's PC or NPC area, or beside the party, as new ones (see {@link arrivals}).
   * {@code told}: a notice with Undo says how many were added to the map, rather than one of those out of view.
   */
  importTokens(ids: readonly string[], told = false): void {
    const map = this.store.activeMap();
    if (!map) {
      return;
    }
    const sources = new Map(
      (this.store.board()?.maps ?? []).flatMap((m) => m.tokens).map((t) => [t.id, t] as const),
    );
    // The PCs and NPCs there, and those placed so far, as the areas may overlap.
    const standing: Standing[] = [...map.tokens];
    const positions: Spot[] = ids.map(() => this.view().viewCenter());
    for (const type of ['PC', 'NPC'] as const) {
      const indexes = ids
        .map((id, i) => ({ token: sources.get(id), i }))
        .filter(({ token }) => token?.type === type)
        .map(({ i }) => i);
      const copied = indexes.map((i) => sources.get(ids[i])!);
      const spots = arrivals(map, type, copied, standing);
      indexes.forEach((index, n) => (positions[index] = { x: spots[n].x, y: spots[n].y }));
      standing.push(...spots.map(({ x, y }, n) => ({ x, y, size: copied[n].size })));
      if (!told) {
        this.placing.announceArrivals(
          type,
          copied.map((t) => t.label),
          spots,
        );
      }
    }
    const center = this.view().viewCenter();
    this.tokenCommands.copyTokens(
      ids,
      center.x,
      center.y,
      positions,
      this.undo.adding(
        map.id,
        false,
        told ? (count) => `${count} added to ${map.name}` : undefined,
      )('token'),
    );
  }

  editToken(tokenId: string, label: string): void {
    this.changeToken(tokenId, { label });
  }

  setTokenColor(tokenId: string, color: string): void {
    this.changeToken(tokenId, { color });
  }

  async setTokenPicture(tokenId: string, file: File): Promise<void> {
    try {
      await this.pictures.uploadTo(this.pictureOf(tokenId), file);
    } catch (e) {
      this.store.showError(uploadFailure('token image', e));
    }
  }

  /** Reuses an already stored token image as the token's picture (no re-upload). */
  setTokenImage(tokenId: string, imageId: string): void {
    this.pictures.set(this.pictureOf(tokenId), imageId);
  }

  /** A token's picture, whichever map it is on. */
  private pictureOf(tokenId: string): PicturePlace {
    return {
      key: `token ${tokenId}`,
      type: 'TOKEN',
      now: () => this.allTokens().find((t) => t.id === tokenId)?.imageId,
      put: (imageId) => this.changeToken(tokenId, { imageId }),
    };
  }

  /**
   * Raises a PC/NPC {@code by} squares, or lowers it (negative), as the keys do: within its map's limits, stopping at
   * the ground once while the key is {@code held} (see {@link steppedElevation}). On a map that keeps everybody on the
   * ground, the first press that can do nothing says so, once for the map.
   */
  stepElevation(token: Token, by: number, held = false): void {
    const map = this.mapOf(token.id);
    if (!map) {
      return;
    }
    const range = elevationRangeOf(map);
    const now = this.rising.get(token.id)?.to ?? elevationOf(token);
    const to = steppedElevation(now, by, range, held);
    if (to !== now) {
      this.setElevation(token.id, to);
    } else if (keepsOnTheGround(range) && !this.toldOnTheGround.has(map.id)) {
      this.toldOnTheGround.add(map.id);
      this.tellOnTheGround();
    }
  }

  /** Tells why the keys do nothing here: the map keeps everybody on the ground; the GM, where to give it room. */
  private tellOnTheGround(): void {
    const text = 'This map keeps PCs and NPCs on the ground.';
    if (this.store.viewer()?.role !== 'GM') {
      this.notices.info(text);
      return;
    }
    this.notices.info(`${text} Give it room under Map › Scale, or type a height in the editor.`, {
      label: 'Show',
      run: () => this.view().showMapPanel(),
    });
  }

  /**
   * Puts a PC/NPC this many squares above the ground (below it when negative): anywhere for the GM, within its map's
   * limits for a player (or toward them, from where the GM put it), as the server keeps them. It shows here at once;
   * the server gets it once no change has followed for {@link ELEVATION_SEND_MS}, so a key held or pressed again and
   * again is one change, and one step for Ctrl+Z.
   */
  setElevation(tokenId: string, elevation: number): void {
    const map = this.mapOf(tokenId);
    const token = map?.tokens.find((t) => t.id === tokenId);
    if (!map || !token) {
      return;
    }
    const waiting = this.rising.get(tokenId);
    const wanted = Math.max(-MAX_ELEVATION, Math.min(MAX_ELEVATION, Math.round(elevation)));
    const to =
      this.store.viewer()?.role === 'GM'
        ? wanted
        : towardRange(waiting?.to ?? elevationOf(token), wanted, elevationRangeOf(map));
    if (waiting) {
      clearTimeout(waiting.timer);
    }
    this.rising.set(tokenId, {
      mapId: map.id,
      before: waiting?.before ?? elevationOf(token),
      to,
      timer: setTimeout(() => this.sendElevation(tokenId), ELEVATION_SEND_MS),
    });
    this.tokenCommands.showTokenElevation(tokenId, to, map.id);
  }

  /**
   * Gives the shown map room above and below the ground, in squares, for everybody (a limit left out stays as it is).
   * The server moves the PCs/NPCs that were within the old limits and are outside the new ones into them (those the
   * GM put outside stay); when it does, a notice tells it, with Undo, which puts the limits and their heights back as
   * they were before the notice.
   */
  setElevationLimits(limits: ElevationLimits): void {
    const map = this.store.activeMap();
    if (!map) {
      return;
    }
    const before = elevationRangeOf(map);
    const after = {
      deepest: limits.deepestBelow ?? before.deepest,
      highest: limits.highestAbove ?? before.highest,
    };
    if (before.deepest === after.deepest && before.highest === after.highest) {
      return;
    }
    const told = this.movedNotice;
    const earlier =
      told?.mapId === map.id && this.notices.notices().some((n) => n.id === told.id) ? told : null;
    const heights = new Map(earlier?.heights ?? []);
    for (const token of map.tokens) {
      const now = elevationOf(token);
      if (!heights.has(token.id) && movedByLimits(now, before, after) !== now) {
        heights.set(token.id, now);
      }
    }
    this.mapCommands.setElevationLimits(limits);
    if (earlier) {
      this.notices.dismiss(earlier.id);
    }
    this.movedNotice = null;
    if (heights.size === 0) {
      return;
    }
    const first = earlier?.before ?? before;
    const one = heights.size === 1 ? map.tokens.find((t) => heights.has(t.id))?.label : null;
    const id = this.notices.info(`${one ?? `${heights.size} PCs/NPCs`} moved into the new range`, {
      label: 'Undo',
      run: () => this.undoLimits(map.id, first, heights),
    });
    this.movedNotice = { id, mapId: map.id, before: first, heights };
  }

  /**
   * Puts a map's limits back, and the PCs/NPCs the change moved where they were. Those the limits put back would move
   * now (put outside them by the GM meanwhile) stay where they are, as the GM may put them anywhere.
   */
  private undoLimits(mapId: string, before: ElevationRange, heights: Map<string, number>): void {
    this.movedNotice = null;
    const map = this.store.board()?.maps.find((m) => m.id === mapId);
    if (!map) {
      return;
    }
    const now = elevationRangeOf(map);
    const back = new Map(heights);
    for (const token of map.tokens) {
      const height = elevationOf(token);
      if (!back.has(token.id) && movedByLimits(height, now, before) !== height) {
        back.set(token.id, height);
      }
    }
    this.mapCommands.setElevationLimits(
      { highestAbove: before.highest, deepestBelow: before.deepest },
      mapId,
    );
    for (const token of map.tokens) {
      const height = back.get(token.id);
      if (height !== undefined) {
        this.tokenCommands.setTokenElevation(token.id, height, mapId);
      }
    }
  }

  /** The map a PC/NPC is on. */
  private mapOf(tokenId: string): MapState | undefined {
    return this.store.board()?.maps.find((m) => m.tokens.some((t) => t.id === tokenId));
  }

  /** Sends the height a PC/NPC was given here, unless it is back where it was, and keeps the step to undo it. */
  private sendElevation(tokenId: string): void {
    const waiting = this.rising.get(tokenId);
    this.rising.delete(tokenId);
    if (!waiting) {
      return;
    }
    clearTimeout(waiting.timer);
    const there = this.store
      .board()
      ?.maps.find((m) => m.id === waiting.mapId)
      ?.tokens.some((t) => t.id === tokenId);
    if (!there || waiting.to === waiting.before) {
      return;
    }
    this.tokenCommands.setTokenElevation(tokenId, waiting.to, waiting.mapId);
    this.undo.elevationChanged(waiting.mapId, tokenId, waiting.before);
  }

  /** A new size: the server keeps the top left of its footprint where it was, so it grows to the right and down. */
  setTokenSize(tokenId: string, size: number): void {
    this.changeToken(tokenId, { size });
  }

  clearTokenPicture(tokenId: string): void {
    this.pictures.set(this.pictureOf(tokenId), null);
  }

  /**
   * Sends a change to the named token, keeping its other fields as they are now. By id, never the selection: a name
   * field sends its value on blur, which comes after the click that selected another token.
   */
  private changeToken(tokenId: string, change: TokenChange): void {
    // To the token's own map, which need not be the one shown now (after a picture's upload, say).
    const map = this.store.board()?.maps.find((m) => m.tokens.some((t) => t.id === tokenId));
    const command = tokenUpdate(map?.tokens ?? [], tokenId, change);
    if (command) {
      this.tokenCommands.updateToken(command, map?.id);
    }
  }

  /**
   * What the GM is told of a token removed: where the same PC or NPC still is, or that its sheet went with it. Others
   * do not know which tokens are the same.
   */
  private removedText(token: Token): string {
    const maps = this.store.board()?.maps ?? [];
    const from = maps.find((m) => m.tokens.some((t) => t.id === token.id));
    const { characterId } = token;
    if (!characterId || !from || !this.store.isGm()) {
      return `${token.label} deleted`;
    }
    const others = maps.filter(
      (m) => m.id !== from.id && m.tokens.some((t) => t.characterId === characterId),
    );
    if (!others.length) {
      const sheet = hasTool(this.store.board()?.settings, 'SHEET') ? ', with its sheet' : '';
      return `${token.label} deleted${sheet}`;
    }
    const placeOn = ({ travel, name }: MapState) =>
      travel ? partyOf(travel, { characterId }).name : name;
    const other = others.find((m) => m.travel) ?? others[0];
    return (
      `${token.label} taken ${from.travel ? 'out of' : 'off'} ${placeOn(from)}. ` +
      `Still ${other.travel ? 'in' : 'on'} ${placeOn(other)}`
    );
  }

  /** Removes a token at once, unasked: the notice's Undo, or Ctrl+Z, brings it back (with its sheet). */
  removeToken(tokenId: string): void {
    const token = this.allTokens().find((t) => t.id === tokenId);
    if (!token) {
      return;
    }
    const send = (undoId: string) => this.tokenCommands.removeToken(token.id, undoId);
    const undoId = crypto.randomUUID();
    const told = this.removedText(token);
    send(undoId);
    this.undo.deleted(undoId, told, send);
    if (this.selection.selectedId() === token.id) {
      this.selection.selectedId.set(null);
    }
  }

  /** Every token on every map the caller has (the GM has them all). */
  private allTokens(): Token[] {
    return (this.store.board()?.maps ?? []).flatMap((m) => m.tokens);
  }
}

/** The fields of a token that {@link tokenUpdate} changes. */
export type TokenChange = Partial<Pick<UpdateTokenCommand, 'label' | 'color' | 'imageId' | 'size'>>;

/**
 * The update that applies a change to the token with this id, its other fields as they are in `tokens`; null when it
 * is not there (any more).
 */
export function tokenUpdate(
  tokens: readonly Token[],
  tokenId: string,
  change: TokenChange,
): UpdateTokenCommand | null {
  const token = tokens.find((t) => t.id === tokenId);
  return token
    ? { tokenId, label: token.label, color: token.color, imageId: token.imageId, ...change }
    : null;
}

/**
 * The characters on other maps that are not on the active one yet, one token each, whatever their copies are called;
 * those only kept in a party of a travel map last, under its name.
 */
export function importableTokens(maps: MapState[], activeMapId: string): ImportableToken[] {
  const here = new Set(
    maps.find((m) => m.id === activeMapId)?.tokens.map((t) => t.characterId ?? t.id),
  );
  const result: ImportableToken[] = [];
  for (const map of [...maps.filter((m) => !m.travel), ...maps.filter((m) => m.travel)]) {
    if (map.id === activeMapId) {
      continue;
    }
    for (const token of map.tokens) {
      const character = token.characterId ?? token.id;
      if (!here.has(character)) {
        here.add(character);
        const mapName = map.travel ? `${partyOf(map.travel, token).name}, ${map.name}` : map.name;
        result.push({ id: token.id, label: token.label, type: token.type, mapName });
      }
    }
  }
  return result;
}
