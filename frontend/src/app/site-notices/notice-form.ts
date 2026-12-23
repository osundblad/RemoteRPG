import { Component, computed, inject, input, model, output } from '@angular/core';
import { NoticeLevel, SiteNoticeChange } from '../core/models';
import {
  dateValue,
  instantOf,
  timeValue,
  VIEWER_CLOCK,
  wallOf,
  wallTime,
} from '../core/session-times';
import { valueOf } from '../ui/dom-events';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { NOTICE_LEVELS, noticeLevel } from './notice-levels';
import { SiteNoticeCard } from './site-notice-card';

/** The longest notice the server takes, in characters as written. */
export const NOTICE_MAX_LENGTH = 500;

/** A notice as it is being written: the time it is to be taken down as typed, both empty for none. */
export interface NoticeDraft {
  readonly level: NoticeLevel;
  readonly text: string;
  readonly date: string;
  readonly time: string;
}

/** A new notice: news, until something else is chosen. */
export const NEW_NOTICE: NoticeDraft = { level: 'INFO', text: '', date: '', time: '' };

/** The draft that changes a notice, its time in the writer's clock. */
export function draftOf(notice: SiteNoticeChange, zone: string): NoticeDraft {
  const at = notice.takeDownAt ? wallTime(new Date(notice.takeDownAt), zone) : null;
  return {
    level: notice.level,
    text: notice.text,
    date: at ? dateValue(at) : '',
    time: at ? timeValue(at) : '',
  };
}

/**
 * An admin writes a notice for everybody, or changes one: its level, with when to choose it, its text in a little
 * Markdown, and when it is taken down by itself, if at all; with the notice below as everybody will see it.
 */
@Component({
  selector: 'app-notice-form',
  imports: [SegmentedControl, SiteNoticeCard],
  template: `
    @let written = draft();
    <form (submit)="$event.preventDefault(); save()">
      <app-segmented-control
        label="Level"
        [options]="levels"
        [value]="written.level"
        (picked)="change({ level: $event })"
      />
      <p class="muted">{{ use() }}</p>
      <textarea
        name="text"
        rows="4"
        aria-label="The notice"
        aria-describedby="notice-hint"
        [attr.maxlength]="maxLength"
        [value]="written.text"
        (input)="change({ text: valueOf($event) })"
      ></textarea>
      <p id="notice-hint" class="muted hint">
        <span
          ><code>**bold**</code>, <code>*italic*</code>, <code>- list</code>,
          <code>[link](https://...)</code>. Write the date, the time and the time zone, not
          "tonight".</span
        >
        <span class="count">{{ written.text.length }} of {{ maxLength }}</span>
      </p>
      <fieldset class="until">
        <legend>Take down by itself (optional, your time)</legend>
        <div class="when">
          <input
            type="date"
            name="date"
            aria-label="Date to take it down"
            [value]="written.date"
            (input)="change({ date: valueOf($event) })"
          />
          <input
            type="time"
            name="time"
            aria-label="Time to take it down"
            [value]="written.time"
            (input)="change({ time: valueOf($event) })"
          />
          @if (written.date || written.time) {
            <button type="button" class="small" (click)="change({ date: '', time: '' })">
              Clear
            </button>
          }
        </div>
        @if (halfTime()) {
          <p class="muted">Give both the date and the time, or neither.</p>
        } @else if (passed()) {
          <p class="problem" role="alert">That time has passed.</p>
        }
      </fieldset>
      @if (written.text.trim()) {
        <div class="preview" role="group" aria-label="Preview">
          <span class="muted" aria-hidden="true">Preview</span>
          <app-site-notice-card [level]="written.level" [text]="written.text" />
        </div>
      }
      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      <div class="actions">
        <button type="submit" class="primary" [disabled]="busy() || !ready()">
          {{ saveLabel() }}
        </button>
        <button type="button" [disabled]="busy()" (click)="canceled.emit()">Cancel</button>
      </div>
    </form>
  `,
  styles: `
    form {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-md);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
    }
    p {
      margin: 0;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
    }
    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .hint {
      display: flex;
      justify-content: space-between;
      gap: var(--space-md);
    }
    .count {
      flex: none;
    }
    .when,
    .actions {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .preview {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
  `,
})
export class NoticeForm {
  private readonly zone = inject(VIEWER_CLOCK).zone;

  /** What is written, kept by the page, so that it outlives this form. */
  readonly draft = model.required<NoticeDraft>();
  readonly saveLabel = input.required<string>();
  readonly busy = input(false);
  /** Why it could not be saved. */
  readonly error = input<string | null>(null);
  readonly saved = output<SiteNoticeChange>();
  readonly canceled = output<void>();

  protected readonly maxLength = NOTICE_MAX_LENGTH;
  protected readonly levels: readonly SegmentOption<NoticeLevel>[] = NOTICE_LEVELS.map((l) => ({
    value: l.value,
    label: l.label,
    title: l.use,
    icon: l.icon,
    text: l.label,
  }));
  protected readonly use = computed(() => noticeLevel(this.draft().level).use);

  /** When it is to be taken down; null for no time, or not a whole one. */
  private readonly takeDownAt = computed(() => {
    const wall = wallOf(this.draft().date, this.draft().time);
    return wall ? instantOf(wall, this.zone) : null;
  });
  protected readonly halfTime = computed(
    () => !this.takeDownAt() && !!(this.draft().date || this.draft().time),
  );
  protected readonly passed = computed(() => {
    const at = this.takeDownAt();
    return !!at && at.getTime() <= Date.now();
  });
  protected readonly ready = computed(
    () => !!this.draft().text.trim() && !this.halfTime() && !this.passed(),
  );

  protected change(change: Partial<NoticeDraft>): void {
    this.draft.update((draft) => ({ ...draft, ...change }));
  }

  protected save(): void {
    if (this.ready() && !this.busy()) {
      const { level, text } = this.draft();
      this.saved.emit({ level, text, takeDownAt: this.takeDownAt()?.toISOString() ?? null });
    }
  }

  protected readonly valueOf = valueOf;
}
