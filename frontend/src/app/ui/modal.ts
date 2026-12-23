import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';

let nextId = 0;

/** What Tab stops at inside a dialog. */
const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** The modals showing, the last on top: Escape cancels only that one. */
const showing: Modal[] = [];

/** Whether a modal dialog is open anywhere: then the page's keyboard shortcuts must not act behind it. */
export function anyModalOpen(): boolean {
  return showing.length > 0;
}

/**
 * The buttons of a {@link Modal}, in a row at its foot on the right: Cancel, then the action it is for. A
 * {@code .spacer} before a button puts the ones before it on the left (such as Download beside Done).
 */
@Component({
  selector: 'app-modal-actions',
  template: '<ng-content />',
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      align-items: center;
      gap: var(--space-sm);
      margin-top: var(--space-md);
    }
  `,
})
export class ModalActions {}

/**
 * A modal dialog box over a dimmed page, with a heading, the projected content below it, and its {@link ModalActions}
 * at the foot. Escape cancels the top one wherever the focus is; a click on the dimmed page cancels too unless
 * {@link closeOnBackdrop} is false (for dialogs holding a draft). It takes the focus when it opens (unless its content already has it), keeps Tab and
 * Shift+Tab going round its own controls rather than the page behind it, and gives the focus back when it closes.
 */
@Component({
  selector: 'app-modal',
  host: { '(document:keydown.escape)': 'escape()' },
  template: `
    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- a click outside the dialog closes it; Escape does from the keyboard -->
    <div class="backdrop" (click)="closeOnBackdrop() && canceled.emit()">
      <div
        #dialog
        class="dialog"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        [attr.aria-labelledby]="headingId"
        [style.width]="'min(' + width() + ', calc(100vw - 2rem))'"
        (click)="$event.stopPropagation()"
        (keydown.tab)="keepFocus($event)"
        (keydown.shift.tab)="keepFocus($event)"
      >
        <h2 [id]="headingId">{{ heading() }}</h2>
        <ng-content />
        <ng-content select="app-modal-actions" />
      </div>
    </div>
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--scrim);
      z-index: var(--z-modal);
    }
    .dialog {
      max-height: calc(100vh - 2rem);
      overflow: auto;
      padding: var(--space-lg);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-dialog);
    }
    .dialog:focus {
      outline: none;
    }
    h2 {
      margin: 0 0 0.75rem;
      font-size: var(--text-lg);
      overflow-wrap: anywhere;
    }
  `,
})
export class Modal {
  /** The title at the top of the box, which also names the dialog for screen readers. */
  readonly heading = input.required<string>();
  /** The widest the box gets, as a CSS length; it stays inside the window. */
  readonly width = input('26rem');
  /** Whether a click on the dimmed page cancels; false for a dialog holding a draft. */
  readonly closeOnBackdrop = input(true);

  /** Escape, or a click on the dimmed page: the parent closes the dialog. */
  readonly canceled = output<void>();

  protected readonly headingId = `modal-heading-${nextId++}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLElement>>('dialog');

  constructor() {
    const before = document.activeElement;
    showing.push(this);
    afterNextRender(() => {
      const box = this.dialog().nativeElement;
      if (!box.contains(document.activeElement)) {
        box.focus();
      }
    });
    inject(DestroyRef).onDestroy(() => {
      showing.splice(showing.indexOf(this), 1);
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus();
      }
    });
  }

  /** Tab from the last control goes to the first, Shift+Tab from the first (or the box itself) to the last. */
  protected keepFocus(event: Event): void {
    const key = event as KeyboardEvent;
    if (key.defaultPrevented) {
      return; // a dialog inside this one kept it already
    }
    const box = this.dialog().nativeElement;
    const controls = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = controls[0];
    const last = controls.at(-1);
    const active = document.activeElement;
    if (!first || !last) {
      key.preventDefault();
      box.focus();
    } else if (key.shiftKey && (active === first || active === box)) {
      key.preventDefault();
      last.focus();
    } else if (!key.shiftKey && active === last) {
      key.preventDefault();
      first.focus();
    }
  }

  protected escape(): void {
    if (showing.at(-1) === this) {
      this.canceled.emit();
    }
  }
}
