import { NgTemplateOutlet } from '@angular/common';
import {
  booleanAttribute,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { SaveRun } from './save-run';
import { UnsavedDrafts } from './unsaved-drafts';

/**
 * The row under a draft that is edited and then saved as a whole (the campaign's stats, skills, states, ...): the
 * editor's own buttons (projected, e.g. "Add stat") on the left; on the right why the draft cannot be saved, why
 * saving failed or that it was saved, then Revert and Save. "Saved" goes once the draft changes again and stays away
 * when it is reverted, until the next save. On a page that provides {@link UnsavedDrafts}, it tells the page whether
 * its draft is unsaved. {@code inline}, after a single field, puts Revert and Save right after it, then what is said.
 */
@Component({
  selector: 'app-save-bar',
  imports: [NgTemplateOutlet],
  host: { '[class.inline]': 'inline()' },
  template: `
    <ng-content />
    @if (!inline()) {
      <span class="spacer"></span>
      <ng-container *ngTemplateOutlet="said" />
    }
    <button type="button" [disabled]="!dirty() || saving()" (click)="onRevert()">Revert</button>
    <button
      type="button"
      class="primary"
      [disabled]="!dirty() || !!problem() || saving()"
      (click)="onSave()"
    >
      {{ saving() ? 'Saving...' : 'Save' }}
    </button>
    @if (inline()) {
      <ng-container *ngTemplateOutlet="said" />
    }

    <!-- Why the draft cannot be saved, why saving failed, or that it was saved. -->
    <ng-template #said>
      @if (problem(); as text) {
        <span class="problem" role="status">{{ text }}</span>
      } @else if (error(); as text) {
        <span class="problem" role="alert">{{ text }}</span>
      } @else if (showSaved()) {
        <span class="saved" role="status">Saved</span>
      }
    </ng-template>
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
export class SaveBar implements OnInit {
  /**
   * After a single field (the campaign's name) rather than under a table: the buttons right after the field, what is
   * said after them, with no space pushing them to the far edge.
   */
  readonly inline = input(false, { transform: booleanAttribute });
  /** Whether the draft differs from what is saved; Revert and Save need it. */
  readonly dirty = input.required<boolean>();
  /**
   * The saving of the draft: whether a save is under way, whether one has gone through (the bar shows "Saved" after
   * it, until the draft changes again), and why the last one failed.
   */
  readonly run = input.required<SaveRun>();
  /** Why the draft cannot be saved, or null. Keeps Save disabled. */
  readonly problem = input<string | null>(null);

  /** Revert: the parent puts the draft back to what is saved. */
  readonly revert = output<void>();
  /** Save: the parent saves the draft. */
  readonly save = output<void>();

  protected readonly saving = computed(() => this.run().saving());
  private readonly saved = computed(() => this.run().saved());
  protected readonly error = computed(() => this.run().error());
  private readonly drafts = inject(UnsavedDrafts, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Whether the draft has changed since the last save began, so that "Saved" no longer applies, even once the draft is
   * back to what is saved. The parent's {@link saved} stays true after its first save, so the bar keeps this itself.
   */
  private readonly changedSinceSave = signal(false);
  protected readonly showSaved = computed(
    () => this.saved() && !this.dirty() && !this.changedSinceSave(),
  );

  constructor() {
    // A save under way starts afresh; a change seen outside of one hides "Saved" until the next save. A save the
    // parent starts without the Save button (Enter in a field, say) is seen by saving becoming true.
    effect(() => {
      if (this.saving()) {
        this.changedSinceSave.set(false);
      } else if (this.dirty()) {
        this.changedSinceSave.set(true);
      }
    });
  }

  ngOnInit(): void {
    // Not from the constructor: the page may ask at once whether the draft is unsaved, which the input tells only now.
    if (this.drafts) {
      this.destroyRef.onDestroy(this.drafts.track(this.dirty));
    }
  }

  protected onRevert(): void {
    this.changedSinceSave.set(true);
    this.revert.emit();
  }

  protected onSave(): void {
    this.changedSinceSave.set(false);
    this.save.emit();
  }
}
