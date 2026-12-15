import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { filledFileName, madeKind } from '../core/generator';
import { FilledForm } from '../core/generator-models';
import { PendingNewOnMap } from '../core/pending-new-on-map';
import { Adding, addedText, addProblemText, MadeText, nameFromForm } from './add-to-map';

/** What was said last about what was made: it was added, or could not be; a problem is shown as one. */
interface MadeNote {
  text: string;
  problem: boolean;
  /** It says what was added, which is not so when the server refuses it. */
  added?: boolean;
}

/**
 * What can be done with the PCs, NPCs and objects that filled-in forms make, wherever forms and tables are rolled:
 * Add to Map adds them all to the map shown on the board and says what was added and left out, and New on Map...
 * opens a single one in the form for a new one. Nothing is shown when the forms make none, but their texts when asked
 * for.
 */
@Component({
  selector: 'app-made-on-map',
  host: { '[class.hidden]': '!made().length && !texts()' },
  template: `
    @if (made().length; as count) {
      <div class="made">
        @if (count === 1) {
          <button
            type="button"
            class="small"
            title="Open the board with this in the form for a new PC, NPC or object"
            (click)="newOnMap()"
          >
            New on Map...
          </button>
        }
        <button
          type="button"
          class="small"
          [disabled]="!map()"
          [title]="addTitle()"
          (click)="addToMap()"
        >
          Add to Map
        </button>
      </div>
      @if (refused(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      @for (note of notes(); track $index) {
        @if (!note.added || !refused()) {
          <p
            [class]="note.problem ? 'problem' : 'hint'"
            [attr.role]="note.problem ? 'alert' : 'status'"
          >
            {{ note.text }}
          </p>
        }
      }
    }
    @if (texts() && filled().length) {
      <details>
        <summary>{{ filled().length === 1 ? 'The form' : filled().length + ' forms' }}</summary>
        @for (f of filled(); track $index) {
          <pre [attr.aria-label]="which($index)">{{ f.text }}</pre>
        }
      </details>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    :host(.hidden) {
      display: none;
    }
    .made {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    /* Not the color of a muted heading it may be in, which looks disabled. */
    .made button:not(:disabled) {
      color: var(--text);
    }
    p {
      margin: var(--space-xs) 0 0;
    }
    summary {
      margin-top: var(--space-xs);
      cursor: pointer;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    pre {
      margin: var(--space-xs) 0 0;
      padding: var(--space-sm);
      background: var(--inset);
      border-radius: var(--radius);
      font-size: var(--text-sm);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
  `,
})
export class MadeOnMap {
  protected readonly store = inject(BoardStore);
  private readonly pendingNew = inject(PendingNewOnMap);

  /** The filled-in forms, of which those that make a PC, NPC or object can be added. */
  readonly filled = input.required<readonly FilledForm[]>();
  /**
   * Adds what was made to the map shown; null while there is none. It may first copy hit location tables the NPCs name
   * into the campaign, and then says so when done.
   */
  readonly add = input.required<(made: readonly MadeText[]) => Adding>();
  /** Whether the forms' texts are shown here too, folded. */
  readonly texts = input(false);
  /** Whether what the server refuses is told here too, in place of what was added, as on a page of tables. */
  readonly tellErrors = input(false);

  /** What was made waits for the form for a new one, on the board. */
  readonly opened = output<void>();

  /** What the filled-in forms make, and which of them each is. */
  protected readonly made = computed(() =>
    this.filled().flatMap(({ form, text }, index) => {
      const kind = madeKind(form, text);
      return kind ? [{ kind, text, index, fallbackName: nameFromForm(form) }] : [];
    }),
  );
  protected readonly map = this.store.activeMap;
  protected readonly addTitle = computed(() => {
    const map = this.map();
    if (!map) {
      return 'The board is still loading';
    }
    const count = this.made().length;
    return `Add ${count === 1 ? 'it' : `all ${count}`} to ${map.name}, the map shown on the board`;
  });
  /** Forgotten when something else is made. */
  protected readonly notes = linkedSignal<readonly FilledForm[], readonly MadeNote[]>({
    source: this.filled,
    computation: () => [],
  });

  /** The board's newest error when what was made was last added: one newer is about that. */
  private readonly errorAtAdd = signal(this.store.latestError());
  /** What the server refused of what was added, where it is told here (also in the notice at the top). */
  protected readonly refused = computed(() => {
    const error = this.store.latestError();
    return this.tellErrors() && this.notes().length && error !== this.errorAtAdd()
      ? error!.text
      : null;
  });

  protected newOnMap(): void {
    const { kind, text, index } = this.made()[0];
    const fileName = filledFileName(this.filled()[index].form, index, this.filled().length);
    const problems = this.pendingNew.setMade(kind, text, fileName);
    this.notes.set(problems.map((problem) => ({ text: problem, problem: true })));
    if (!problems.length) {
      this.opened.emit();
    }
  }

  protected async addToMap(): Promise<void> {
    this.errorAtAdd.set(this.store.latestError()); // what comes now is about this
    const made = this.made();
    const adding = this.add()(
      made.map(({ kind, text, fallbackName }) => ({ kind, text, fallbackName })),
    );
    const added = adding instanceof Promise ? await adding : adding;
    if (!added) {
      return;
    }
    const several = this.filled().length > 1;
    const problems = added.problems.map((p) => ({
      text: (several ? `${this.which(made[p.index].index)}: ` : '') + addProblemText(p),
      problem: !p.added,
    }));
    this.notes.set(
      added.names.length
        ? [{ text: addedText(added), problem: false, added: true }, ...problems]
        : problems,
    );
  }

  /** Which of the filled-in forms, by its form and how many of that form came before it: "orc.yaml 3". */
  protected which(index: number): string {
    const filled = this.filled();
    const form = filled[index].form;
    const of = filled.filter((f) => f.form === form).length;
    const nth = filled.slice(0, index + 1).filter((f) => f.form === form).length;
    return of > 1 ? `${form} ${nth}` : form;
  }
}
