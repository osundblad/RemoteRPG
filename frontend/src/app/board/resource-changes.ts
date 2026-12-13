import { inject, Injectable } from '@angular/core';
import { errorText } from '../core/api-error';
import { SheetCommands } from '../core/commands/sheet-commands';
import { ResourceAmount, ResourceChanged } from '../core/models';
import { TypedChange } from '../core/resource-amounts';
import { NoticeService } from '../ui/notices';

/**
 * Changes how much of a resource a character has, from its sheet or the PC/NPC list, at once. A notice tells the
 * change with Undo for as long as notices with a button stay, which puts back what it had (and strikes the Dice log
 * line through, for a resource everyone sees). One notice per character and resource: another change while it is
 * shown takes its place and keeps where the run of changes began, so several clicks are taken back together. A
 * refusal is told in a notice.
 */
@Injectable({ providedIn: 'root' })
export class ResourceChanges {
  private readonly sheetCommands = inject(SheetCommands);
  private readonly notices = inject(NoticeService);
  /** The notice each character's resource last got, by token and resource, and how much it had before. */
  private readonly told = new Map<string, { notice: number; from: number }>();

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
    const now = changed.sheet.resources?.find((r) => r.id === amount.id)?.current;
    if (now === undefined) {
      return;
    }
    const key = `${tokenId} ${amount.id}`;
    const earlier = this.told.get(key);
    const shown = earlier && this.notices.notices().some((n) => n.id === earlier.notice);
    if (shown) {
      this.notices.dismiss(earlier.notice);
    }
    // The Dice log line knows where it began; otherwise the run of changes this notice tells, or this one.
    const from = changed.from ?? (shown ? earlier.from : amount.current);
    const line = changed.line;
    if (line === null && from === now) {
      this.told.delete(key);
      return;
    }
    const notice = this.notices.info(`${who} · ${amount.name} ${from} → ${now}`, {
      label: 'Undo',
      run: () => {
        this.told.delete(key);
        void this.undo(tokenId, amount, line, from);
      },
    });
    this.told.set(key, { notice, from });
  }

  private async undo(tokenId: string, amount: ResourceAmount, line: string | null, from: number) {
    try {
      await this.sheetCommands.setResource(tokenId, {
        resourceId: amount.id,
        value: from,
        ...(line === null ? {} : { undo: line }),
      });
    } catch (e) {
      this.notices.error(errorText(e, `Could not take back the change of ${amount.name}.`));
    }
  }
}
