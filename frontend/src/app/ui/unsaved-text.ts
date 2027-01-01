import { Component, effect, input, output, Signal, untracked } from '@angular/core';

/** What the GM does with a text that could not be saved. */
export type Settled = 'save' | 'discard';

/**
 * At the foot of a window whose text could not be saved, as the board was away: says so, and has the GM save it, once
 * the board is back and shows who sees the thing now, or go back to what is saved.
 */
@Component({
  selector: 'app-unsaved-text',
  template: `
    <span role="status">{{
      maySave()
        ? 'Not saved. Check who sees it now, then save.'
        : 'Not saved. You can save it once the board is back.'
    }}</span>
    <button type="button" class="small" [disabled]="!maySave()" (click)="settled.emit('save')">
      Save
    </button>
    <button
      type="button"
      class="small"
      title="Go back to the text that is saved"
      (click)="settled.emit('discard')"
    >
      Discard
    </button>
  `,
  styles: `
    :host {
      position: sticky;
      bottom: 0;
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm);
      border: 1px solid var(--warning);
      border-radius: var(--radius-sm);
      background: var(--warning-bg);
      font-size: var(--text-sm);
    }
    span {
      flex: 1;
    }
  `,
})
export class UnsavedText {
  readonly maySave = input.required<boolean>();
  readonly settled = output<Settled>();
}

/**
 * Fills the editable copies of a window's texts when it shows another thing, with what was not saved of them, and
 * again when that was saved or discarded; not otherwise, so that an echo of the server does not undo the typing.
 */
export function seedTexts<T extends { readonly id: string }>(
  thing: Signal<T>,
  unsaved: Signal<Partial<NoInfer<T>> | null>,
  seed: (thing: T) => void,
): void {
  let seeded: string | null = null;
  let hadUnsaved = false;
  effect(() => {
    const now = thing();
    const texts = unsaved();
    if (now.id !== seeded || (hadUnsaved && !texts)) {
      untracked(() => seed({ ...now, ...texts }));
    }
    seeded = now.id;
    hadUnsaved = !!texts;
  });
}
