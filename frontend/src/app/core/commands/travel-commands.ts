import { inject, Injectable } from '@angular/core';
import { LandGrid } from '../../travel/land-grid';
import { Land } from '../../travel/land';
import {
  partyById,
  withAdded,
  withJoined,
  withParties,
  withRemoved,
  caughtUp,
  partyOf,
  firstParty,
} from '../../travel/parties';
import { siteKind, siteName } from '../../travel/site-kinds';
import { BoardState, withTravel } from '../board-state';
import { TableCommands } from './table-commands';
import { BoardStore, EditOf, siteKey, UnsavedWhy } from '../board.store';
import { isHexes } from '../hexes';
import {
  AddTokenCommand,
  NewTravelMap,
  TravelChange,
  TravelHexes,
  TravelMap,
  TravelParty,
  TravelPicture,
  TravelRules,
  TravelSite,
} from '../models';

/** A site is sent at most this often, but always with the last change. */
const SITE_THROTTLE_MS = 400;

/** What of a site is typed. */
export type SiteTexts = Partial<Pick<TravelSite, 'name' | 'playerText' | 'gmText'>>;

/** What of a site a change may have: where it is has a command of its own. */
type SiteChange = Partial<Omit<TravelSite, 'id' | 'hex' | 'place'>>;

/** These characters go to the party. */
export interface PartyMove {
  readonly characterIds: readonly string[];
  readonly partyId: string;
}

/** One thing the GM does on a travel map that can be undone; undoing it is one too. */
export type TravelStep =
  /** Hexes marked as explored, or as not. */
  | { readonly does: 'explore'; readonly hexes: readonly number[]; readonly explored: boolean }
  /**
   * A party put in a hex, which explores what is around it; or, with {@code unexplore}, put back where it was before
   * (null: nowhere yet), those hexes hidden again.
   */
  | {
      readonly does: 'party';
      readonly partyId: string;
      readonly hex: number | null;
      readonly unexplore: readonly number[] | null;
    }
  /**
   * A party that is new, or back as it was; {@code first}: how far the first was behind then, as it has caught up with
   * the one that joined it since.
   */
  | {
      readonly does: 'add-party';
      readonly party: TravelParty;
      readonly first?: number;
      /** What the server keeps the NPCs under that were deleted with it, who come back too. */
      readonly undoId?: string;
    }
  /** A party taken off the map: who was in one of the players' in the first again, the NPCs in one of NPCs deleted. */
  | { readonly does: 'remove-party'; readonly partyId: string }
  /** PCs and NPCs, by their characters, in other parties. */
  | { readonly does: 'join'; readonly moves: readonly PartyMove[] }
  /** How many seconds a party is behind the in-game time: none once it has waited for it. */
  | { readonly does: 'behind'; readonly partyId: string; readonly behind: number }
  /** A site as it is to be; null for none. With {@code isNew}, one that was never there: others are put back. */
  | {
      readonly does: 'site';
      readonly id: string;
      readonly site: TravelSite | null;
      readonly isNew?: true;
    }
  /**
   * A site put in another hex, or at another place in its own, the rest of it as it is by then; with {@code shows},
   * taking back a move that hid it.
   */
  | {
      readonly does: 'move';
      readonly id: string;
      readonly hex: number;
      readonly place: number;
      readonly shows?: true;
    };

/**
 * Whether moving a site to the hex hides it: the players have explored that hex and not the one it is in, so they would
 * be shown a site they have not found.
 */
export function moveHides(travel: TravelMap, site: TravelSite, hex: number): boolean {
  const land = Land.of(travel);
  return !site.hidden && land.isExplored(hex) && !land.isExplored(site.hex);
}

/** GM: travel maps, the land on them, what of it is explored, the parties and the sites. */
@Injectable({ providedIn: 'root' })
export class TravelCommands {
  private readonly store = inject(BoardStore);
  private readonly table = inject(TableCommands);

  /** Makes a travel map and shows it here; an empty name gives it one. */
  addTravelMap(name: string, travel: NewTravelMap): void {
    this.store.expectNewMap();
    this.store.send('maps/add', { name, travel });
  }

  /** Gives hexes of a travel map new values, shown here before the server says so. */
  paint(mapId: string, hexes: TravelHexes): void {
    this.change(mapId, { hexes });
    this.store.sendToMap('travel/paint', hexes, mapId);
  }

  /** Does the step, shown here at once. The step that takes it back; null when there was nothing to do. */
  do(mapId: string, step: TravelStep): TravelStep | null {
    if (step.does === 'site' || step.does === 'move') {
      this.flushSite(step.id); // so that the site, and the step back, have what was typed last
    }
    const map = this.store.board()?.maps.find((m) => m.id === mapId);
    const travel = map?.travel;
    if (!travel || !isHexes(map.gridShape)) {
      return null;
    }
    const land = Land.of(travel);
    switch (step.does) {
      case 'explore': {
        const hexes = step.hexes.filter((hex) => land.isExplored(hex) !== step.explored);
        if (!hexes.length) {
          return null;
        }
        this.change(mapId, step.explored ? { explored: hexes } : { unexplored: hexes });
        this.store.sendToMap('travel/explore', { hexes, explored: step.explored }, mapId);
        return { does: 'explore', hexes, explored: !step.explored };
      }
      case 'party': {
        const { partyId, hex, unexplore } = step;
        const now = partyById(travel, partyId);
        if (!now || (hex === now.hex && !unexplore?.length)) {
          return null;
        }
        const before = now.hex;
        const parties = [{ ...now, hex }];
        const grid = new LandGrid(map.gridShape, travel.columns, travel.rows);
        const around = travel.rules?.exploredAround ?? 1;
        if (unexplore || hex === null) {
          // What is around another of the players' parties stays explored, as on the server
          const seen = new Set(
            travel.parties
              .filter((other) => other.kind !== 'NPC' && other.id !== partyId && other.hex !== null)
              .flatMap((other) => grid.around(other.hex!, around)),
          );
          const unexplored = (unexplore ?? []).filter((near) => !seen.has(near));
          this.change(mapId, { parties, unexplored });
          this.store.sendToMap('travel/party', { hex, unexplore: unexplored, partyId }, mapId);
          return { does: 'party', partyId, hex: before, unexplore: null };
        }
        const explored =
          now.kind === 'NPC' // the players learn nothing of where they are
            ? []
            : grid.around(hex, around).filter((near) => !land.isExplored(near));
        this.change(mapId, { parties, explored });
        this.store.sendToMap('travel/party', { hex, partyId }, mapId);
        return { does: 'party', partyId, hex: before, unexplore: explored };
      }
      case 'add-party': {
        const { party, first, undoId } = step;
        if (partyById(travel, party.id)) {
          return null;
        }
        this.setParties(mapId, withAdded(travel.parties, party));
        this.store.sendToMap('travel/party/add', party, mapId);
        if (first) {
          this.setBehind(mapId, firstParty(travel).id, first);
        }
        if (undoId) {
          this.table.restoreDeleted(undoId);
        }
        return { does: 'remove-party', partyId: party.id };
      }
      case 'remove-party': {
        const party = partyById(travel, step.partyId);
        const first = firstParty(travel);
        if (!party || party === first) {
          return null;
        }
        this.setParties(mapId, withRemoved(travel.parties, party.id));
        const undoId = party.kind === 'NPC' && party.members.length ? crypto.randomUUID() : null;
        this.store.sendToMap('travel/party/remove', { partyId: party.id, undoId }, mapId);
        return {
          does: 'add-party',
          party,
          ...(first.behind ? { first: first.behind } : {}),
          ...(undoId ? { undoId } : {}),
        };
      }
      case 'join': {
        const back = new Map<string, string[]>();
        let parties = travel.parties;
        for (const { characterIds, partyId } of step.moves) {
          const moving = characterIds.filter(
            (characterId) => partyOf(travel, { characterId }).id !== partyId,
          );
          if (!moving.length || !partyById(travel, partyId)) {
            continue;
          }
          for (const characterId of moving) {
            const from = partyOf(travel, { characterId }).id;
            back.set(from, [...(back.get(from) ?? []), characterId]);
          }
          parties = withJoined(parties, moving, partyId);
          this.store.sendToMap('travel/party/member', { characterIds: moving, partyId }, mapId);
        }
        if (!back.size) {
          return null;
        }
        this.setParties(mapId, parties);
        return {
          does: 'join',
          moves: [...back].map(([partyId, characterIds]) => ({ characterIds, partyId })),
        };
      }
      case 'behind': {
        const { partyId, behind } = step;
        const party = partyById(travel, partyId);
        if (!party || (party.behind ?? 0) === behind) {
          return null;
        }
        this.setBehind(mapId, partyId, behind);
        return { does: 'behind', partyId, behind: party.behind ?? 0 };
      }
      case 'site': {
        const before = travel.sites.find((site) => site.id === step.id) ?? null;
        if (!before && !step.site) {
          return null;
        }
        if (step.site && step.isNew) {
          this.change(mapId, { sites: [step.site] });
          this.store.sendToMap('travel/site/add', step.site, mapId);
        } else if (step.site) {
          this.saveSite(mapId, step.site);
        }
        this.flushSite(step.id); // so that what waits is not sent after the site is gone
        if (!step.site) {
          this.store.dropTyped(this.siteKey(mapId, step.id));
          this.change(mapId, { sitesGone: [step.id] });
          this.store.sendToMap('travel/site/remove', { siteId: step.id }, mapId);
        }
        return { does: 'site', id: step.id, site: before };
      }
      case 'move': {
        const { id, hex, place } = step;
        const site = travel.sites.find((s) => s.id === id);
        if (!site || travel.sites.some((s) => s.hex === hex && s.id !== id)) {
          return null;
        }
        const hides = moveHides(travel, site, hex);
        const shows = step.shows && !land.isExplored(hex);
        const hidden = (site.hidden && !shows) || hides;
        this.change(mapId, { sites: [{ ...site, hex, place, hidden }] });
        const sent = { siteId: id, hex, place, unhide: !!step.shows };
        this.store.sendToMap('travel/site/move', sent, mapId);
        const back = { does: 'move', id, hex: site.hex, place: site.place } as const;
        return hides ? { ...back, shows: true } : back;
      }
    }
  }

  /**
   * Changes what a site is, says and leads to, or puts one back (where it is and whether it is hidden have
   * commands of their own): shown here at once.
   */
  saveSite(mapId: string, site: TravelSite): void {
    this.change(mapId, { sites: [site] });
    this.store.sendThrottled('travel/site', site, mapId, { item: site.id, ms: SITE_THROTTLE_MS });
  }

  /** The GM types in a site: saved after a pause, or by {@link flushSite}. See {@link BoardStore.holdTyped}. */
  typeSite(mapId: string, id: string, texts: SiteTexts): void {
    this.store.holdTyped(this.siteKey(mapId, id), texts, this.editOf(mapId, id));
  }

  /** Changes what a site is, says or leads to, or whether it is hidden, the rest of it as it is. */
  editSite(mapId: string, id: string, edit: SiteChange): void {
    this.store.saveEdit(this.siteKey(mapId, id), edit, this.editOf(mapId, id));
  }

  /** What the GM typed in a site and could not be saved, as the board was away; they save or discard it themselves. */
  unsavedOf(mapId: string, id: string): SiteTexts | null {
    return this.store.unsavedOf(this.siteKey(mapId, id));
  }

  /** What was typed in it that is not saved yet (see {@link BoardStore.heldOf}). */
  heldOf(mapId: string, id: string): SiteTexts | null {
    return this.store.heldOf(this.siteKey(mapId, id));
  }

  unsavedWhy(mapId: string, id: string): UnsavedWhy {
    return this.store.unsavedWhy(this.siteKey(mapId, id));
  }

  /** Whether it may be shown to the players from a list: not while they would get another text than was typed. */
  allSaved(mapId: string, id: string): boolean {
    return this.store.allSaved(this.siteKey(mapId, id));
  }

  settleUnsaved(mapId: string, id: string, settled: 'save' | 'discard'): void {
    if (settled === 'save') {
      this.store.saveUnsaved(this.siteKey(mapId, id));
    } else {
      this.store.discardUnsaved(this.siteKey(mapId, id));
    }
  }

  private siteKey(mapId: string, id: string): string {
    return siteKey(mapId, id);
  }

  private editOf(mapId: string, id: string): EditOf<SiteChange> {
    const on = (board: BoardState) =>
      board.maps.find((m) => m.id === mapId)?.travel?.sites.find((site) => site.id === id);
    return {
      what: { kind: 'site', id, mapId },
      name: (site) => siteName(site as TravelSite),
      unnamed: (site) => siteKind((site as TravelSite).type).name,
      on,
      save: (edit) => {
        const board = this.store.board();
        this.saveEdited(mapId, board ? on(board) : undefined, edit);
      },
    };
  }

  /** Hidden first, and shown last, so that the players are not sent a text written for a site they do not know of. */
  private saveEdited(
    mapId: string,
    site: TravelSite | undefined,
    { hidden, ...edit }: SiteChange,
  ): void {
    if (!site) {
      return;
    }
    const tell = () =>
      this.store.sendToMap('travel/site/hidden', { siteId: site.id, hidden }, mapId);
    if (hidden) {
      tell();
    }
    const changed = { ...site, ...edit, hidden: hidden ?? site.hidden };
    if (Object.keys(edit).length) {
      this.saveSite(mapId, changed);
    } else {
      this.change(mapId, { sites: [changed] });
    }
    if (hidden === false) {
      this.flushSite(site.id);
      tell();
    }
  }

  /** Whether the players do not know of a site, even where they have explored. */
  setSiteHidden(mapId: string, id: string, hidden: boolean): void {
    this.editSite(mapId, id, { hidden });
  }

  /** As {@link flushSite}, of every site. */
  flushSites(): void {
    this.store.flushThrottled((key) => key.includes('/travel/site/'));
  }

  /** Saves what was typed in a site, and sends its last change, at once if they still wait. */
  flushSite(id: string): void {
    this.store.flushThrottled((key) => key.endsWith(`/travel/site/${id}`));
  }

  /** What a party is called on the map, and its picture there. */
  setPartyLook(mapId: string, look: Pick<TravelParty, 'id' | 'name' | 'imageId'>): void {
    const { id: partyId, name, imageId } = look;
    this.store.sendToMap('travel/party-look', { name, imageId, partyId }, mapId);
  }

  /**
   * Adds a new PC or NPC to a party. With a {@code requestId} ({@link BoardStore.whenAdded}), the server says what it
   * added.
   */
  addToParty(mapId: string, partyId: string, token: AddTokenCommand, requestId?: string): void {
    this.store.sendToMap('travel/party/people/add', { partyId, token }, mapId, requestId);
  }

  /** Has PCs and NPCs of other maps, by their tokens there, be in a party too; {@code requestId} as above. */
  bringToParty(
    mapId: string,
    partyId: string,
    tokenIds: readonly string[],
    requestId?: string,
  ): void {
    this.store.sendToMap('travel/party/people/bring', { partyId, tokenIds }, mapId, requestId);
  }

  /** Whether the players know of a party of NPCs, where they have explored. */
  setPartyHidden(mapId: string, party: TravelParty, hidden: boolean): void {
    this.change(mapId, { parties: [{ ...party, hidden }] });
    this.store.sendToMap('travel/party/hidden', { partyId: party.id, hidden }, mapId);
  }

  private setBehind(mapId: string, partyId: string, behind: number): void {
    const travel = this.store.board()?.maps.find((m) => m.id === mapId)?.travel;
    const party = travel && partyById(travel, partyId);
    if (party) {
      this.setParties(mapId, caughtUp(withParties(travel.parties, [{ ...party, behind }])));
      this.store.sendToMap('travel/party/behind', { partyId, behind }, mapId);
    }
  }

  /** The parties are these now, shown here before the server says so. */
  private setParties(mapId: string, parties: TravelParty[]): void {
    const before = this.store.board()?.maps.find((m) => m.id === mapId)?.travel?.parties ?? [];
    const partiesGone = before
      .map(({ id }) => id)
      .filter((id) => !parties.some((p) => p.id === id));
    this.change(mapId, { parties, partiesGone });
  }

  /** Paints the map over a picture, or none (its id null), or puts it somewhere else under the hexes. */
  setPicture(mapId: string, picture: TravelPicture): void {
    this.change(mapId, { picture });
    this.store.sendToMap('travel/picture', picture, mapId);
  }

  /**
   * Paints the maps painted over one picture over another of the same size in pixels, which lies as that did; whether
   * there were any.
   */
  swapPicture(from: string, to: string): boolean {
    let found = false;
    for (const { id, travel } of this.store.board()?.maps ?? []) {
      if (travel?.picture?.imageId === from) {
        this.setPicture(id, { ...travel.picture, imageId: to });
        found = true;
      }
    }
    return found;
  }

  setRules(mapId: string, rules: TravelRules): void {
    this.change(mapId, { rules });
    this.store.sendToMap('travel/rules', rules, mapId);
  }

  private change(mapId: string, change: TravelChange): void {
    this.store.updateBoard((board) => withTravel(board, mapId, change));
  }
}
