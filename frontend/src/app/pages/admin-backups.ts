import { DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, ElementRef, inject, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../core/admin-api.service';
import { apiError, errorText } from '../core/api-error';
import { BackupDestination, BackupStatus } from '../core/models';

/** How often the status is fetched again while a backup is asked for or being made. */
export const BACKUP_POLL_MS = 5000;

/** The longest wait between looks while they keep failing (the server restarting, say): doubled each time up to it. */
export const BACKUP_POLL_MAX_MS = 60_000;

/** A size in bytes as people read it: 6.5 kB, 12.3 MB. */
export function readableSize(bytes: number): string {
  if (bytes < 1000) {
    return `${bytes} B`;
  }
  const units = ['kB', 'MB', 'GB'];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

const DESTINATION_LABELS: Record<BackupDestination, string> = {
  GOOGLE_DRIVE: 'Google Drive',
  LOCAL: 'Local folder',
};

/**
 * The database backups, for superadmins (see docs/production.md, "Backups"): where they go, how the last one went, and
 * a backup now. The backups themselves are made every night by the backup container next to the database.
 */
@Component({
  selector: 'app-admin-backups',
  imports: [DatePipe],
  template: `
    <section class="backups" aria-labelledby="backups-heading">
      <h2 id="backups-heading">Backups</h2>
      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      @if (status(); as s) {
        @if (!s.running) {
          <p class="warning" role="status">
            The backup service is not running{{
              s.seenAt ? ' (last seen ' + (s.seenAt | date: 'yyyy-MM-dd HH:mm') + ')' : ''
            }}, so no backups are made. Start it with <code>docker compose up -d</code>.
          </p>
        }
        <p class="last">
          @if (!s.last) {
            No backup yet.
          } @else if (s.last.finishedAt === null && s.running) {
            Backing up to {{ labels[s.last.destination ?? s.destination] }} since
            {{ s.last.startedAt | date: 'yyyy-MM-dd HH:mm' }}...
          } @else if (s.last.finishedAt === null) {
            <span class="failed"
              >The backup started {{ s.last.startedAt | date: 'yyyy-MM-dd HH:mm' }} did not finish:
              the backup service stopped while it ran.</span
            >
          } @else if (s.last.succeeded) {
            Last backup {{ s.last.finishedAt | date: 'yyyy-MM-dd HH:mm' }}: {{ s.last.file }},
            {{ size(s.last.size) }}, in {{ labels[s.last.destination ?? s.destination] }}.
          } @else {
            <span class="failed"
              >The last backup, {{ s.last.startedAt | date: 'yyyy-MM-dd HH:mm' }}, failed:
              {{ s.last.message || 'no reason given' }}</span
            >
          }
        </p>
        @if (s.requested) {
          <p class="muted" role="status">
            A backup has been asked for; it starts within half a minute.
          </p>
        }
        <fieldset [disabled]="busy()">
          <legend>Back up every night to</legend>
          <label>
            <input
              type="radio"
              name="backup-destination"
              value="GOOGLE_DRIVE"
              [checked]="s.destination === 'GOOGLE_DRIVE'"
              (change)="choose('GOOGLE_DRIVE')"
            />
            Google Drive
            <span class="muted">(copied off this computer)</span>
          </label>
          @if (s.googleDriveAvailable === false) {
            <p class="warning">
              No Google Drive folder is set up on the server (BACKUP_GOOGLE_DRIVE_DIR).
            </p>
          }
          <label>
            <input
              type="radio"
              name="backup-destination"
              value="LOCAL"
              [checked]="s.destination === 'LOCAL'"
              (change)="choose('LOCAL')"
            />
            Local folder only
            <span class="muted">(lost with this computer's disk)</span>
          </label>
        </fieldset>
        <button
          type="button"
          [disabled]="busy() || s.requested || inProgress()"
          (click)="backUpNow()"
        >
          Back up now
        </button>
      } @else if (!error()) {
        <p class="muted" role="status">Loading the backups...</p>
      }
    </section>
  `,
  styles: `
    .backups {
      margin-top: var(--space-lg);
      max-width: 40rem;
    }
    fieldset {
      border: none;
      padding: 0;
      margin: var(--space-sm) 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    legend {
      font-weight: 600;
      margin-bottom: var(--space-xs);
    }
    .muted {
      color: var(--muted);
    }
    .warning {
      color: var(--warning);
    }
    .failed {
      color: var(--error);
    }
  `,
})
export class AdminBackups implements OnInit {
  private readonly adminApi = inject(AdminApiService);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private poll: ReturnType<typeof setTimeout> | undefined;
  /** How many looks in a row have failed; while some have, the error shown is that of looking. */
  private failedLooks = 0;

  protected readonly labels = DESTINATION_LABELS;
  protected readonly status = signal<BackupStatus | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /**
   * Whether a backup is being made right now: one started and not finished, while the backup service is seen running.
   * One whose service stopped was cut short (the service says so once it runs again), and does not hold up another.
   */
  protected readonly inProgress = computed(() => {
    const s = this.status();
    return !!s?.last && s.last.finishedAt === null && s.running;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.poll));
  }

  async ngOnInit(): Promise<void> {
    await this.refresh();
  }

  protected size(bytes: number | null): string {
    return bytes === null ? 'size unknown' : readableSize(bytes);
  }

  protected async choose(destination: BackupDestination): Promise<void> {
    const changed = await this.run(
      () => this.adminApi.setBackupDestination(destination),
      'Could not change where the backups go.',
    );
    if (!changed) {
      this.showDestination();
    }
  }

  protected async backUpNow(): Promise<void> {
    await this.run(() => this.adminApi.backUpNow(), 'Could not ask for a backup.');
  }

  /**
   * Looks at the status. A look that fails says so, and while a backup is asked for or being made the looks go on,
   * further apart each time (a deploy restarts the server, say); the first that works again takes the error away.
   */
  private async refresh(): Promise<void> {
    try {
      const status = await firstValueFrom(this.adminApi.backupStatus());
      if (this.failedLooks > 0) {
        this.failedLooks = 0;
        this.error.set(null);
      }
      this.show(status);
    } catch (e) {
      this.failedLooks++;
      const refused = apiError(e)?.status === 403 ? ' Only superadmins can see them.' : '';
      this.error.set(errorText(e, `Could not load the backups.${refused}`));
      if (this.watching()) {
        const wait = Math.min(BACKUP_POLL_MS * 2 ** this.failedLooks, BACKUP_POLL_MAX_MS);
        this.lookAgainIn(wait);
      }
    }
  }

  /** Runs a change, showing the status it gives; whether it was made. */
  private async run(
    call: () => ReturnType<AdminApiService['backupStatus']>,
    failure: string,
  ): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    this.failedLooks = 0;
    try {
      this.show(await firstValueFrom(call()));
      return true;
    } catch (e) {
      this.error.set(errorText(e, failure));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /** Shows the status, and looks again shortly while a backup is asked for or being made. */
  private show(status: BackupStatus): void {
    this.status.set(status);
    this.showDestination();
    clearTimeout(this.poll);
    if (this.watching()) {
      this.lookAgainIn(BACKUP_POLL_MS);
    }
  }

  /** Whether the status shown is of a backup asked for or being made, which is looked at until it is done. */
  private watching(): boolean {
    return !!this.status()?.requested || this.inProgress();
  }

  private lookAgainIn(ms: number): void {
    clearTimeout(this.poll);
    this.poll = setTimeout(() => void this.refresh(), ms);
  }

  /**
   * Checks the radio of where the backups go. A click checks its radio at once, and the binding does not undo that
   * when the change fails (the destination it is bound to did not change), so it is set here too.
   */
  private showDestination(): void {
    const destination = this.status()?.destination;
    this.host.nativeElement
      .querySelectorAll<HTMLInputElement>('input[name="backup-destination"]')
      .forEach((input) => (input.checked = input.value === destination));
  }
}
