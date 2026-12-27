import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { LibraryLabel } from '../core/models';
import { Icon } from '../ui/icon';
import { LABEL_LIMIT, matchLabels } from './label-match';
import { LABEL_LIST_STYLES } from './label-styles';
import { valueOf } from '../ui/dom-events';
import { LimitsService } from '../core/limits';

/**
 * Chooses library labels: the chosen ones as tags with a × each, a search for the others, and the labels that match it
 * listed A to Z, wrapping like words in a sentence (at most {@link LABEL_LIMIT}; see matchLabels). A click on a match, or Enter for the first, adds it. With
 * {@code create}, a + after the search opens a field for a new label (filled in with the search), and Enter creates it.
 * The library uses it both to filter by labels and to label the selected picture.
 */
@Component({
  selector: 'app-label-picker',
  imports: [Icon],
  template: `
    @if (chosen().length || none()) {
      <div class="chosen">
        @for (label of chosen(); track label.id) {
          <span class="tag">
            {{ label.name }}
            <button
              type="button"
              class="remove"
              [attr.aria-label]="removeText()(label.name)"
              [title]="removeText()(label.name)"
              (click)="removed.emit(label.id)"
            >
              ×
            </button>
          </span>
        } @empty {
          <span class="hint">{{ none() }}</span>
        }
        @if (clearable() && chosen().length) {
          <button type="button" class="link" (click)="cleared.emit()">Clear labels</button>
        }
      </div>
    }
    <div class="search-row">
      @if (creating()) {
        <form class="new-label" (submit)="submitNew($event)">
          <input
            #newLabel
            name="newLabel"
            aria-label="New label"
            placeholder="New label"
            [attr.maxlength]="limits().labelLength"
            [value]="query()"
            (input)="typed($event)"
            (keydown.escape)="cancelNew()"
            (blur)="leftNew()"
          />
          <button type="submit" aria-label="Create label" title="Create label">
            <app-icon name="check" [size]="14" />
          </button>
        </form>
      } @else {
        <input
          #search
          type="search"
          [attr.name]="searchName()"
          [attr.aria-label]="searchText()"
          placeholder="Find a label"
          [value]="query()"
          (input)="typed($event)"
          (keydown.enter)="addFirst($event)"
        />
        @if (create()) {
          <button #plus type="button" aria-label="New label" title="New label" (click)="startNew()">
            <app-icon name="plus" [size]="14" />
          </button>
        }
      }
    </div>
    <div class="matches" role="group" aria-label="Matching labels">
      @for (label of matches(); track label.id) {
        <button type="button" class="tag match" (click)="add(label.id)">
          {{ label.name }}
          @if (showCounts()) {
            <span class="count">{{ label.count }}</span>
          }
        </button>
      } @empty {
        <!-- Nothing to offer: there are no labels yet (and how to make one), or every one is chosen already. -->
        <span class="hint">
          @if (!query().trim() && !labels().length) {
            @if (create() && !creating()) {
              No labels yet. Use + to create one.
            } @else {
              No labels yet.
            }
          } @else if (!query().trim()) {
            Every label is chosen.
          } @else if (alreadyChosen(); as label) {
            {{ label.name }} is already chosen.
          } @else if (create() && !creating()) {
            No label matches. Use + to create “{{ query().trim() }}”.
          } @else {
            No label matches.
          }
        </span>
      }
      @if (found().more) {
        <span class="hint">and {{ found().more }} more — type to narrow</span>
      }
    </div>
  `,
  styles: [
    LABEL_LIST_STYLES,
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
        min-width: 0;
      }
      .chosen {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
        align-items: center;
      }
      /* The × that takes a label off: part of its tag, without a button's box. */
      .remove {
        background: none;
        border: none;
        padding: 0;
        color: var(--muted);
      }
      .search-row,
      .new-label {
        display: flex;
        gap: 0.35rem;
        align-items: center;
      }
      .search-row input {
        flex: 1;
        min-width: 0;
      }
      .new-label {
        flex: 1;
        min-width: 0;
      }
    `,
  ],
})
export class LabelPicker {
  protected readonly limits = inject(LimitsService).limits;
  private readonly injector = inject(Injector);
  /** Every label there is. */
  readonly labels = input.required<readonly LibraryLabel[]>();
  /** The labels chosen, shown as tags. */
  readonly chosen = input.required<readonly { id: string; name: string }[]>();
  /** What to say when none is chosen; empty hides the tags' row then. */
  readonly none = input('');
  /** Whether the matches show how many pictures carry each label. */
  readonly showCounts = input(false);
  /** Whether Clear labels takes off every chosen label at once. */
  readonly clearable = input(false);
  /** The name of the search field. */
  readonly searchName = input('labelSearch');
  /** What the search field is for, to screen readers. */
  readonly searchText = input('Find a label');
  /** What a tag's × does, to screen readers, for the label's name. */
  readonly removeText = input<(name: string) => string>((name) => `Remove ${name}`);
  /**
   * Creates a label by name, saying whether it worked (the field stays open with the name when not); without it there
   * is no +.
   */
  readonly create = input<((name: string) => Promise<boolean>) | null>(null);
  /** How many matches show at most. */
  readonly limit = input(LABEL_LIMIT);
  /** A label chosen, by id. */
  readonly added = output<string>();
  /** A chosen label taken off, by id. */
  readonly removed = output<string>();
  /** Clear labels clicked. */
  readonly cleared = output<void>();

  /** What is typed in the search, or in the new label's field. */
  protected readonly query = signal('');
  /** Whether the new label's field shows instead of the search. */
  protected readonly creating = signal(false);
  /** The labels not chosen whose names contain what is typed, at most {@link limit}, A to Z (see matchLabels). */
  protected readonly found = computed(() =>
    matchLabels(this.labels(), this.query(), new Set(this.chosen().map((l) => l.id)), this.limit()),
  );
  protected readonly matches = computed(() => this.found().shown);
  /** The chosen label named exactly as typed (in any case), if any. */
  protected readonly alreadyChosen = computed(() => {
    const query = this.query().trim().toLowerCase();
    return this.chosen().find((l) => l.name.toLowerCase() === query) ?? null;
  });
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');
  private readonly plus = viewChild<ElementRef<HTMLButtonElement>>('plus');
  private readonly newLabel = viewChild<ElementRef<HTMLInputElement>>('newLabel');
  /** Whether a new label is being created, waiting for the server. */
  private submitting = false;

  /** Empties the search and closes the new label's field, as when picking for something else. */
  reset(): void {
    this.query.set('');
    this.creating.set(false);
  }

  /** Puts the focus in the search once it is drawn, to type a label at once (as after an upload). */
  focusSearch(): void {
    this.focusAfterRender(() => this.search());
  }

  protected typed(event: Event): void {
    this.query.set(valueOf(event));
  }

  protected add(labelId: string): void {
    this.added.emit(labelId);
    this.reset();
    this.focusAfterRender(() => this.search());
  }

  protected addFirst(event: Event): void {
    event.preventDefault();
    const first = this.matches()[0];
    if (first) {
      this.add(first.id);
    }
  }

  protected startNew(): void {
    this.creating.set(true);
    this.focusAfterRender(() => this.newLabel(), true);
  }

  protected cancelNew(): void {
    this.creating.set(false);
    this.focusAfterRender(() => this.plus());
  }

  /** Leaving the new label's field empty closes it. */
  protected leftNew(): void {
    if (this.creating() && !this.query().trim()) {
      this.creating.set(false);
    }
  }

  /**
   * Creates the label named in the field. A label by that name (in any case) is used instead, as creating it again
   * would fail; a second submit while the first is still waiting for the server is ignored.
   */
  protected async submitNew(event: Event): Promise<void> {
    event.preventDefault();
    const name = this.query().trim();
    const create = this.create();
    if (!name || !create || this.submitting) {
      return;
    }
    const existing = this.labels().find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (this.chosen().some((l) => l.id === existing.id)) {
        this.reset();
        this.focusAfterRender(() => this.search());
      } else {
        this.add(existing.id);
      }
      return;
    }
    this.submitting = true;
    try {
      if (await create(name)) {
        this.reset();
        this.focusAfterRender(() => this.search());
      }
    } finally {
      this.submitting = false;
    }
  }

  /** Focuses a field once it is shown (it may only appear with the next render), selecting its text if asked. */
  private focusAfterRender(
    target: () => ElementRef<HTMLInputElement | HTMLButtonElement> | undefined,
    select = false,
  ): void {
    afterNextRender(
      () => {
        const element = target()?.nativeElement;
        element?.focus();
        if (select && element instanceof HTMLInputElement) {
          element.select();
        }
      },
      { injector: this.injector },
    );
  }
}
