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

/** The modals showing, the last on top: Escape cancels only that one. */
const showing: Modal[] = [];

/** Whether a modal dialog is open anywhere: then the page's keyboard shortcuts must not act behind it. */
export function anyModalOpen(): boolean {
  return showing.length > 0;
}

/**
 * A modal dialog box over a dimmed page, with a heading and the projected content below it. Escape cancels the top
 * one wherever the focus is; a click on the dimmed page cancels too unless {@link closeOnBackdrop} is false (for
 * dialogs holding a draft). It takes the focus when it opens (unless its content already has it) and gives it back
 * when it closes.
 */
@Component({
  selector: 'app-modal',
  host: { '(document:keydown.escape)': 'escape()' },
  template: `
    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- a click outside the dialog closes it; Escape does from the keyboard -->
    <div class="backdrop" (click)="closeOnBackdrop() && cancelled.emit()">
      <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events -- the click only keeps the backdrop from closing the dialog -->
      <div
        #dialog
        class="dialog"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        [attr.aria-labelledby]="headingId"
        [style.width]="'min(' + width() + ', calc(100vw - 2rem))'"
        (click)="$event.stopPropagation()"
      >
        <h2 [id]="headingId">{{ heading() }}</h2>
        <ng-content />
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
      z-index: 100;
    }
    .dialog {
      max-height: calc(100vh - 2rem);
      overflow: auto;
      padding: var(--space-lg);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      box-shadow: 0 10px 40px #000000b0;
    }
    .dialog:focus {
      outline: none;
    }
    h2 {
      margin: 0 0 0.75rem;
      font-size: var(--text-lg);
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
  readonly cancelled = output<void>();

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

  protected escape(): void {
    if (showing.at(-1) === this) {
      this.cancelled.emit();
    }
  }
}
