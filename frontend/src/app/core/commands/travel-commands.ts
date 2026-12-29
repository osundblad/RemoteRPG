import { inject, Injectable } from '@angular/core';
import { LandGrid } from '../../travel/land-grid';
import { Land } from '../../travel/land';
import { withTravel } from '../board-state';
import { BoardStore } from '../board.store';
import { isHexes } from '../hexes';
import {
  NewTravelMap,
  TravelChange,
  TravelHexes,
  TravelMap,
  TravelParty,
  TravelPicture,
  TravelRules,
  TravelSite,
} from '../models';

/** A site being typed in is sent at most this often, but always with the last text. */
const SITE_THROTTLE_MS = 400;

/** One thing the GM does on a travel map that can be undone; undoing it is one too. */
export type TravelStep =
  /** Hexes marked as explored, or as not. */
  | { readonly does: 'explore'; readonly hexes: readonly number[]; readonly explored: boolean }
  /**
   * The party put in a hex, which explores what is around it; or, with {@code unexplore}, put back where it was before
   * (null: nowhere yet), those hexes hidden again.
   */
  | {
      readonly does: 'party';
      readonly hex: number | null;
      readonly unexplore: readonly number[] | null;
    }
  /** A site as it is to be; null for none. */
  | { readonly does: 'site'; readonly id: string; readonly site: TravelSite | null }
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

/** GM: travel maps, the land on them, what of it is explored, the party and the sites. */
@Injectable({ providedIn: 'root' })
export class TravelCommands {
  private readonly store = inject(BoardStore);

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
        const { hex, unexplore } = step;
        const before = travel.party.hex;
        if (hex === before && !unexplore?.length) {
          return null;
        }
        const party = { ...travel.party, hex };
        if (unexplore || hex === null) {
          this.change(mapId, { party, unexplored: [...(unexplore ?? [])] });
          this.store.sendToMap('travel/party', { hex, unexplore: unexplore ?? [] }, mapId);
          return { does: 'party', hex: before, unexplore: null };
        }
        const grid = new LandGrid(map.gridShape, travel.columns, travel.rows);
        const explored = grid
          .around(hex, travel.rules?.exploredAround ?? 1)
          .filter((near) => !land.isExplored(near));
        this.change(mapId, { party, explored });
        this.store.sendToMap('travel/party', { hex }, mapId);
        return { does: 'party', hex: before, unexplore: explored };
      }
      case 'site': {
        const before = travel.sites.find((site) => site.id === step.id) ?? null;
        if (!before && !step.site) {
          return null;
        }
        if (step.site) {
          this.saveSite(mapId, step.site);
        }
        this.flushSite(step.id); // so that what waits is not sent after the site is gone
        if (!step.site) {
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
        this.saveSite(mapId, { ...site, hex, place, hidden: (site.hidden && !shows) || hides });
        this.flushSite(id);
        const back = { does: 'move', id, hex: site.hex, place: site.place } as const;
        return hides ? { ...back, shows: true } : back;
      }
    }
  }

  /** Adds a site, or changes the one with its id: shown here at once, sent now and then while the GM types. */
  saveSite(mapId: string, site: TravelSite): void {
    this.change(mapId, { sites: [site] });
    this.store.sendThrottled('travel/site', site, mapId, { item: site.id, ms: SITE_THROTTLE_MS });
  }

  /** Sends the last change of a site at once, if it is still waiting. */
  flushSite(id: string): void {
    this.store.flushThrottled((key) => key.endsWith(`/travel/site/${id}`));
  }

  /** What the party is called on the map, and its picture there. */
  setPartyLook(mapId: string, look: Pick<TravelParty, 'name' | 'imageId'>): void {
    this.store.sendToMap('travel/party-look', look, mapId);
  }

  /** Paints the map over a picture, or none (its id null), or puts it somewhere else under the hexes. */
  setPicture(mapId: string, picture: TravelPicture): void {
    this.change(mapId, { picture });
    this.store.sendToMap('travel/picture', picture, mapId);
  }

  setRules(mapId: string, rules: TravelRules): void {
    this.change(mapId, { rules });
    this.store.sendToMap('travel/rules', rules, mapId);
  }

  private change(mapId: string, change: TravelChange): void {
    this.store.updateBoard((board) => withTravel(board, mapId, change));
  }
}
