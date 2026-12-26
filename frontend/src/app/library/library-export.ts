import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';
import { apiError, errorText } from '../core/api-error';
import { downloadBlob } from '../core/download';
import { LibraryApiService } from '../core/library-api.service';
import { LibraryPart } from '../core/models';
import { fileSize } from '../ui/file-size';
import { Icon } from '../ui/icon';
import { Modal, ModalActions } from '../ui/modal';
import { NoticeService } from '../ui/notices';
import { UnsavedDrafts } from '../ui/unsaved-drafts';
import { dayText, picturesText } from './library-selection';

/** How often, and after how long, a download is asked for again while the server still ends the one before. */
const TRIES = 4;
const WAIT_MS = 1000;

/** A download of the whole library: its archives, and which of them is under way or failed. */
interface Export {
  readonly parts: readonly LibraryPart[];
  /** The one under way, from 0. */
  readonly at: number;
  /** How much of it has come, 0 to 100. */
  readonly percent: number;
  /** Why it failed; null while under way. */
  readonly problem: string | null;
}

/**
 * Downloads the whole library, for those who may change it: every picture with its name and labels, as ZIP files saved
 * one after the other, which another RemoteRPG's library page takes as they are.
 */
@Component({
  selector: 'app-library-export',
  imports: [Icon, Modal, ModalActions],
  template: `
    @if (running(); as run) {
      @if (run.problem) {
        <span class="problem" role="alert">
          File {{ run.at + 1 }} of {{ run.parts.length }} was not downloaded: {{ run.problem }}
        </span>
        <button type="button" class="small" (click)="download(run.parts, run.at)">Try again</button>
        <button type="button" class="small" (click)="running.set(null)">Close</button>
      } @else {
        <span role="status">Downloading file {{ run.at + 1 }} of {{ run.parts.length }}</span>
        <progress max="100" [value]="run.percent" aria-label="This file"></progress>
        <button type="button" class="small" (click)="stop()">Stop</button>
      }
    } @else {
      <button type="button" class="export" [disabled]="planning()" (click)="plan()">
        <app-icon name="export" [size]="16" /> Download the whole library...
      </button>
    }
    @if (asking(); as parts) {
      <app-modal heading="Download the whole library" (canceled)="asking.set(null)">
        <p>
          {{ picturesText(pictures()) }} with their names and labels, in
          {{ parts.length === 1 ? 'one ZIP file' : parts.length + ' ZIP files' }}
          ({{ fileSize(bytes()) }}). To move them to another RemoteRPG, choose the ZIP
          {{ parts.length === 1 ? 'file' : 'files, all at once,' }} under
          <strong>Upload pictures</strong> there.
        </p>
        @if (parts.length > 1) {
          <p>
            They are saved one after the other: keep this page open, and let your browser download
            several files if it asks.
          </p>
        }
        <app-modal-actions>
          <button type="button" (click)="asking.set(null)">Cancel</button>
          <button type="button" class="primary" (click)="download(parts, 0)">Download</button>
        </app-modal-actions>
      </app-modal>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
      align-items: center;
    }
    .export {
      display: inline-flex;
      gap: 0.35rem;
      align-items: center;
    }
    .problem {
      margin: 0;
      overflow-wrap: anywhere;
    }
    p {
      margin: 0 0 var(--space-sm);
    }
  `,
})
export class LibraryExport {
  private readonly api = inject(LibraryApiService);
  private readonly notices = inject(NoticeService);
  protected readonly picturesText = picturesText;
  protected readonly fileSize = fileSize;
  protected readonly planning = signal(false);
  /** The archives, while it is asked whether to download them. */
  protected readonly asking = signal<readonly LibraryPart[] | null>(null);
  protected readonly running = signal<Export | null>(null);
  protected readonly pictures = computed(() =>
    (this.asking() ?? []).reduce((sum, p) => sum + p.ids.length + p.samples.length, 0),
  );
  protected readonly bytes = computed(() =>
    (this.asking() ?? []).reduce((sum, p) => sum + p.size, 0),
  );
  private readonly stopped = new Subject<void>();

  constructor() {
    const underWay = computed(() => this.running()?.problem === null);
    const untrack = inject(UnsavedDrafts).track(underWay);
    inject(DestroyRef).onDestroy(() => {
      untrack();
      if (underWay()) {
        this.notices.info('The download of the library stopped as you left it.');
      }
      this.stopped.next();
    });
  }

  protected async plan(): Promise<void> {
    this.planning.set(true);
    try {
      const parts = await firstValueFrom(this.api.libraryParts());
      if (parts.length) {
        this.asking.set(parts);
      } else {
        this.notices.info('The library has no pictures to download yet.');
      }
    } catch (e) {
      this.notices.error(errorText(e, 'Could not read what the library holds.'));
    } finally {
      this.planning.set(false);
    }
  }

  /** Downloads the archives from this one on; one that fails can be tried again, those before are saved. */
  protected async download(parts: readonly LibraryPart[], from: number): Promise<void> {
    this.asking.set(null);
    const day = dayText(new Date().toISOString());
    let nothing = 0;
    for (let at = from; at < parts.length; at++) {
      this.running.set({ parts, at, percent: 0, problem: null });
      let zip: Blob | 'nothing' | null;
      try {
        zip = await this.fetchThoseThere(parts[at]);
      } catch (e) {
        this.running.set({ parts, at, percent: 0, problem: await reasonOf(e) });
        return;
      }
      if (!zip) {
        this.running.set(null); // stopped
        return;
      }
      if (zip === 'nothing') {
        nothing++;
        continue;
      }
      const number = parts.length > 1 ? ` ${at + 1} of ${parts.length}` : '';
      downloadBlob(`library ${day}${number}.zip`, zip);
    }
    this.running.set(null);
    const saved = parts.length - nothing;
    if (saved) {
      this.notices.success(
        saved === 1
          ? 'Saved the library as a ZIP file.'
          : `Saved the library as ${saved} ZIP files.`,
      );
    } else {
      this.notices.info('The pictures were deleted meanwhile: nothing was left to download.');
    }
  }

  protected stop(): void {
    this.stopped.next();
  }

  /**
   * One archive, without the pictures deleted since the archives were planned, for which the server refuses the whole;
   * 'nothing' when all of them were, null when it was stopped.
   */
  private async fetchThoseThere(part: LibraryPart): Promise<Blob | 'nothing' | null> {
    try {
      return await this.fetch(part);
    } catch (e) {
      if (apiError(e)?.status !== 404) {
        throw e;
      }
      const now = await firstValueFrom(this.api.libraryParts().pipe(takeUntil(this.stopped)), {
        defaultValue: null,
      });
      if (!now) {
        return null;
      }
      const ids = new Set(now.flatMap((p) => p.ids));
      const there = { ...part, ids: part.ids.filter((id) => ids.has(id)) };
      if (there.ids.length === part.ids.length) {
        throw e;
      }
      return there.ids.length + there.samples.length ? this.fetch(there) : 'nothing';
    }
  }

  /** One archive; null when it was stopped. */
  private async fetch(part: LibraryPart): Promise<Blob | null> {
    let stopped = false;
    const stopping = this.stopped.subscribe(() => (stopped = true));
    try {
      for (let tries = 1; ; tries++) {
        try {
          return await this.fetchOnce(part);
        } catch (e) {
          // The server takes one download at a time, and may still be ending the one just saved.
          if (apiError(e)?.status !== 429 || tries === TRIES) {
            throw e;
          }
          await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
          if (stopped) {
            return null;
          }
        }
      }
    } finally {
      stopping.unsubscribe();
    }
  }

  private fetchOnce(part: LibraryPart): Promise<Blob | null> {
    return new Promise((resolve, reject) => {
      this.api
        .libraryPart(part)
        .pipe(takeUntil(this.stopped))
        .subscribe({
          next: (event) => {
            if (event.type === HttpEventType.DownloadProgress) {
              const percent = Math.min(
                100,
                Math.round((100 * event.loaded) / (event.total || part.size || 1)),
              );
              this.running.update((run) => run && { ...run, percent });
            } else if (event.type === HttpEventType.Response) {
              resolve(event.body);
            }
          },
          error: reject,
          complete: () => resolve(null),
        });
    });
  }
}

/** Why a download failed: the server's reason, which comes as a file too when a file was asked for. */
async function reasonOf(error: unknown): Promise<string> {
  const fallback = 'the connection broke.';
  if (error instanceof HttpErrorResponse && error.error instanceof Blob) {
    try {
      const message: unknown = JSON.parse(await error.error.text())?.message;
      return typeof message === 'string' && message ? message : fallback;
    } catch {
      return fallback;
    }
  }
  return errorText(error, fallback);
}
