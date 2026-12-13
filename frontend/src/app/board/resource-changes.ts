import { inject, Injectable } from '@angular/core';
import { errorText } from '../core/api-error';
import { SheetCommands } from '../core/commands/sheet-commands';
import { ResourceAmount, ResourceChanged } from '../core/models';
import { TypedChange } from '../core/resource-amounts';
import { NoticeService } from '../ui/notices';

/**
 * Changes how much of a resource a character has, from its sheet or the PC/NPC list, at once. A change to a resource
 * everyone sees went in the Dice log; a notice then tells it with Undo for as long as notices with a button stay,
 * which puts back what it had and strikes the line through. A refusal is told in a notice.
 */
@Injectable({ providedIn: 'root' })
export class ResourceChanges {
  private readonly sheetCommands = inject(SheetCommands);
  private readonly notices = inject(NoticeService);

  /** Saves the change of the token's character's resource; {@code who} names the character in the notice. */
  async change(
    tokenId: string,
    who: string,
    amount: ResourceAmount,
    change: TypedChange,
  ): Promise<void> {
    let changed: ResourceChanged;
    try {
      changed = await this.sheetCommands.setResource(tokenId, {
        resourceId: amount.id,
        ...change,
      });
    } catch (e) {
      this.notices.error(errorText(e, `Could not change ${amount.name}.`));
      return;
    }
    const { line, from } = changed;
    if (line === null || from === null) {
      return;
    }
    const now = changed.sheet.resources?.find((r) => r.id === amount.id)?.current;
    this.notices.info(`${who} · ${amount.name} ${from} → ${now ?? '?'}`, {
      label: 'Undo',
      run: () => void this.undo(tokenId, amount, line, from),
    });
  }

  private async undo(tokenId: string, amount: ResourceAmount, line: string, from: number) {
    try {
      await this.sheetCommands.setResource(tokenId, {
        resourceId: amount.id,
        value: from,
        undo: line,
      });
    } catch (e) {
      this.notices.error(errorText(e, `Could not take back the change of ${amount.name}.`));
    }
  }
}
