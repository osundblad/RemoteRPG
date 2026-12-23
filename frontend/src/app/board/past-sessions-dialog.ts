import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BoardStore } from '../core/board.store';
import { errorText } from '../core/api-error';
import { downloadText } from '../core/download';
import { PastSession, PastSessionLog } from '../core/models';
import { PastSessionsApiService } from '../core/past-sessions-api.service';
import { clockTime, dayName, VIEWER_CLOCK } from '../core/session-times';
import { copyToClipboard } from '../ui/copy-button';
import { checkedOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { Modal, ModalActions } from '../ui/modal';
import { NoticeService } from '../ui/notices';
import {
  counted,
  exportCounts,
  LogEntry,
  logEntries,
  logFileName,
  logMarkdown,
  LogView,
  recapTitle,
  rollText,
  sessionRow,
} from './past-session-export';

/** A past session's key: its time span, which its log is asked for by. */
function keyOf(session: PastSession): string {
  return `${session.from}|${session.to}`;
}

/** A log the GM deleted in the dialog: its day, what puts it back, and its notice (which offers Undo too). */
interface DeletedHere {
  day: string;
  deletedAt: string;
  notice: number;
}

/** A recap to write: the session it is of, and what it is called at first. */
export interface RecapRequest {
  recapOf: string;
  title: string;
}

/**
 * Past sessions: the campaign's sessions of the last year, the latest first, each opened to its log of rolls and
 * fights as the viewer may see it. Read only, but for copying or downloading a session's log (the players' view; the
 * GM may add the hidden rolls), the GM's recap of it, and the GM deleting its log (a recap stays) with Undo.
 */
@Component({
  selector: 'app-past-sessions-dialog',
  imports: [Modal, ModalActions, Icon],
  template: `
    <app-modal heading="Past sessions" width="40rem" (canceled)="closed.emit()">
      @if (deleted(); as gone) {
        <!-- The notice's Undo is under the dialog's backdrop: it is offered here too. -->
        <p class="deleted">
          Deleted the log of {{ gone.day }}.
          <button type="button" class="link" (click)="undoDelete(gone)">Undo</button>
        </p>
      }
      @if (sessions(); as list) {
        @if (list.length) {
          <ul class="plain-list sessions" aria-label="Past sessions">
            @for (session of list; track key(session)) {
              <li class="session" [class.open]="openKey() === key(session)">
                <button
                  type="button"
                  class="row"
                  [attr.aria-expanded]="openKey() === key(session)"
                  (click)="toggle(session)"
                >
                  <app-icon
                    [name]="openKey() === key(session) ? 'chevron-down' : 'chevron-right'"
                    [size]="16"
                  />
                  <span class="when">{{ row(session) }}</span>
                  @if (session.recapId) {
                    <span class="recap-mark" title="Has a recap"
                      ><app-icon name="handout" [size]="14" /><span class="sr-only"
                        >Has a recap</span
                      ></span
                    >
                  }
                </button>
                @if (session.note) {
                  <span class="note">{{ session.note }}</span>
                }
                @if (openKey() === key(session)) {
                  <div class="opened">
                    <div class="tools">
                      @if (session.recapId) {
                        <button type="button" (click)="recapOpened.emit(session.recapId!)">
                          <app-icon name="handout" [size]="16" /> Read the recap
                        </button>
                      } @else if (isGm()) {
                        <button type="button" (click)="writeRecap(session)">
                          <app-icon name="handout" [size]="16" /> Write a recap…
                        </button>
                      }
                      <span class="spacer"></span>
                      @if (isGm()) {
                        <label class="check" title="Only for you: the players never got these">
                          <input
                            type="checkbox"
                            [checked]="includeHidden()"
                            (change)="includeHidden.set(checkedOf($event))"
                          />
                          Include hidden rolls
                        </label>
                      }
                      <button
                        type="button"
                        title="Copy this session's log as text, for Discord or your notes"
                        [disabled]="!log()"
                        (click)="copy(session)"
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        title="Download this session's log as a text file (Markdown)"
                        [disabled]="!log()"
                        (click)="download(session)"
                      >
                        Download (.md)
                      </button>
                      @if (isGm() && (session.rolls || session.fights)) {
                        <button
                          type="button"
                          class="icon"
                          aria-label="Delete this session's log"
                          title="Delete this session's log (rolls and fights; a recap stays)"
                          (click)="delete(session)"
                        >
                          <app-icon name="trash" [size]="16" />
                        </button>
                      }
                    </div>
                    @if (log()) {
                      @if (shown().length) {
                        <ol class="plain-list entries" aria-label="Log">
                          @for (entry of shown(); track $index) {
                            @if (entry.kind === 'roll') {
                              <li class="entry" [class.hidden]="entry.roll.hidden">
                                <time class="time">{{ time(entry.at) }}</time>
                                <span>{{ rollLine(entry.roll) }}</span>
                              </li>
                            } @else {
                              <li class="fight">
                                <div class="entry heading">
                                  <time class="time">{{ time(entry.at) }}</time>
                                  <strong>{{ entry.heading }}</strong>
                                </div>
                                <ol class="plain-list fight-entries">
                                  @for (e of entry.entries; track $index) {
                                    @if (e.kind === 'roll') {
                                      <li class="entry" [class.hidden]="e.roll.hidden">
                                        <time class="time">{{ time(e.at) }}</time>
                                        <span>{{ rollLine(e.roll) }}</span>
                                      </li>
                                    } @else {
                                      <li class="entry" [class.hidden]="e.line.gmOnly">
                                        <time class="time">{{ time(e.at) }}</time>
                                        <span>{{ e.line.text }}</span>
                                      </li>
                                    }
                                  }
                                </ol>
                              </li>
                            }
                          }
                        </ol>
                      } @else {
                        <p class="hint">Nothing was rolled.</p>
                      }
                    } @else if (logFailed()) {
                      <p class="hint">The log could not be loaded. Try again in a moment.</p>
                    } @else {
                      <p class="hint">Loading…</p>
                    }
                  </div>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="empty">
            Nothing here yet. Rolls and fights are kept here from now on, for a year.
          </p>
        }
      } @else if (failed()) {
        <p class="hint">The past sessions could not be loaded. Try again in a moment.</p>
      } @else {
        <p class="hint">Loading…</p>
      }
      <p class="foot hint">Logs are kept for a year; recaps as long as the campaign.</p>
      <app-modal-actions>
        <button type="button" class="primary" (click)="closed.emit()">Done</button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .sessions {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      max-height: 60vh;
      overflow: auto;
    }
    .session {
      border: 1px solid transparent;
      border-radius: var(--radius-md);
    }
    .session.open {
      border-color: var(--border);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      width: 100%;
      border: none;
      background: none;
      text-align: left;
      font-variant-numeric: tabular-nums;
    }
    .row:hover {
      background: var(--tint-hover);
    }
    .recap-mark {
      display: inline-flex;
      color: var(--accent-text);
    }
    .note {
      display: block;
      margin: 0 0 var(--space-2xs) calc(16px + var(--space-xs) + var(--space-sm));
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .opened {
      padding: 0 var(--space-sm) var(--space-sm);
    }
    .tools {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
      margin-bottom: var(--space-sm);
    }
    .tools .spacer {
      flex: 1;
    }
    .check {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
      font-size: var(--text-sm);
    }
    .entries,
    .fight-entries {
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: var(--text-sm);
    }
    .fight-entries {
      margin-left: var(--space-lg);
    }
    .fight {
      margin: var(--space-2xs) 0;
    }
    .entry {
      display: flex;
      gap: var(--space-sm);
    }
    .entry.hidden {
      color: var(--muted);
      font-style: italic;
    }
    .time {
      flex: 0 0 auto;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .empty {
      margin: 0;
    }
    .deleted {
      margin: 0 0 var(--space-sm);
    }
    .foot {
      margin: var(--space-md) 0 0;
    }
  `,
})
export class PastSessionsDialog {
  private readonly api = inject(PastSessionsApiService);
  private readonly store = inject(BoardStore);
  private readonly notices = inject(NoticeService);
  private readonly clock = inject(VIEWER_CLOCK);

  /** The campaign, by its id, and its name for exports. */
  readonly sessionId = input.required<string>();
  readonly campaignName = input('');
  /** The GM writes recaps, sees and may export hidden rolls, and deletes logs. */
  readonly isGm = input(false);
  readonly closed = output<void>();
  /** GM: a recap to write of a session, as a new handout opened in its window. */
  readonly recapRequested = output<RecapRequest>();
  /** A session's recap to read (or for the GM, change), by its handout's id. */
  readonly recapOpened = output<string>();

  /** The past sessions; null until loaded. */
  protected readonly sessions = signal<PastSession[] | null>(null);
  protected readonly failed = signal(false);
  /** The session opened to its log, by its key. */
  protected readonly openKey = signal<string | null>(null);
  /** The opened session's log; null while it loads. */
  protected readonly log = signal<PastSessionLog | null>(null);
  protected readonly logFailed = signal(false);
  /** GM: whether copies and downloads hold the hidden rolls too. */
  protected readonly includeHidden = signal(false);
  /** GM: the log deleted last, to put back with Undo here; null when none was, or it was put back. */
  protected readonly deleted = signal<DeletedHere | null>(null);

  /** The opened log as shown: the GM's with what only they see, marked; a player's as they got it. */
  protected readonly shown = computed(() => {
    const log = this.log();
    return log ? logEntries(log, { includeHidden: true, nameHiddenMaps: this.isGm() }) : [];
  });
  /** The opened log as copies and downloads hold it: the players' view, with the hidden rolls if the GM asks. */
  private readonly exported = computed<LogEntry[]>(() => {
    const log = this.log();
    const view: LogView = {
      includeHidden: this.isGm() && this.includeHidden(),
      nameHiddenMaps: false,
    };
    return log ? logEntries(log, view) : [];
  });

  constructor() {
    effect(() => {
      this.store.logsChanged();
      untracked(() => void this.load());
    });
  }

  protected key(session: PastSession): string {
    return keyOf(session);
  }

  protected row(session: PastSession): string {
    return sessionRow(session, new Date(), this.clock.zone);
  }

  protected time(at: string): string {
    return clockTime(new Date(at), this.clock.zone);
  }

  protected rollLine(roll: PastSessionLog['rolls'][number]): string {
    return rollText(roll);
  }

  /** Loads the past sessions (again after a change), and the opened one's log if it is still there. */
  private async load(): Promise<void> {
    try {
      const list = await firstValueFrom(this.api.list(this.sessionId()));
      this.sessions.set(list);
      this.failed.set(false);
      const open = list.find((s) => keyOf(s) === this.openKey());
      if (open) {
        await this.loadLog(open);
      } else {
        this.openKey.set(null);
        this.log.set(null);
      }
    } catch {
      this.failed.set(this.sessions() === null);
    }
  }

  private async loadLog(session: PastSession): Promise<void> {
    this.logFailed.set(false);
    try {
      const log = await firstValueFrom(this.api.log(this.sessionId(), session.from, session.to));
      if (this.openKey() === keyOf(session)) {
        this.log.set(log);
      }
    } catch {
      this.logFailed.set(true);
    }
  }

  /** Opens a session to its log, or closes it. */
  protected toggle(session: PastSession): void {
    if (this.openKey() === keyOf(session)) {
      this.openKey.set(null);
      this.log.set(null);
      return;
    }
    this.openKey.set(keyOf(session));
    this.log.set(null);
    void this.loadLog(session);
  }

  protected writeRecap(session: PastSession): void {
    this.recapRequested.emit({
      recapOf: session.start,
      title: recapTitle(session, new Date(), this.clock.zone),
    });
  }

  private markdown(session: PastSession): string {
    return logMarkdown(this.campaignName(), session, this.exported(), new Date(), this.clock.zone);
  }

  /** Copies the session's log as Markdown, and says how much went. */
  protected async copy(session: PastSession): Promise<void> {
    const counts = exportCounts(this.exported());
    try {
      await copyToClipboard(this.markdown(session));
      this.notices.success(
        `Copied: ${counted(counts.rolls, 'roll')}, ${counted(counts.fights, 'fight')}.`,
      );
    } catch (e) {
      this.notices.error(errorText(e, 'Could not copy the log'));
    }
  }

  protected download(session: PastSession): void {
    downloadText(
      logFileName(this.campaignName(), session, this.exported(), this.clock.zone),
      this.markdown(session),
      'text/markdown',
    );
  }

  /** GM: deletes the session's log at once, with Undo in the notice. */
  protected async delete(session: PastSession): Promise<void> {
    const day = dayName(new Date(session.firstAt ?? session.start), this.clock.zone, new Date());
    try {
      const deleted = await firstValueFrom(
        this.api.delete(this.sessionId(), session.from, session.to),
      );
      const notice = this.notices.info(`Deleted the log of ${day}`, {
        label: 'Undo',
        run: () => {
          this.deleted.set(null);
          void this.restore(deleted.deletedAt);
        },
      });
      this.deleted.set({ day, deletedAt: deleted.deletedAt, notice });
    } catch (e) {
      this.notices.error(errorText(e, 'Could not delete the log'));
    }
  }

  /** GM: puts back the log deleted last, from the dialog, and takes its notice away. */
  protected undoDelete(gone: DeletedHere): void {
    this.notices.dismiss(gone.notice);
    this.deleted.set(null);
    void this.restore(gone.deletedAt);
  }

  private async restore(deletedAt: string): Promise<void> {
    try {
      await firstValueFrom(this.api.restore(this.sessionId(), deletedAt));
    } catch (e) {
      this.notices.error(errorText(e, 'Could not put the log back'));
    }
  }

  protected readonly checkedOf = checkedOf;
}
