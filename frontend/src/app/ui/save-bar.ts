import { Component, DestroyRef, inject, input, output } from '@angular/core';
import { UnsavedDrafts } from './unsaved-drafts';

/**
 * The row under a draft that is edited and then saved as a whole (the campaign's stats, skills, states, ...): the
 * editor's own buttons (projected, e.g. "Add stat") on the left; on the right why the draft cannot be saved, why
 * saving failed or that it was saved, then Revert and Save. On a page that provides {@link UnsavedDrafts}, it tells the
 * page whether its draft is unsaved.
 */
@Component({
  selector: 'app-save-bar',
  template: `
    <ng-content />
    <span class="spacer"></span>
    @if (problem(); as text) {
      <span class="problem" role="status">{{ text }}</span>
    } @else if (error(); as text) {
      <span class="problem" role="alert">{{ text }}</span>
    } @else if (saved() && !dirty()) {
      <span class="saved" role="status">Saved</span>
    }
    <button type="button" [disabled]="!dirty() || saving()" (click)="revert.emit()">Revert</button>
    <button
      type="button"
      class="primary"
      [disabled]="!dirty() || !!problem() || saving()"
      (click)="save.emit()"
    >
      {{ saving() ? 'Saving...' : 'Save' }}
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
    }
  `,
})
export class SaveBar {
  /** Whether the draft differs from what is saved; Revert and Save need it. */
  readonly dirty = input.required<boolean>();
  /** Whether a save is under way. */
  readonly saving = input(false);
  /** Whether the draft has been saved; shows "Saved" until it changes again. */
  readonly saved = input(false);
  /** Why the draft cannot be saved, or null. Keeps Save disabled. */
  readonly problem = input<string | null>(null);
  /** Why saving failed, or null. */
  readonly error = input<string | null>(null);

  /** Revert: the parent puts the draft back to what is saved. */
  readonly revert = output<void>();
  /** Save: the parent saves the draft. */
  readonly save = output<void>();

  constructor() {
    const drafts = inject(UnsavedDrafts, { optional: true });
    if (drafts) {
      inject(DestroyRef).onDestroy(drafts.track(this.dirty));
    }
  }
}
