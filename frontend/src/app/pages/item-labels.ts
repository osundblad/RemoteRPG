import { Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { ItemLabel, labelKey, tidyLabels } from '../core/labels';
import { LibraryLabel } from '../core/models';
import { matchLabels } from '../library/label-match';
import { LABEL_LIST_STYLES } from '../library/label-styles';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';

/** How many labels the list under the search offers at most. */
const SHOWN = 12;

/**
 * The labels of the open table or form, which say what it is for finding it (Svartfolk, Fällor): each as a tag with a
 * × that takes it off, and a + that opens a search of the project's labels, where a click (or Enter for the first)
 * puts one on and Enter creates what was typed when no label matches. Changes are the editor's to save or revert.
 */
@Component({
  selector: 'app-item-labels',
  imports: [Icon],
  template: `
    <div class="row" role="group" aria-label="Labels">
      <app-icon name="tag" [size]="14" class="mark" />
      @for (label of labels(); track label) {
        <span class="tag">
          {{ label }}
          @if (!readOnly()) {
            <button
              type="button"
              class="remove"
              [disabled]="disabled()"
              [attr.aria-label]="'Remove label ' + label"
              [title]="disabled() ? disabledTitle() : 'Remove label ' + label"
              (click)="remove(label)"
            >
              ×
            </button>
          }
        </span>
      }
      @if (!readOnly()) {
        <span class="adder">
          <button
            #add
            type="button"
            class="add"
            [disabled]="disabled()"
            [attr.aria-expanded]="open()"
            [title]="disabled() ? disabledTitle() : 'Add a label: what this is, to find it by'"
            (mousedown)="open() && $event.preventDefault()"
            (click)="toggle()"
          >
            <app-icon name="plus" [size]="12" />
            Label
          </button>
          @if (open()) {
            <div
              class="floating picker"
              role="dialog"
              aria-label="Add a label"
              (focusout)="left($event)"
            >
              <input
                #find
                type="search"
                aria-label="Find or create a label"
                placeholder="Find or create a label..."
                maxlength="50"
                [value]="query()"
                (input)="query.set(valueOf($event))"
                (keydown.enter)="enter($event)"
                (keydown.escape)="close($event)"
              />
              @if (quoted()) {
                <p class="hint" role="status">A label can't hold a quote (").</p>
              }
              @if (matches().shown.length) {
                <div class="matches" role="group" aria-label="Labels of the project">
                  @for (label of matches().shown; track label.id) {
                    <!-- mousedown keeps the focus in the search, so the click lands (Safari does not focus buttons) -->
                    <button
                      type="button"
                      class="tag match"
                      (mousedown)="$event.preventDefault()"
                      (click)="put(label.name)"
                    >
                      {{ label.name }} <span class="count">{{ label.count }}</span>
                    </button>
                  }
                  @if (matches().more) {
                    <span class="hint">{{ matches().more }} more: type to narrow</span>
                  }
                </div>
              } @else if (!query().trim()) {
                <p class="hint">No labels yet: type one.</p>
              }
              @if (creatable(); as name) {
                <button
                  type="button"
                  class="link create"
                  (mousedown)="$event.preventDefault()"
                  (click)="put(name)"
                >
                  Create "{{ name }}"
                </button>
              }
            </div>
          }
        </span>
      }
    </div>
  `,
  styles: [
    LABEL_LIST_STYLES,
    `
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
        align-items: center;
      }
      .mark {
        color: var(--muted);
      }
      /* The × that takes a label off: part of its tag, without a button's box. */
      .remove {
        background: none;
        border: none;
        padding: 0;
        color: var(--muted);
      }
      .adder {
        position: relative;
      }
      .add {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2xs);
        padding: 0 var(--space-sm);
        font-size: var(--text-sm);
      }
      .picker {
        position: absolute;
        z-index: var(--z-dropdown);
        top: 100%;
        left: 0;
        width: 18rem;
        display: flex;
        flex-direction: column;
        gap: var(--space-xs);
        margin-top: var(--space-2xs);
        padding: var(--space-sm);
      }
      .picker input {
        width: 100%;
        box-sizing: border-box;
      }
      .hint {
        margin: 0;
        color: var(--muted);
        font-size: var(--text-sm);
      }
      .create {
        align-self: flex-start;
      }
    `,
  ],
})
export class ItemLabels {
  /** The labels the item carries. */
  readonly labels = input.required<readonly string[]>();
  /** The labels of the project's tables and forms, offered to put on. */
  readonly known = input<readonly ItemLabel[]>([]);
  /** Only shows the labels: the project is another's. */
  readonly readOnly = input(false);
  readonly disabled = input(false);
  /** Why the labels can't be changed now, when {@code disabled}. */
  readonly disabledTitle = input('');
  /** The labels after a change. */
  readonly changed = output<string[]>();

  protected readonly valueOf = valueOf;
  protected readonly open = signal(false);
  protected readonly query = signal('');
  private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('add');
  private readonly findBox = viewChild<ElementRef<HTMLInputElement>>('find');

  /** The project's labels the item lacks that hold what was typed, as the library lists its labels. */
  protected readonly matches = computed(() => {
    const options: LibraryLabel[] = this.known().map((l) => ({
      id: l.key,
      name: l.name,
      count: l.count,
    }));
    const carried = new Set(this.labels().map(labelKey));
    return matchLabels(options, this.query(), carried, SHOWN);
  });
  protected readonly quoted = computed(() => this.query().includes('"'));
  /** What was typed, as a new label: when no label of the project, nor of the item, has that name. */
  protected readonly creatable = computed(() => {
    const [name] = tidyLabels([this.query()]);
    if (!name || this.quoted()) {
      return null;
    }
    const key = labelKey(name);
    const taken =
      this.known().some((l) => l.key === key) || this.labels().some((l) => labelKey(l) === key);
    return taken ? null : name;
  });

  protected toggle(): void {
    if (this.open()) {
      this.open.set(false);
      return;
    }
    this.query.set('');
    this.open.set(true);
    queueMicrotask(() => this.findBox()?.nativeElement.focus());
  }

  protected remove(label: string): void {
    this.changed.emit(this.labels().filter((l) => l !== label));
  }

  /** Puts a label on (once, whatever its case), keeping the search open for another. */
  protected put(name: string): void {
    if (name.includes('"')) {
      return;
    }
    this.changed.emit(tidyLabels([...this.labels(), name]));
    this.query.set('');
    this.findBox()?.nativeElement.focus();
  }

  /** Enter: the first label listed, else a new one of what was typed. */
  protected enter(event: Event): void {
    event.preventDefault();
    const name = this.matches().shown[0]?.name ?? this.creatable();
    if (name) {
      this.put(name);
    }
  }

  protected close(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.open.set(false);
    this.addButton()?.nativeElement.focus();
  }

  /** Closes the search once the focus leaves it (a click elsewhere), but not when it moves within it. */
  protected left(event: FocusEvent): void {
    const to = event.relatedTarget as Node | null;
    const picker = event.currentTarget as HTMLElement;
    if (!to || (!picker.contains(to) && to !== this.addButton()?.nativeElement)) {
      this.open.set(false);
    }
  }
}
