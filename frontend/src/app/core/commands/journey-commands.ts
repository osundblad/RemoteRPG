import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BoardStore } from '../board.store';
import type { TravelWay } from '../models';

/** A journey of a party as the GM follows it; its id asks for the next hex, halts it and takes it back. */
export interface Journey {
  id: string;
  /** How many hexes the party has gone, and how many the route has. */
  hexes: number;
  of: number;
  /** How long they took. */
  minutes: number;
  /** The party has arrived, or halted. */
  over: boolean;
  /** The in-game time then, in seconds from Day 1 at 00:00; null while it goes on, when the time is
   * not kept, and when the party only used up what it was behind. */
  to: number | null;
}

/** Something the party would meet on a route; what it is and why it could not be rolled are null for no table. */
export interface Encounter {
  /** How many hexes of the route the party has gone when it meets it. */
  hexes: number;
  what: string | null;
  problem: string | null;
}

/**
 * The parties' journeys over a travel map, over HTTP (the GM moves the party), and the routes players suggest. The
 * server goes one hex at a time, as it is asked to; what the party finds comes to everybody with the board's events.
 */
@Injectable({ providedIn: 'root' })
export class JourneyCommands {
  private readonly store = inject(BoardStore);
  private readonly http = inject(HttpClient);

  /** GM: rolls for what a party would meet along the hexes, in their order; nobody moves. */
  encounters(
    mapId: string,
    hexes: readonly number[],
    way: TravelWay,
    partyId: string,
  ): Promise<Encounter[]> {
    return firstValueFrom(
      this.http.post<Encounter[]>(`${this.base(mapId)}/encounters`, { hexes, way, partyId }),
    );
  }

  /** GM: a party sets out, to the first of the hexes. */
  start(
    mapId: string,
    hexes: readonly number[],
    way: TravelWay,
    partyId: string,
  ): Promise<Journey> {
    return firstValueFrom(this.http.post<Journey>(this.base(mapId), { hexes, way, partyId }));
  }

  /** GM: the party goes on to the next hex. */
  on(mapId: string, id: string): Promise<Journey> {
    return firstValueFrom(this.http.post<Journey>(`${this.base(mapId)}/${id}/on`, {}));
  }

  /** GM: the party halts where it is. */
  halt(mapId: string, id: string): Promise<Journey> {
    return firstValueFrom(this.http.post<Journey>(`${this.base(mapId)}/${id}/halt`, {}));
  }

  /** GM: takes back a journey that is over. */
  undo(mapId: string, id: string): Promise<void> {
    return firstValueFrom(this.http.post<void>(`${this.base(mapId)}/${id}/undo`, {}));
  }

  /** A player suggests a route for a party, in place of the one they suggested before. */
  suggest(mapId: string, hexes: readonly number[], way: TravelWay, partyId: string): void {
    this.store.sendToMap('travel/suggest', { hexes, way, partyId }, mapId);
  }

  /** Takes a suggested route away: the viewer's own (null), or for the GM a player's. */
  dismiss(mapId: string, participantId: string | null = null): void {
    this.store.sendToMap('travel/dismiss', { participantId }, mapId);
  }

  private base(mapId: string): string {
    return `/api/sessions/${this.store.requireSessionId()}/maps/${mapId}/journeys`;
  }
}
