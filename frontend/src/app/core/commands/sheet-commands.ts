import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SheetApiService } from '../sheet-api.service';
import {
  CharacterSheet,
  ResourceChanged,
  RestDone,
  SetResourceRequest,
  SheetInput,
} from '../models';
import { BoardStore } from '../board.store';

/**
 * Character sheets: loading and uploading them, and changing HP, experience, stat modifiers, gear and resources on
 * them; and rests.
 * The sheets the viewer may see are kept in {@link BoardStore.sheets}.
 */
@Injectable({ providedIn: 'root' })
export class SheetCommands {
  private readonly store = inject(BoardStore);
  private readonly sheetApi = inject(SheetApiService);

  loadSheet(tokenId: string): Promise<CharacterSheet> {
    return firstValueFrom(this.sheetApi.sheet(this.store.requireSessionId(), tokenId));
  }

  /** Replaces the sheet of a token's character with one from a sheet file; rejects with the server's error. */
  uploadSheet(tokenId: string, sheet: SheetInput): Promise<CharacterSheet> {
    return firstValueFrom(this.sheetApi.uploadSheet(this.store.requireSessionId(), tokenId, sheet));
  }

  setExperience(tokenId: string, skill: string, experience: number): Promise<CharacterSheet> {
    return firstValueFrom(
      this.sheetApi.setExperience(this.store.requireSessionId(), tokenId, skill, experience),
    );
  }

  /** Sets the temporary modifier of one of the stats of a token's character; rejects with the server's error. */
  async setStatModifier(
    tokenId: string,
    statId: string,
    modifier: number,
  ): Promise<CharacterSheet> {
    const sheet = await firstValueFrom(
      this.sheetApi.setStatModifier(this.store.requireSessionId(), tokenId, statId, modifier),
    );
    this.store.sheetChanged(sheet);
    return sheet;
  }

  /** Turns a piece of the gear on a token's character's sheet on or off; rejects with the server's error. */
  async setSheetGearActive(
    tokenId: string,
    gearId: string,
    active: boolean,
  ): Promise<CharacterSheet> {
    const sheet = await firstValueFrom(
      this.sheetApi.setSheetGear(this.store.requireSessionId(), tokenId, { gearId, active }),
    );
    this.store.sheetChanged(sheet);
    return sheet;
  }

  /**
   * Sets what is left of the durability of a weapon on a token's character's sheet (kept from 0 to its max); rejects
   * with the server's error.
   */
  async setSheetWeaponDurability(
    tokenId: string,
    gearId: string,
    durability: number,
  ): Promise<CharacterSheet> {
    const sheet = await firstValueFrom(
      this.sheetApi.setSheetGear(this.store.requireSessionId(), tokenId, { gearId, durability }),
    );
    this.store.sheetChanged(sheet);
    return sheet;
  }

  /** GM: grants the experience held on every sheet; resolves to how many characters had some. */
  grantAllHeldExperience(): Promise<number> {
    return firstValueFrom(this.sheetApi.grantAllHeldExperience(this.store.requireSessionId()));
  }

  /**
   * Adds experience (negative: takes some away) to a skill of a token's character, held when the GM gives it; says
   * so when it fails.
   */
  async addExperience(tokenId: string, skill: string, add: number): Promise<void> {
    try {
      this.store.sheetChanged(
        await firstValueFrom(
          this.sheetApi.addExperience(this.store.requireSessionId(), tokenId, skill, add),
        ),
      );
    } catch {
      this.store.showError(`Could not change the experience in ${skill}.`);
    }
  }

  /** Changes how much of a resource a token's character has; rejects with the server's error. */
  async setResource(tokenId: string, change: SetResourceRequest): Promise<ResourceChanged> {
    const changed = await firstValueFrom(
      this.sheetApi.setResource(this.store.requireSessionId(), tokenId, change),
    );
    this.store.sheetChanged(changed.sheet);
    return changed;
  }

  /** GM: the PCs on the map, or in a party of a travel map, take the rest; rejects with the server's error. */
  rest(rest: string, mapId: string, partyId: string | null = null): Promise<RestDone> {
    return firstValueFrom(this.sheetApi.rest(this.store.requireSessionId(), rest, mapId, partyId));
  }

  /** GM: takes a rest back; resolves to how many characters it put back, rejects with the server's error. */
  undoRest(undoId: string): Promise<number> {
    return firstValueFrom(this.sheetApi.undoRest(this.store.requireSessionId(), undoId));
  }

  setCurrentHp(
    tokenId: string,
    locationId: string | null,
    current: number,
  ): Promise<CharacterSheet> {
    return firstValueFrom(
      this.sheetApi.setCurrentHp(this.store.requireSessionId(), tokenId, locationId, current),
    );
  }
}
