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
import { isEmptyName, sameText } from '../core/sent-texts';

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

/** At most this many of the texts a field had are kept to know them again. */
const MOST_KNOWN = 20;

/**
 * Fills the editable copies of a window's texts when it shows another thing, with what was not saved of them, and
 * again when that was saved or discarded. A text the GM has not touched follows the board when another GM changes it,
 * so that no old one is typed on; what the GM typed stays, also as the server's echoes of it come back one by one.
 */
export function seedTexts<T extends { readonly id: string }>(
  thing: Signal<T>,
  unsaved: Signal<Partial<NoInfer<T>> | null>,
  copies: Readonly<Record<string, WritableSignal<string>>>,
): void {
  let seeded: string | null = null;
  let hadUnsaved = false;
  /** What the board had of each field while the window said the same, the newest last. */
  const known = new Map<string, readonly string[]>();
  const follow = (field: string, copy: WritableSignal<string>, saved: string, own: boolean) => {
    const text = copy();
    const before = known.get(field)!;
    if (sameText(field, text, saved)) {
      known.set(field, [...before.filter((one) => one !== saved), saved].slice(-MOST_KNOWN));
    } else if (before.includes(saved)) {
      known.set(field, [saved]); // an echo of an earlier text, or the last one was refused
    } else if (!own && sameText(field, text, before.at(-1)) && !isEmptyName(field, text)) {
      copy.set(saved);
      known.set(field, [saved]);
    }
  };
  effect(() => {
    const now = thing();
    const texts = unsaved() as Readonly<Record<string, string>> | null;
    const anew = now.id !== seeded || (hadUnsaved && !texts);
    untracked(() => {
      for (const [field, copy] of Object.entries(copies)) {
        const saved = (now as Readonly<Record<string, unknown>>)[field] ?? '';
        if (anew) {
          copy.set(texts?.[field] ?? String(saved));
          known.set(field, [String(saved)]);
        } else {
          follow(field, copy, String(saved), !!texts && field in texts);
        }
      }
    });
    seeded = now.id;
    hadUnsaved = !!texts;
  });
}
