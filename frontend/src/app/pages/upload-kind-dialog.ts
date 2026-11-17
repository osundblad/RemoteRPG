import { Component, effect, input, output, signal } from '@angular/core';
import { UndecidedFile, UploadFileKind } from '../core/generator';
import { Modal } from '../ui/modal';

/**
 * Asks what uploaded .json/.json5 files that are not clearly tables are: a table (with a mistake in it, to be fixed
 * in the Raw tab) or a form. Each starts as a table, since that is what such files usually are; the reason it is in
 * doubt is shown under it.
 */
@Component({
  selector: 'app-upload-kind-dialog',
  imports: [Modal],
  template: `
    <app-modal heading="Table or form?" width="32rem" (cancelled)="cancelled.emit()">
      <p class="intro">
        {{
          files().length === 1
            ? 'This file is not clearly a table.'
            : 'These files are not clearly tables.'
        }}
        Nothing has been uploaded yet. Say what each is{{
          skip()
            ? ', or skip ' + (files().length === 1 ? 'it' : 'them') + ' and upload the rest'
            : ''
        }}:
      </p>
      <ul>
        @for (file of files(); track file.file) {
          <li>
            <fieldset>
              <legend>{{ file.file }}</legend>
              <p class="reason">{{ file.reason }}</p>
              <label>
                <input
                  type="radio"
                  [name]="'kind-' + $index"
                  [checked]="kindOf(file.file) === 'TABLE'"
                  (change)="choose(file.file, 'TABLE')"
                />
                Table
              </label>
              <label>
                <input
                  type="radio"
                  [name]="'kind-' + $index"
                  [checked]="kindOf(file.file) === 'FORM'"
                  (change)="choose(file.file, 'FORM')"
                />
                Form
              </label>
            </fieldset>
          </li>
        }
      </ul>
      <div class="buttons">
        <button type="button" (click)="cancelled.emit()">{{ skip() ? 'Skip' : 'Cancel' }}</button>
        <button type="button" class="primary" (click)="chosen.emit(kinds())">Upload</button>
      </div>
    </app-modal>
  `,
  styles: `
    .intro {
      margin: 0 0 var(--space-md);
      color: var(--muted);
    }
    ul {
      list-style: none;
      margin: 0 0 var(--space-lg);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
    }
    fieldset {
      margin: 0;
      padding: var(--space-sm) var(--space-md);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    legend {
      padding: 0 var(--space-xs);
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .reason {
      margin: 0 0 var(--space-sm);
      color: var(--muted);
      font-size: var(--text-sm);
      overflow-wrap: anywhere;
    }
    label {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      margin-right: var(--space-lg);
    }
    .buttons {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-sm);
    }
  `,
})
export class UploadKindDialog {
  /** The files to ask about. */
  readonly files = input.required<readonly UndecidedFile[]>();
  /**
   * Whether more was uploaded than these files: then the other button reads Skip, and the parent leaves them out and
   * uploads the rest; otherwise it reads Cancel.
   */
  readonly skip = input(false);
  /** What each file is, by name, once the user has said. */
  readonly chosen = output<Record<string, UploadFileKind>>();
  readonly cancelled = output<void>();

  protected readonly kinds = signal<Record<string, UploadFileKind>>({});

  constructor() {
    effect(() =>
      this.kinds.set(
        Object.fromEntries(this.files().map((f) => [f.file, 'TABLE' as UploadFileKind])),
      ),
    );
  }

  protected kindOf(file: string): UploadFileKind {
    return this.kinds()[file] ?? 'TABLE';
  }

  protected choose(file: string, kind: UploadFileKind): void {
    this.kinds.update((kinds) => ({ ...kinds, [file]: kind }));
  }
}
