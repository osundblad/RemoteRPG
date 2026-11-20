import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../api.service';
import { CharacterSheet, SheetInput } from '../models';
import { BoardStore } from '../board.store';

/**
 * Character sheets: loading and uploading them, and changing HP, experience, stat modifiers and gear on them.
 * The sheets the viewer may see are kept in {@link BoardStore.sheets}.
 */
@Injectable({ providedIn: 'root' })
export class SheetCommands {
  private readonly store = inject(BoardStore);
  private readonly api = inject(ApiService);

  loadSheet(tokenId: string): Promise<CharacterSheet> {
    return firstValueFrom(this.api.sheet(this.store.requireSessionId(), tokenId));
  }

  /** Replaces the sheet of a token's character with one from a sheet file; rejects with the server's error. */
  uploadSheet(tokenId: string, sheet: SheetInput): Promise<CharacterSheet> {
    return firstValueFrom(this.api.uploadSheet(this.store.requireSessionId(), tokenId, sheet));
  }

  setExperience(tokenId: string, skill: string, experience: number): Promise<CharacterSheet> {
    return firstValueFrom(
      this.api.setExperience(this.store.requireSessionId(), tokenId, skill, experience),
    );
  }

  /** Sets the temporary modifier of one of the stats of a token's character; rejects with the server's error. */
  async setStatModifier(
    tokenId: string,
    statId: string,
    modifier: number,
  ): Promise<CharacterSheet> {
    const sheet = await firstValueFrom(
      this.api.setStatModifier(this.store.requireSessionId(), tokenId, statId, modifier),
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
      this.api.setSheetGear(this.store.requireSessionId(), tokenId, { gearId, active }),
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
      this.api.setSheetGear(this.store.requireSessionId(), tokenId, { gearId, durability }),
    );
    this.store.sheetChanged(sheet);
    return sheet;
  }

  /** GM: grants the experience held in the skills of a token's character; rejects with the server's error. */
  async grantHeldExperience(tokenId: string): Promise<CharacterSheet> {
    const sheet = await firstValueFrom(
      this.api.grantHeldExperience(this.store.requireSessionId(), tokenId),
    );
    this.store.sheetChanged(sheet);
    return sheet;
  }

  /** GM: grants the experience held on every sheet; resolves to how many characters had some. */
  grantAllHeldExperience(): Promise<number> {
    return firstValueFrom(this.api.grantAllHeldExperience(this.store.requireSessionId()));
  }

  /**
   * Adds experience (negative: takes some away) to a skill of a token's character, held when the GM gives it; says
   * so when it fails.
   */
  async addExperience(tokenId: string, skill: string, add: number): Promise<void> {
    try {
      this.store.sheetChanged(
        await firstValueFrom(
          this.api.addExperience(this.store.requireSessionId(), tokenId, skill, add),
        ),
      );
    } catch {
      this.store.lastError.set(`Could not change the experience in ${skill}.`);
    }
  }

  setCurrentHp(
    tokenId: string,
    locationId: string | null,
    current: number,
  ): Promise<CharacterSheet> {
    return firstValueFrom(
      this.api.setCurrentHp(this.store.requireSessionId(), tokenId, locationId, current),
    );
  }
}
