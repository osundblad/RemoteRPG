import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../core/admin-api.service';
import { apiError, errorText } from '../core/api-error';
import { AdminSiteNotice, SiteNoticeChange } from '../core/models';
import { clockTime, dayWord, happenedWhen, VIEWER_CLOCK } from '../core/session-times';
import { draftOf, NEW_NOTICE, NoticeDraft, NoticeForm } from '../site-notices/notice-form';
import { SiteNoticeCard } from '../site-notices/site-notice-card';
import { NoticeService } from '../ui/notices';
import { UnsavedWork } from '../ui/unsaved-work';

/** How many notices the server lets be up at once. */
export const NOTICES_MAX_UP = 3;

/** Stands for the id of a notice being written that is not up yet. */
const NEW = 'new';

/**
 * The notices at the top of the home page, for admins and superadmins on the Users page: those up now as everybody
 * sees them, with how long they have been up, so that an old one stands out; each changed in its place, or taken down
 * at once, with Undo. One is written at a time. When another admin took it down meanwhile, what was written stays, to
 * be put up as a new one.
 */
@Component({
  selector: 'app-admin-notices',
  imports: [SiteNoticeCard, NoticeForm],
  template: `
    <section class="notices" aria-labelledby="notices-heading">
      <h2 id="notices-heading">Notices on the home page</h2>
      <p class="muted">
        Shown to everybody at the top of the home page, at most three, the most severe first. Pages
        already open show a change within a minute or so.
      </p>
      @if (problem(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      @for (notice of notices(); track notice.id) {
        @if (editing() === notice.id) {
          <app-notice-form
            saveLabel="Save"
            [(draft)]="draft"
            [busy]="busy()"
            [error]="error()"
            (saved)="save($event)"
            (canceled)="editing.set(null)"
          />
        } @else {
          <app-site-notice-card [level]="notice.level" [text]="notice.text">
            <div class="row">
              <span class="muted">{{ times(notice) }}</span>
              <button
                type="button"
                class="small"
                [disabled]="busy() || editing() !== null"
                (click)="edit(notice)"
              >
                Edit
              </button>
              <button type="button" class="small" [disabled]="busy()" (click)="takeDown(notice)">
                Take down
              </button>
            </div>
          </app-site-notice-card>
        }
      } @empty {
        @if (loaded() && editing() === null) {
          <p class="muted">None is up.</p>
        }
      }
      @if (editing() === newId) {
        <app-notice-form
          saveLabel="Put up"
          [(draft)]="draft"
          [busy]="busy()"
          [error]="error()"
          (saved)="save($event)"
          (canceled)="editing.set(null)"
        />
      } @else if (loaded()) {
        <div class="add">
          <button
            type="button"
            [disabled]="busy() || full() || editing() !== null"
            (click)="writeNew()"
          >
            Add notice
          </button>
          @if (full()) {
            <span class="muted">Three are up: take one down to add another.</span>
          }
        </div>
      }
    </section>
  `,
  styles: `
    .notices {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      margin-top: var(--space-lg);
      max-width: 48rem;
    }
    h2,
    p {
      margin: 0;
    }
    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .row,
    .add {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .row {
      margin-top: var(--space-sm);
    }
    /* Said on a colored background, where the muted gray would be too faint. */
    .row .muted {
      flex: 1;
      color: inherit;
    }
  `,
})
export class AdminNotices implements OnInit {
  private readonly adminApi = inject(AdminApiService);
  private readonly told = inject(NoticeService);
  private readonly zone = inject(VIEWER_CLOCK).zone;

  protected readonly newId = NEW;
  /** The notices up, in the order they are shown. */
  protected readonly notices = signal<readonly AdminSiteNotice[]>([]);
  protected readonly loaded = signal(false);
  protected readonly full = computed(() => this.notices().length >= NOTICES_MAX_UP);
  protected readonly busy = signal(false);
  /** Why the notices could not be read, or one not be taken down. */
  protected readonly problem = signal<string | null>(null);
  /** The notice being changed, by its id, or {@link NEW}; null while none is written. */
  protected readonly editing = signal<string | null>(null);
  protected readonly draft = signal<NoticeDraft>(NEW_NOTICE);
  /** The draft as it was opened: one that differs is not lost to a reload for a new version. */
  private readonly opened = signal<NoticeDraft>(NEW_NOTICE);
  /** Why what is written could not be saved. */
  protected readonly error = signal<string | null>(null);

  constructor() {
    const unsaved = computed(
      () =>
        this.editing() !== null && JSON.stringify(this.draft()) !== JSON.stringify(this.opened()),
    );
    inject(DestroyRef).onDestroy(inject(UnsavedWork).trackDrafts(unsaved));
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected writeNew(): void {
    this.open(NEW, NEW_NOTICE);
  }

  protected edit(notice: AdminSiteNotice): void {
    this.open(notice.id, draftOf(notice, this.zone));
  }

  /** Puts up what is written, or changes the notice it is of. */
  protected async save(notice: SiteNoticeChange): Promise<void> {
    const id = this.editing();
    if (id === null) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        id === NEW ? this.adminApi.putUpNotice(notice) : this.adminApi.changeNotice(id, notice),
      );
      this.editing.set(null);
      await this.load();
    } catch (e) {
      if (id !== NEW && apiError(e)?.status === 404) {
        await this.load();
        this.editing.set(NEW);
        this.error.set('This notice was taken down meanwhile. Put it up as a new one, or cancel.');
      } else {
        this.error.set(errorText(e, 'Could not save the notice.'));
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async takeDown(notice: AdminSiteNotice): Promise<void> {
    if (
      await this.run(this.adminApi.takeDownNotice(notice.id), 'Could not take down the notice.')
    ) {
      this.told.info('Notice taken down.', {
        label: 'Undo',
        run: () => void this.putBack(notice),
      });
    }
  }

  /** How long the notice has been up, and when it goes, in the admin's clock. */
  protected times(notice: AdminSiteNotice): string {
    const now = new Date();
    const up = `Put up ${happenedWhen(new Date(notice.putUpAt), now, this.zone)}`;
    if (!notice.takeDownAt) {
      return up;
    }
    const at = new Date(notice.takeDownAt);
    const day = dayWord(at, this.zone, now);
    const when = day === 'Today' || day === 'Tomorrow' ? day.toLowerCase() : `on ${day}`;
    return `${up} · Comes down ${when} at ${clockTime(at, this.zone)}`;
  }

  private open(id: string, draft: NoticeDraft): void {
    this.draft.set(draft);
    this.opened.set(draft);
    this.error.set(null);
    this.editing.set(id);
  }

  /** Undo may be pressed after this page was left: then what failed is told where the admin is now. */
  private async putBack(notice: AdminSiteNotice): Promise<void> {
    try {
      await firstValueFrom(this.adminApi.putBackNotice(notice.id));
    } catch (e) {
      this.told.error(errorText(e, 'Could not put the notice back.'));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.notices.set(await firstValueFrom(this.adminApi.siteNotices()));
      this.loaded.set(true);
    } catch (e) {
      this.problem.set(errorText(e, 'Could not load the notices.'));
    }
  }

  /** Makes a call and reads the notices again; whether it worked, else saying why not. */
  private async run(
    call: ReturnType<AdminApiService['takeDownNotice']>,
    failure: string,
  ): Promise<boolean> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      await firstValueFrom(call);
      await this.load();
      return true;
    } catch (e) {
      this.problem.set(errorText(e, failure));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
