import {
  afterRenderEffect,
  booleanAttribute,
  Component,
  computed,
  ElementRef,
  input,
  model,
  output,
  untracked,
  viewChild,
} from '@angular/core';

/**
 * How an edit in place is started: by double-clicking the shown value or pressing F2 on it (for what is changed
 * seldom, as a map tab is renamed), or by a worded link button beside the value.
 */
export type InlineEditTrigger = 'double-click' | 'button';

/**
 * Moves the focus as an edit in place opens and closes: into its field, with the text selected, once it shows; and
 * back to what started the edit once it has closed (Save, Cancel or Escape), unless the focus has gone somewhere else
 * meanwhile, e.g. into the edit of another row that opened as this one closed. Call it in a constructor, as it runs
 * after each render.
 *
 * @param editing whether the edit is open
 * @param field the field that gets the focus when the edit opens
 * @param trigger what started the edit, shown again once it has closed
 */
export function moveFocusWithEdit(
  editing: () => boolean,
  field: () => HTMLElement | undefined,
  trigger: () => HTMLElement | undefined,
): void {
  let wasEditing = false;
  afterRenderEffect(() => {
    const open = editing();
    untracked(() => {
      if (open && !wasEditing) {
        const element = field();
        element?.focus();
        if (element instanceof HTMLInputElement) {
          element.select();
        }
      } else if (!open && wasEditing && focusLost()) {
        trigger()?.focus();
      }
    });
    wasEditing = open;
  });
}

/** Whether nothing has the focus, as when the focused field has just been removed. */
function focusLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
}

/**
 * A value shown as text that is changed in place: the page's text for it (projected) and, as {@link trigger} says,
 * either a worded link button beside it or nothing more (double-click the value, or press F2 on it). Starting the edit
 * shows a field with the value, Save and Cancel, and puts the cursor in the field. Enter or Save hands the typed value
 * to the page ({@link save}), which saves it and closes the edit, or keeps it open and passes in why the server
 * refused it ({@link error}); Escape or Cancel closes it as it was. Once it closes, the focus goes back to the value or
 * the button. The host has the class {@code editing} while the field shows, so a page can style the two states.
 */
@Component({
  selector: 'app-inline-edit',
  host: { '[class.editing]': 'editing()' },
  template: `
    @if (editing()) {
      <form (submit)="$event.preventDefault(); submit(field.value)" (keydown.escape)="cancel()">
        <input
          #field
          type="text"
          [attr.name]="name() || null"
          [attr.maxlength]="maxLength() ?? null"
          [attr.placeholder]="placeholder() || null"
          [required]="required()"
          [attr.aria-label]="label()"
          [value]="opened()"
        />
        <button type="submit" class="small" [disabled]="busy()">
          {{ busy() ? 'Saving...' : 'Save' }}
        </button>
        <button type="button" class="small" (click)="cancel()">Cancel</button>
        @if (error(); as message) {
          <span class="problem" role="alert">{{ message }}</span>
        }
      </form>
    } @else {
      <span
        #shown
        class="value"
        [class.by-double-click]="byDoubleClick()"
        [attr.tabindex]="byDoubleClick() ? 0 : null"
        [attr.title]="byDoubleClick() ? 'Double-click to change' : null"
        [attr.aria-label]="byDoubleClick() ? (triggerLabel() ?? null) : null"
        (dblclick)="openBy('double-click')"
        (keydown.f2)="openBy('double-click')"
        ><ng-content
      /></span>
      @if (!byDoubleClick()) {
        <button
          #button
          type="button"
          class="link"
          [attr.aria-label]="triggerLabel() ?? null"
          (click)="openBy('button')"
        >
          {{ buttonText() }}
        </button>
      }
    }
  `,
  styles: `
    :host {
      display: inline-block;
      max-width: 100%;
    }
    form {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
    }
    input {
      flex: 1;
      min-width: 8rem;
    }
    .problem {
      flex-basis: 100%;
      white-space: pre-line;
    }
    /* Changed by double-click: marked as something that does more than show text. */
    .by-double-click {
      cursor: default;
      border-bottom: 1px dotted var(--muted);
    }
    button.link {
      margin-left: var(--space-xs);
    }
  `,
})
export class InlineEdit {
  /** The value as saved; the field starts with it. */
  readonly value = input.required<string>();
  /** The field's accessible name, e.g. "New name for Ada". */
  readonly label = input.required<string>();
  /** How the edit is started: by double-click (or F2) on the value, or by a button beside it. */
  readonly trigger = input<InlineEditTrigger>('button');
  /** The button's word, when started by a button. */
  readonly buttonText = input('Change');
  /**
   * The accessible name of what starts the edit: of the button (e.g. "Rename Ada"), or of the value, saying what it is
   * and how it is changed (e.g. "Owner of Dragons: ada@example.com. Double-click or press F2 to change.").
   */
  readonly triggerLabel = input<string>();
  /** The field's name, for a page's own lookups (and its specs). */
  readonly name = input<string>();
  /** The most characters the field takes. */
  readonly maxLength = input<number>();
  /** A hint in the empty field, e.g. what to type. */
  readonly placeholder = input<string>();
  /** Whether an empty (or blank) value cannot be saved. */
  readonly required = input(false, { transform: booleanAttribute });
  /** Whether the page is saving the value: Save waits meanwhile. */
  readonly busy = input(false);
  /** Why the last save failed, shown under the field until the page clears it. */
  readonly error = input<string | null>(null);
  /** Whether the field shows. The page closes the edit by setting it false once the value is saved. */
  readonly editing = model(false);

  /** Enter or Save: the typed value, as typed, for the page to save. */
  readonly save = output<string>();
  /** Escape or Cancel: the edit closed and the value stays as it was. */
  readonly canceled = output<void>();

  /** The value as it was when the field opened: one saved elsewhere meanwhile does not replace what is typed. */
  protected readonly opened = computed(() => (this.editing() ? untracked(this.value) : ''));
  protected readonly byDoubleClick = computed(() => this.trigger() === 'double-click');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly shown = viewChild<ElementRef<HTMLElement>>('shown');
  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');

  constructor() {
    moveFocusWithEdit(
      () => this.editing(),
      () => this.field()?.nativeElement,
      () => (this.button() ?? this.shown())?.nativeElement,
    );
  }

  /** Opens the field, when asked the way this edit is started. */
  protected openBy(how: InlineEditTrigger): void {
    if (how === this.trigger()) {
      this.editing.set(true);
    }
  }

  protected submit(text: string): void {
    if (this.busy() || (this.required() && !text.trim())) {
      return;
    }
    this.save.emit(text);
  }

  protected cancel(): void {
    this.editing.set(false);
    this.canceled.emit();
  }
}
