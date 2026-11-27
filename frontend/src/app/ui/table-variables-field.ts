import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { apiError } from '../core/api-error';
import { variablesHint, variablesNote } from '../core/generator';
import { TableVariable } from '../core/generator-models';
import { GeneratorApiService } from '../core/generator-api.service';
import { valueOf } from './dom-events';

/** What is known of the variables a table reads; failed: they could not be loaded, so they may be any. */
type Read = readonly TableVariable[] | 'loading' | 'failed';

let lastId = 0;

/**
 * The variables to roll a table of a project with, typed as {@code name=expression, ...}: wherever tables are rolled,
 * so that they are hinted at, and what is wrong with them told, in the same way. The field hints at the variables the
 * table reads, says which a roll needs, and keeps what is typed for each table apart. The owner rolls with
 * {@link text}, and gives a roll that failed to {@link takeError}: an error about the variables shows here.
 */
@Component({
  selector: 'app-table-variables',
  host: { '[class.hidden]': '!shown()' },
  template: `
    @if (shown()) {
      <label class="field">
        Variables
        <input
          #box
          type="text"
          aria-label="Variables"
          autocomplete="off"
          [attr.aria-invalid]="error() ? 'true' : null"
          [attr.aria-describedby]="describedBy()"
          [placeholder]="hint()"
          [value]="typed()"
          (input)="type(valueOf($event))"
          (keydown.enter)="entered.emit()"
        />
      </label>
      @if (note(); as text) {
        <p class="hint" [id]="noteId">{{ text }}</p>
      }
      @if (error(); as text) {
        <p class="problem" role="alert" [id]="errorId">{{ text }}</p>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    :host(.hidden) {
      display: none;
    }
    p {
      margin: 0;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    [aria-invalid] {
      border-color: var(--error);
    }
  `,
})
export class TableVariablesField {
  private readonly api = inject(GeneratorApiService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly projectId = input.required<string>();
  /** The table to roll; null while there is none, and then there is no field. */
  readonly table = input.required<string | null>();
  /** The variables are loaded again when this changes: the tables may have been saved. */
  readonly version = input<unknown>();
  /** Whether the field is there for tables that read no variables too. */
  readonly always = input(false);

  /** Enter was pressed in the field; in an HTML form, the form is submitted as well. */
  readonly entered = output<void>();

  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');
  private readonly read = signal<Read>('loading');
  private readonly key = computed(() => {
    const table = this.table();
    return table ? keyOf(this.projectId(), table) : null;
  });
  /** What was typed, by table. */
  private readonly typedFor = signal<Readonly<Record<string, string>>>({});
  protected readonly typed = computed(() => this.typedFor()[this.key() ?? ''] ?? '');
  /** The tables a roll was refused of for its variables: the field stays, also if they seem to read none. */
  private readonly refused = signal<readonly string[]>([]);
  protected readonly error = signal<string | null>(null);

  /** The variables typed for the table, for a roll of it; empty without any. */
  readonly text = computed(() => this.typed().trim());

  protected readonly shown = computed(() => {
    const key = this.key();
    if (!key) {
      return false;
    }
    const read = this.read();
    return (
      this.always() ||
      this.refused().includes(key) ||
      read === 'failed' ||
      (read !== 'loading' && read.length > 0)
    );
  });
  private readonly known = computed(() => {
    const read = this.read();
    return typeof read === 'string' ? null : read;
  });
  /** The variables as they are written; an example while they are not known. */
  protected readonly hint = computed(() => {
    const known = this.known();
    return known ? variablesHint(known) || 'none used' : 'value=31, STO=nd(3,6)';
  });
  protected readonly note = computed(() => variablesNote(this.known() ?? []));

  private readonly id = `table-variables-${++lastId}`;
  protected readonly noteId = `${this.id}-note`;
  protected readonly errorId = `${this.id}-error`;
  protected readonly describedBy = computed(
    () =>
      [this.error() && this.errorId, this.note() && this.noteId].filter(Boolean).join(' ') || null,
  );

  protected readonly valueOf = valueOf;

  constructor() {
    let loaded: string | null = null;
    effect((onCleanup) => {
      const projectId = this.projectId();
      const table = this.table();
      this.version();
      const key = this.key();
      if (key !== loaded) {
        // Loaded again after a save, the same table's stay until the answer, so the hint does not flicker
        this.read.set('loading');
        this.error.set(null);
        loaded = key;
      }
      if (table) {
        const loading = this.api.tableVariables(projectId, table).subscribe({
          next: (variables) => this.read.set(variables),
          error: () => this.read.set('failed'),
        });
        onCleanup(() => loading.unsubscribe());
      }
    });
  }

  protected type(text: string): void {
    const key = this.key()!;
    this.typedFor.update((typed) => ({ ...typed, [key]: text }));
    this.error.set(null);
  }

  /** Forgets the last error: a new roll starts. */
  clearError(): void {
    this.error.set(null);
  }

  /**
   * Shows why a roll of the table failed when it is about the variables, with the cursor in the field; whether it was.
   * An error about a table that is no longer the one to roll is left to the owner.
   */
  takeError(failure: unknown, projectId: string, table: string): boolean {
    const error = apiError(failure);
    const key = this.key();
    if (error?.field !== 'variables' || !error.message || keyOf(projectId, table) !== key) {
      return false;
    }
    this.error.set(error.message);
    this.refused.update((refused) => (refused.includes(key) ? refused : [...refused, key]));
    afterNextRender(
      () => {
        this.box()?.nativeElement.focus({ preventScroll: true });
        // The error is under the field, where a low panel would cut it off
        this.host.nativeElement.scrollIntoView?.({ block: 'nearest' });
      },
      { injector: this.injector },
    );
    return true;
  }
}

function keyOf(projectId: string, table: string): string {
  return `${projectId}/${table}`;
}
