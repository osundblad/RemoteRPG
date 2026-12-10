import { Injectable, signal } from '@angular/core';
import { CharacterSheet } from '../../core/models';

/**
 * What the sheet panel loads its sheet from in the designer, in place of the board's actions: the sample character or
 * a PC's or NPC's sheet, only shown (the panel is read only there), and never saved.
 */
@Injectable()
export class SheetPreview {
  /** The designer is the GM's. */
  readonly isGm = signal(true).asReadonly();
  /** A sheet shown again, e.g. the sample once the campaign's stats are there. */
  readonly changedSheet = signal<CharacterSheet | null>(null);
  /** The sheets the preview can show, by token id. */
  private readonly sheets = new Map<string, CharacterSheet>();

  /** Makes {@code sheet} the one shown for the token, at once if it is shown now. */
  show(tokenId: string, sheet: CharacterSheet): void {
    this.sheets.set(tokenId, sheet);
    this.changedSheet.set({ ...sheet, tokenIds: [...new Set([...sheet.tokenIds, tokenId])] });
  }

  loadSheet(tokenId: string): Promise<CharacterSheet> {
    const sheet = this.sheets.get(tokenId);
    return sheet ? Promise.resolve(sheet) : Promise.reject(new Error('No sheet to show'));
  }

  /** A roll from the sheet, which the designer's read-only panel does not offer. */
  sheetRoll(): void {
    // Nothing: the designer has no dice log to roll in.
  }

  /** The panel's window button, which the designer does not show. */
  openSheetWindow(): void {
    // Nothing: the designer has no board to open windows over.
  }
}
