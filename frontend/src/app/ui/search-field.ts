import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Completion, ItemLabel, labelCompletions } from '../core/labels';

let nextId = 0;

/**
 * A search field that completes the part being typed, as GitHub's and Slack's do: {@code lab} to {@code label:}, and
 * after {@code label:} the labels there are, with how many items carry each. Tab takes the marked completion (the
 * first, when the arrow keys marked none), Enter only one marked with the arrow keys, a click any; Escape closes the
 * list. Otherwise Enter and Escape are the page's: {@code enter} and {@code escape} say they were pressed.
 */
@Component({
  selector: 'app-search-field',
  template: `
    <span class="field">
      <input
        #box
        type="search"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        aria-autocomplete="list"
        [attr.aria-label]="label()"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="listId"
        [attr.aria-activedescendant]="open() && active() >= 0 ? listId + '-' + active() : null"
        [placeholder]="placeholder()"
        [title]="hint()"
        [value]="value()"
        (input)="typed(box)"
        (click)="moved(box)"
        (keyup)="moved(box)"
        (select)="moved(box)"
        (focus)="focused.set(true); moved(box)"
        (blur)="focused.set(false)"
        (keydown)="key($event)"
      />
      @if (open()) {
        <ul
          class="plain-list completions floating"
          role="listbox"
          [id]="listId"
          aria-label="Completions"
        >
          @for (c of completions(); track c.insert; let i = $index) {
            <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the completions are taken from the keyboard in the search field (arrows, Tab and Enter) -->
            <li
              role="option"
              [id]="listId + '-' + i"
              [class.active]="i === active()"
              [attr.aria-selected]="i === active()"
              (mousedown)="$event.preventDefault()"
              (click)="take(c)"
            >
              <span class="text">{{ c.text }}</span>
              <span class="detail">{{ c.detail }}</span>
            </li>
          }
        </ul>
      }
    </span>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .field {
      position: relative;
      display: block;
    }
    input {
      box-sizing: border-box;
      width: 100%;
      padding: var(--space-xs) var(--space-sm);
    }
    /* A dropdown under the field (a global .floating card, with smaller corners), as the gear picker's. */
    .completions {
      position: absolute;
      z-index: var(--z-dropdown);
      top: 100%;
      left: 0;
      min-width: 100%;
      max-height: 16rem;
      overflow-y: auto;
      margin: var(--space-2xs) 0 0;
      padding: var(--space-xs) 0;
      border-radius: var(--radius-sm);
    }
    li {
      display: flex;
      justify-content: space-between;
      gap: var(--space-md);
      padding: var(--space-xs) var(--space-sm);
      white-space: nowrap;
      cursor: pointer;
    }
    li.active {
      background: var(--accent-fill);
    }
    .detail {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class SearchField {
  readonly value = model('');
  readonly label = input.required<string>();
  readonly placeholder = input('');
  /** What the field's tooltip says it finds; with labels to complete, it says how too. */
  readonly tip = input('');
  /** The labels a {@code label:} part may be completed to; none: nothing is completed. */
  readonly labels = input<readonly ItemLabel[]>([]);
  /** Enter, when it took no completion. */
  readonly enter = output<KeyboardEvent>();
  /** Escape, when the list of completions was not open. */
  readonly escape = output<KeyboardEvent>();

  protected readonly listId = `search-field-${nextId++}`;
  protected readonly focused = signal(false);
  /** Where the caret is in the field. */
  private readonly caret = signal(0);
  /** Escape closed the list; typing opens it again. */
  private readonly closed = signal(false);
  /** The completion marked with the arrow keys; -1: none. */
  protected readonly active = signal(-1);
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');
  private readonly injector = inject(Injector);

  protected readonly completions = computed<Completion[]>(() =>
    this.labels().length ? labelCompletions(this.value(), this.caret(), this.labels()) : [],
  );
  protected readonly open = computed(
    () => this.focused() && !this.closed() && this.completions().length > 0,
  );
  protected readonly hint = computed(() =>
    this.labels().length
      ? `${this.tip()} Type label: and a label to show only what carries it (Tab completes).`.trim()
      : this.tip(),
  );

  protected typed(box: HTMLInputElement): void {
    this.value.set(box.value);
    this.closed.set(false);
    this.active.set(-1);
    this.moved(box);
  }

  protected moved(box: HTMLInputElement): void {
    this.caret.set(box.selectionStart ?? box.value.length);
  }

  protected key(event: KeyboardEvent): void {
    if (event.isComposing) {
      return;
    }
    const count = this.completions().length;
    if (this.open() && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.active.update((i) => (i < 0 ? (step > 0 ? 0 : count - 1) : (i + step + count) % count));
    } else if (this.open() && event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      this.take(this.completions()[Math.max(this.active(), 0)]);
    } else if (event.key === 'Enter') {
      const marked = this.open() ? this.completions()[this.active()] : undefined;
      if (marked) {
        event.preventDefault();
        this.take(marked);
      } else {
        this.enter.emit(event);
      }
    } else if (event.key === 'Escape') {
      if (this.open()) {
        // Also keeps the browser from emptying the field: the list goes first.
        event.preventDefault();
        event.stopPropagation();
        this.closed.set(true);
        this.active.set(-1);
      } else {
        this.escape.emit(event);
      }
    }
  }

  /**
   * Puts the completion in place of the part it completes, the caret after it: in the field at once, so that a key
   * pressed before the next render (its keyup, or the next letter) finds them there and not the text before.
   */
  protected take(completion: Completion): void {
    const text = this.value();
    const next = text.slice(0, completion.start) + completion.insert + text.slice(completion.end);
    const at = completion.start + completion.insert.length;
    const box = this.box().nativeElement;
    box.value = next;
    box.setSelectionRange(at, at);
    this.value.set(next);
    this.caret.set(at);
    this.active.set(-1);
    // Should a completion clicked in the list have taken the focus, it goes back to the field. Not else: what was
    // typed before this render moved the caret on.
    afterNextRender(
      () => {
        if (box.ownerDocument.activeElement !== box) {
          box.focus();
          box.setSelectionRange(at, at);
        }
      },
      { injector: this.injector },
    );
  }
}
