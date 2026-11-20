import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';

/** A question for {@link ConfirmService.ask}. */
export interface Confirmation {
  /** The question, as the dialog's title. */
  heading: string;
  /** What confirming leads to. */
  message: string;
  /** The text of the button that confirms, saying what it does ("Delete", "Leave"). */
  confirmLabel: string;
}

/**
 * Asks the user to confirm something in a dialog on the page, for code that waits for the answer (a route guard, a
 * step in a save) rather than showing a {@link ConfirmDialog} of its own. {@link ConfirmHost} shows the question.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private readonly pending = signal<{
    question: Confirmation;
    answer: (confirmed: boolean) => void;
  } | null>(null);

  /** The question waiting for an answer, or null. */
  readonly question = computed(() => this.pending()?.question ?? null);

  /**
   * Shows the question and resolves to true when the user confirms, false when they cancel (with Cancel, Escape or a
   * click outside). A question still open is cancelled by a new one.
   */
  ask(question: Confirmation): Promise<boolean> {
    this.answer(false);
    return new Promise((resolve) => this.pending.set({ question, answer: resolve }));
  }

  /** Answers the question showing, if there is one, and closes it. */
  answer(confirmed: boolean): void {
    const pending = this.pending();
    this.pending.set(null);
    pending?.answer(confirmed);
  }
}

/**
 * Shows the questions of {@link ConfirmService}; placed once, in the app's root. A question still open when the user
 * goes to another page (with the browser's Back, say) is cancelled, as it is about the page being left; a route guard
 * asks its own after that.
 */
@Component({
  selector: 'app-confirm-host',
  imports: [ConfirmDialog],
  template: `
    @let question = confirm.question();
    <app-confirm-dialog
      [open]="!!question"
      [heading]="question?.heading ?? ''"
      [message]="question?.message ?? ''"
      [confirmLabel]="question?.confirmLabel ?? ''"
      (confirmed)="confirm.answer(true)"
      (cancelled)="confirm.answer(false)"
    />
  `,
})
export class ConfirmHost {
  protected readonly confirm = inject(ConfirmService);

  constructor() {
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.confirm.answer(false));
  }
}
