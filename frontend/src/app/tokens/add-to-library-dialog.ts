import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { failure } from '../core/upload-failure';
import { LibraryApiService } from '../core/library-api.service';
import { LibraryLabel } from '../core/models';
import { LabelPicker } from '../library/label-picker';
import { Modal, ModalActions } from '../ui/modal';

/** A token to add to the library: its id in the token maker and its name. */
export interface TokenToAdd {
  readonly id: number;
  readonly name: string;
}

/**
 * Adds the tokens made to the image library, all with the labels chosen here (admins). They are sent one at a time, and
 * one that fails does not stop the others: it is named, and Try again sends only those that failed.
 */
@Component({
  selector: 'app-add-to-library-dialog',
  imports: [LabelPicker, Modal, ModalActions],
  template: `
    <app-modal
      [heading]="'Add ' + countText(tokens().length) + ' to the image library'"
      [closeOnBackdrop]="false"
      (canceled)="close()"
    >
      <p class="hint">Labels for all of them:</p>
      <app-label-picker
        [labels]="labels()"
        [chosen]="chosen()"
        none="No labels chosen."
        searchName="tokenLabelSearch"
        [create]="createLabel"
        (added)="choose($event)"
        (removed)="unchoose($event)"
      />
      @if (sent(); as progress) {
        <p class="hint" role="status">Adding {{ progress }} of {{ sending() }}...</p>
      }
      @if (problem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      <app-modal-actions>
        <button type="button" [disabled]="stopping()" (click)="close()">
          {{ stopping() ? 'Stopping...' : sent() ? 'Stop' : 'Cancel' }}
        </button>
        <button type="button" class="primary" [disabled]="!!sent()" (click)="add()">
          {{ failed().length ? 'Try again' : 'Add to Library' }}
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    p {
      margin: 0 0 var(--space-sm);
      overflow-wrap: anywhere;
    }
    p[role] {
      margin: var(--space-md) 0 0;
    }
  `,
})
export class AddToLibraryDialog {
  private readonly api = inject(LibraryApiService);

  readonly tokens = input.required<readonly TokenToAdd[]>();
  /** Draws a token as the file to add. */
  readonly make = input.required<(id: number) => Promise<File>>();
  /** A token was added, by its id. */
  readonly added = output<number>();
  /** The dialog is done with: how many tokens were added while it was open. */
  readonly closed = output<number>();

  protected readonly labels = signal<readonly LibraryLabel[]>([]);
  private readonly chosenIds = signal<readonly string[]>([]);
  protected readonly chosen = computed(() =>
    this.labels().filter((l) => this.chosenIds().includes(l.id)),
  );
  /** Which token is being sent, from 1; 0 while none is. */
  protected readonly sent = signal(0);
  protected readonly sending = signal(0);
  protected readonly failed = signal<readonly TokenToAdd[]>([]);
  protected readonly problem = signal<string | null>(null);
  /** Asked to stop: the one being sent is still added, those after it are not. */
  protected readonly stopping = signal(false);
  private count = 0;
  private destroyed = false;

  constructor() {
    // The page was left: nothing more is sent.
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    void this.loadLabels();
  }

  protected countText(count: number): string {
    return count === 1 ? 'the token' : `${count} tokens`;
  }

  protected choose(id: string): void {
    this.chosenIds.update((ids) => [...ids, id]);
  }

  protected unchoose(id: string): void {
    this.chosenIds.update((ids) => ids.filter((i) => i !== id));
  }

  /** Creates a label and chooses it. */
  protected readonly createLabel = async (name: string): Promise<boolean> => {
    try {
      const label = await firstValueFrom(this.api.createLabel(name));
      this.labels.update((all) => [...all, label]);
      this.choose(label.id);
      return true;
    } catch (e) {
      this.problem.set(failure(`create the label ${name}`, e));
      return false;
    }
  };

  protected async add(): Promise<void> {
    const tokens = this.failed().length ? this.failed() : this.tokens();
    const failed: TokenToAdd[] = [];
    let why: unknown;
    this.problem.set(null);
    this.sending.set(tokens.length);
    for (const [i, token] of tokens.entries()) {
      if (this.stopping()) {
        break;
      }
      this.sent.set(i + 1);
      try {
        const file = await this.make()(token.id);
        if (this.destroyed) {
          return;
        }
        await firstValueFrom(this.api.uploadLibraryImage(file, this.chosenIds()));
        if (this.destroyed) {
          return;
        }
        this.count++;
        this.added.emit(token.id);
      } catch (e) {
        if (this.destroyed) {
          return;
        }
        failed.push(token);
        why = e;
      }
    }
    this.sent.set(0);
    this.failed.set(failed);
    if (failed.length && !this.stopping()) {
      this.problem.set(failure(`add ${failed.map((t) => t.name).join(', ')}`, why));
    } else {
      this.close();
    }
  }

  /** Closes it, once the token being sent is added. */
  protected close(): void {
    if (this.sent()) {
      this.stopping.set(true);
    } else {
      this.closed.emit(this.count);
    }
  }

  private async loadLabels(): Promise<void> {
    try {
      this.labels.set(await firstValueFrom(this.api.libraryLabels()));
    } catch (e) {
      this.problem.set(failure('read the labels', e));
    }
  }
}
