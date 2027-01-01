import {
  Component,
  computed,
  effect,
  input,
  output,
  Signal,
  untracked,
  WritableSignal,
} from '@angular/core';
import type { UnsavedWhy } from '../core/board.store';
import { isSaved } from '../core/sent-texts';

/** What the GM does with a text that could not be saved. */
export type Settled = 'save' | 'discard';

/** What the windows call the fields with texts. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  title: 'Title',
  name: 'Name',
  playerText: 'Text for players',
  gmText: 'Only for you (GM)',
};

/**
 * At the foot of a window whose text could not be saved, as the board was away: says so, and has the GM save it, once
 * the board is back and shows who sees the thing now, or go back to what is saved. When somebody else changed the same
 * text meanwhile, it shows what is saved, which saving would replace.
 */
@Component({
  selector: 'app-unsaved-text',
  template: `
    <span role="status">{{ says() }}</span>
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
    @if (saved().length) {
      <details>
        <summary>See the saved text</summary>
        @for (text of saved(); track text.label) {
          <div class="caps-label">{{ text.label }}</div>
          <p>{{ text.text || '(empty)' }}</p>
        }
      </details>
    }
  `,
  styles: `
    :host {
      position: sticky;
      bottom: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm);
      border: 1px solid var(--warning);
      border-radius: var(--radius-sm);
      background: var(--warning-bg);
      font-size: var(--text-sm);
    }
    span {
      flex: 1 1 8rem;
    }
    details {
      flex: 1 0 100%;
      max-height: 8rem;
      overflow-y: auto;
    }
    summary {
      cursor: pointer;
    }
    p {
      margin: 0 0 var(--space-xs);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
  `,
})
export class UnsavedText {
  readonly maySave = input.required<boolean>();
  readonly why = input<UnsavedWhy>('away');
  /** The thing as it is saved, and what was typed in it: to show the one beside the other when both changed. */
  readonly thing = input<object>({});
  readonly typed = input<object | null>(null);
  readonly settled = output<Settled>();

  protected readonly says = computed(() => {
    if (!this.maySave()) {
      return 'Not saved. You can save it once the board is back.';
    }
    switch (this.why()) {
      case 'away':
        return 'Not saved. Check who sees it now, then save.';
      case 'lost':
        return 'The connection dropped before this was saved. Check who sees it now, then save.';
      case 'refused':
        return 'This was not saved, as the server refused a change. Check it and who sees it now, then save.';
      case 'changed':
        return 'This may not have been saved, and the text has changed since. Check who sees it now, then save yours over it.';
    }
  });

  protected readonly saved = computed(() => {
    if (this.why() !== 'changed') {
      return [];
    }
    const thing = this.thing() as Readonly<Record<string, string | null | undefined>>;
    return Object.keys(this.typed() ?? {}).map((field) => ({
      label: FIELD_LABELS[field] ?? field,
      text: thing[field] ?? '',
    }));
  });
}

/** Marks a thing in a list whose text is not saved, until the GM saves or discards it in its window. */
@Component({
  selector: 'app-unsaved-mark',
  template: `<span aria-hidden="true">!</span><span class="sr-only">Not saved</span>`,
  host: { title: 'What you typed in it is not saved: open it to save or discard it' },
  styles: `
    :host {
      flex: none;
      width: 1.1rem;
      text-align: center;
      font-weight: 600;
      border: 1px solid var(--warning);
      border-radius: var(--radius-sm);
      background: var(--warning-bg);
      font-size: var(--text-xs, 0.75rem);
      white-space: nowrap;
    }
  `,
})
export class UnsavedMark {}

/**
 * Fills the editable copies of a window's texts with those of the thing, and with what was not saved of them. What the
 * GM typed stays while it is {@code held}, as its echoes come back one by one (see {@link BoardStore.heldOf}); a text
 * that is not follows the board when another GM changes it, so that no old one is typed on. The server tidies a name:
 * that is not filled in, as the GM may be typing on. One the GM did not give ({@code unnamed}) leaves the field empty, to
 * be its hint.
 */
export function seedTexts<T extends { readonly id: string }>(
  thing: Signal<T>,
  unsaved: Signal<Partial<NoInfer<T>> | null>,
  held: Signal<Partial<NoInfer<T>> | null>,
  copies: Readonly<Record<string, WritableSignal<string>>>,
  unnamed: (thing: T) => string,
): void {
  let seeded: string | null = null;
  let hadUnsaved = false;
  const textOf = (texts: object | null, field: string) =>
    (texts as Readonly<Record<string, string | null | undefined>> | null)?.[field];
  const of = { unnamed: (one: object) => unnamed(one as T) };
  effect(() => {
    const now = thing();
    const notSaved = unsaved();
    const waiting = held();
    const anew = now.id !== seeded || (hadUnsaved && !notSaved);
    untracked(() => {
      for (const [field, copy] of Object.entries(copies)) {
        const saved = textOf(now, field) ?? '';
        const as = (text: string) => ({ ...now, [field]: text });
        const shown = (text: string) => (isSaved(field, '', as(text), of) ? '' : text);
        const typed = textOf(waiting, field);
        const mine = textOf(notSaved, field);
        const text = copy();
        if (mine != null && !anew && isSaved(field, text, as(mine), of)) {
          continue; // typed here, be it a name like the hint on the way to a longer one
        }
        if (mine != null || anew) {
          copy.set(shown(mine ?? (now.id === seeded ? typed : null) ?? saved));
        } else if (
          !(typed != null && isSaved(field, text, as(typed), of)) &&
          !isSaved(field, text, now, of)
        ) {
          copy.set(shown(saved));
        }
      }
    });
    seeded = now.id;
    hadUnsaved = !!notSaved;
  });
}
