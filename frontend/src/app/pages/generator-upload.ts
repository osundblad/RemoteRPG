import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import {
  GeneratorUploadResult,
  isFormName,
  UndecidedFile,
  UploadFileKind,
} from '../core/generator';
import { errorText } from '../core/api-error';
import { GeneratorApiService } from '../core/generator-api.service';
import { Icon } from '../ui/icon';
import { UploadKindDialog } from './upload-kind-dialog';

/**
 * The Upload button of a random table project: adds tables from table files (.json, .json5), forms (.yaml, .yml,
 * .txt, .md) or a ZIP of them. Uploaded .json/.json5 files that may be tables or forms are asked about first
 * ({@link UploadKindDialog}), and tables or forms the project already has are replaced only once the user agrees.
 * The page shows what an upload did ({@link notice}, {@link problem}) and loads its lists again
 * ({@link afterUpload}).
 */
@Component({
  selector: 'app-generator-upload',
  imports: [ConfirmDialog, Icon, UploadKindDialog],
  template: `
    <input
      #uploadInput
      type="file"
      class="sr-only"
      accept=".json,.json5,.zip,.yaml,.yml,.txt,.md,application/json,application/zip,text/plain"
      multiple
      tabindex="-1"
      aria-hidden="true"
      (change)="uploadFiles($event)"
    />
    <button
      type="button"
      class="small with-icon"
      [disabled]="uploading()"
      title="Add tables from table files (.json or .json5, as the magic-item project writes them), forms (.yaml, .yml, .txt, .md) or a ZIP of them"
      (click)="uploadInput.click()"
    >
      <app-icon name="import" [size]="14" />
      {{ uploading() ? 'Uploading...' : 'Upload' }}
    </button>

    <app-confirm-dialog
      [open]="conflicts().length > 0"
      [heading]="conflictHeading()"
      [message]="
        'The project already has ' +
        conflicts().join(', ') +
        '. Replace ' +
        (conflicts().length === 1 ? 'it' : 'them') +
        ' with the uploaded ' +
        (conflicts().length === 1 ? 'one' : 'ones') +
        '?'
      "
      confirmLabel="Replace"
      (confirmed)="replaceConflicts()"
      (cancelled)="conflicts.set([])"
    />
    @if (undecided().length > 0) {
      <app-upload-kind-dialog
        [files]="undecided()"
        [skip]="undecidedCanSkip()"
        (chosen)="uploadAs($event)"
        (cancelled)="cancelUndecided()"
      />
    }
  `,
  styles: `
    /* One item in the row of file buttons: the dialogs take no room in it. */
    :host {
      display: flex;
    }
    .with-icon {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
  `,
})
export class GeneratorUpload {
  private readonly api = inject(GeneratorApiService);

  /** The project the files are uploaded to. */
  readonly projectId = input.required<string>();
  /**
   * What the page does once files are uploaded, before the upload counts as done: load its lists again and open
   * what was added or replaced. Its failure is the upload's.
   */
  readonly afterUpload = input.required<(result: GeneratorUploadResult) => Promise<void>>();
  /** Whether files are being uploaded; the page also sets it while it adds sample tables, which keeps Upload off. */
  readonly uploading = model(false);
  /** What an upload added or replaced, for the page to show for a while; null when an upload starts. */
  readonly notice = output<string | null>();
  /** Why the upload failed or what it left out; null when an upload starts. */
  readonly problem = output<string | null>();

  protected readonly conflicts = signal<string[]>([]);
  protected readonly conflictHeading = computed(() => {
    const forms = this.conflicts().filter(isFormName).length;
    const tables = this.conflicts().length - forms;
    return forms === 0
      ? 'Replace tables?'
      : tables === 0
        ? 'Replace forms?'
        : 'Replace tables and forms?';
  });
  private uploadedFiles: File[] = [];
  /** What the user said the uploaded files that are not clearly tables are, kept for a Replace that follows. */
  private uploadKinds: Record<string, UploadFileKind> = {};
  /** Uploaded .json/.json5 files that may be tables or forms: the user is asked, and nothing is saved meanwhile. */
  protected readonly undecided = signal<UndecidedFile[]>([]);
  private undecidedReplace = false;

  protected async uploadFiles(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length > 0) {
      this.uploadedFiles = files;
      this.uploadKinds = {};
      await this.upload(false);
    }
  }

  /** Uploads the files again, now that the user has said what the undecided ones are. */
  protected async uploadAs(kinds: Record<string, UploadFileKind>): Promise<void> {
    this.undecided.set([]);
    this.uploadKinds = { ...this.uploadKinds, ...kinds };
    await this.upload(this.undecidedReplace);
  }

  /**
   * Whether the dialog's other button skips the undecided files and uploads the rest: when more was uploaded than
   * them (several files, or a ZIP). With a single file it cancels the upload.
   */
  protected readonly undecidedCanSkip = computed(
    () =>
      this.undecided().length > 0 &&
      (this.uploadedFiles.length > 1 ||
        this.uploadedFiles.some((f) => f.name.toLowerCase().endsWith('.zip'))),
  );

  protected async cancelUndecided(): Promise<void> {
    const undecided = this.undecided();
    const skip = this.undecidedCanSkip();
    this.undecided.set([]);
    if (skip) {
      await this.uploadAs(Object.fromEntries(undecided.map((f) => [f.file, 'SKIP' as const])));
    } else {
      this.notice.emit('Nothing was uploaded.');
    }
  }

  protected async replaceConflicts(): Promise<void> {
    this.conflicts.set([]);
    await this.upload(true);
  }

  private async upload(replace: boolean): Promise<void> {
    this.uploading.set(true);
    this.problem.emit(null);
    this.notice.emit(null);
    try {
      const result = await firstValueFrom(
        this.api.upload(this.projectId(), this.uploadedFiles, replace, this.uploadKinds),
      );
      if (result.undecided.length > 0) {
        this.undecidedReplace = replace;
        this.undecided.set(result.undecided);
        return;
      }
      const parts = [];
      if (result.added.length > 0) {
        parts.push(`Added ${result.added.join(', ')}.`);
      }
      if (result.replaced.length > 0) {
        parts.push(`Replaced ${result.replaced.join(', ')}.`);
      }
      this.notice.emit(parts.length > 0 ? parts.join(' ') : null);
      const problems = [];
      if (result.errors.length > 0) {
        problems.push(`Left out:\n${result.errors.join('\n')}`);
      }
      if (result.toFix.length > 0) {
        problems.push(`Added, but to be fixed in the Raw tab:\n${result.toFix.join('\n')}`);
      }
      if (problems.length > 0) {
        this.problem.emit(problems.join('\n\n'));
      }
      await this.afterUpload()(result);
      this.conflicts.set(result.conflicts);
    } catch (e) {
      this.problem.emit(errorText(e, 'Could not upload the files.'));
    } finally {
      this.uploading.set(false);
    }
  }
}
