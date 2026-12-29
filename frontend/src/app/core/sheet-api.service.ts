import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  CharacterSheet,
  ResourceChanged,
  RestDone,
  SetResourceRequest,
  SheetInput,
} from './models';

/**
 * REST API of the characters' sheets: the sheets the viewer may see, uploading one, and the changes made in play
 * (experience, stat modifiers, gear on or off, HP, resources), and rests.
 */
@Injectable({ providedIn: 'root' })
export class SheetApiService {
  private readonly http = inject(HttpClient);

  /** Every sheet the viewer may see: the GM all, a player those of the PCs they control. */
  sheets(sessionId: string): Observable<CharacterSheet[]> {
    return this.http.get<CharacterSheet[]>(`/api/sessions/${sessionId}/sheets`);
  }

  /** The sheet of a token's character (the GM any, a player those of the PCs they control). */
  sheet(sessionId: string, tokenId: string): Observable<CharacterSheet> {
    return this.http.get<CharacterSheet>(`/api/sessions/${sessionId}/tokens/${tokenId}/sheet`);
  }

  uploadSheet(sessionId: string, tokenId: string, sheet: SheetInput): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet`,
      sheet,
    );
  }

  /** Sets the experience collected in one of the skills of a token's character; the GM's is held until granted. */
  setExperience(
    sessionId: string,
    tokenId: string,
    skill: string,
    experience: number,
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet/experience`,
      { skill, experience },
    );
  }

  /** Sets the temporary modifier of one of the stats of a token's character; 0 takes it away. */
  setStatModifier(
    sessionId: string,
    tokenId: string,
    statId: string,
    modifier: number,
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet/stat-modifier`,
      { statId, modifier },
    );
  }

  /** Turns a piece of the gear on a token's character's sheet on or off, or sets what is left of a weapon's durability. */
  setSheetGear(
    sessionId: string,
    tokenId: string,
    change: { gearId: string; active: boolean } | { gearId: string; durability: number },
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet/gear`,
      change,
    );
  }

  /** Adds experience (negative: takes some away) to one of the skills of a token's character; it stays 0 or up. */
  addExperience(
    sessionId: string,
    tokenId: string,
    skill: string,
    add: number,
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet/experience`,
      { skill, add },
    );
  }

  /** GM: grants the experience held on every sheet of the campaign; tells how many characters had some. */
  grantAllHeldExperience(sessionId: string): Observable<number> {
    return this.http.post<number>(`/api/sessions/${sessionId}/experience/grant`, null);
  }

  /**
   * Changes how much of a resource a token's character has: a player's change stops at its max, the GM's at 999.
   * Tells the Dice log's line when it is a resource everybody sees.
   */
  setResource(
    sessionId: string,
    tokenId: string,
    change: SetResourceRequest,
  ): Observable<ResourceChanged> {
    return this.http.put<ResourceChanged>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet/resource`,
      change,
    );
  }

  /** GM: the PCs on the map rest; refused during a fight. */
  rest(
    sessionId: string,
    rest: string,
    mapId: string,
    partyId: string | null = null,
  ): Observable<RestDone> {
    const wanted = { rest, mapId, ...(partyId ? { partyId } : {}) };
    return this.http.post<RestDone>(`/api/sessions/${sessionId}/rest`, wanted);
  }

  /** GM: takes a rest back, where nothing changed since; tells how many characters it put back. */
  undoRest(sessionId: string, undoId: string): Observable<number> {
    return this.http.post<number>(`/api/sessions/${sessionId}/rest/undo`, { undoId });
  }

  /** Sets the current HP at a hit location, or the Total HP when {@code locationId} is null. */
  setCurrentHp(
    sessionId: string,
    tokenId: string,
    locationId: string | null,
    current: number,
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(`/api/sessions/${sessionId}/tokens/${tokenId}/sheet/hp`, {
      locationId,
      current,
    });
  }
}
