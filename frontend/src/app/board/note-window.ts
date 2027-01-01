import {
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  untracked,
  viewChild,
  inject,
} from '@angular/core';
import type { NoteTexts } from '../core/commands/note-commands';
import type { UnsavedWhy } from '../core/board.store';
import { MarkdownPipe } from '../core/markdown.pipe';
import { Note } from '../core/models';
import { Icon } from '../ui/icon';
import { UNNAMED_NOTE } from '../core/sent-texts';
import { seedTexts, Settled, UnsavedText } from '../ui/unsaved-text';
import { FloatingWindow } from '../ui/floating-window';
import { checkedOf, valueOf } from '../ui/dom-events';
import { LimitsService } from '../core/limits';

/** What the GM changes in the editor other than by typing. */
export interface NoteEdit extends NoteTexts {
  revealed: boolean;
}

/**
 * A draggable floating window for a single note. Players get a read-only view (title + player markdown); the GM gets an
 * editor with the title, a reveal toggle, the player and GM markdown sections, a live preview and a delete button,
 * which deletes the note at once, as tokens and objects are (the page offers to undo it).
 */
@Component({
  selector: 'app-note-window',
  imports: [FloatingWindow, MarkdownPipe, Icon, UnsavedText],
  template: `
    <app-floating-window
      class="text-window"
      [name]="(isGm() ? title() : note().title) || 'Note'"
      closeLabel="Close note"
      [startX]="startX()"
      [startY]="startY()"
      [zIndex]="zIndex()"
      (pointerdown)="focused.emit()"
      (closed)="closed.emit()"
    >
      @if (isGm()) {
        <div class="content">
          <label class="field">
            <span>Title</span>
            <input
              #titleInput
              type="text"
              [attr.maxlength]="limits().titleLength"
              [placeholder]="unnamed"
              [value]="title()"
              (input)="onTitle($event)"
            />
          </label>
          <label class="reveal" [title]="showTitle()">
            <input
              type="checkbox"
              [checked]="revealed()"
              [disabled]="!!unsaved() && !revealed()"
              (change)="onRevealed($event)"
            />
            <span>Revealed to players</span>
          </label>
          <label class="field">
            <span>Shown to players once revealed</span>
            <textarea
              [attr.maxlength]="limits().noteTextLength"
              rows="5"
              [title]="formatting"
              [value]="playerText()"
              (input)="onPlayer($event)"
            ></textarea>
          </label>
          <label class="field">
            <span>Only for you (GM)</span>
            <textarea
              [attr.maxlength]="limits().noteTextLength"
              rows="5"
              [title]="formatting"
              [value]="gmText()"
              (input)="onGm($event)"
            ></textarea>
          </label>
          @if (playerText().trim()) {
            <div class="preview">
              <span class="caps-label preview-label">Player preview</span>
              <div class="md" [innerHTML]="playerText() | markdown"></div>
            </div>
          }
          <button
            type="button"
            class="trash delete"
            aria-label="Delete note"
            title="Delete note"
            (click)="deleteRequested.emit()"
          >
            <app-icon name="trash" [size]="16" />
          </button>
          @if (unsaved()) {
            <app-unsaved-text
              [maySave]="maySave()"
              [why]="why()"
              [thing]="note()"
              [typed]="unsaved()"
              (settled)="settled.emit($event)"
            />
          }
        </div>
      } @else {
        <div class="content reader">
          @if (note().title) {
            <h3 class="reader-title">{{ note().title }}</h3>
          }
          <div class="md" [innerHTML]="note().playerText | markdown"></div>
        </div>
      }
    </app-floating-window>
  `,
  styles: `
    .window {
      width: 320px;
      max-height: 70vh;
    }
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-sm);
      overflow-y: auto;
    }
    .field input,
    .field textarea {
      width: 100%;
    }
    .reveal {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      font-size: var(--text-sm);
    }
    .preview {
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius-sm);
      padding: var(--space-sm);
    }
    .preview-label {
      display: block;
      margin-bottom: var(--space-xs);
    }
    .delete {
      align-self: flex-start;
    }
    .reader-title {
      margin: 0 0 0.4rem;
    }
    .md :first-child {
      margin-top: 0;
    }
    .md :last-child {
      margin-bottom: 0;
    }
    .md img {
      max-width: 100%;
    }
  `,
})
export class NoteWindow {
  protected readonly limits = inject(LimitsService).limits;
  /** How the text may be formatted (Markdown), told as the fields' tooltip rather than in their labels. */
  protected readonly formatting =
    'Formatting: **bold**, *italic*, # heading, - list item, [link](https://...)';

  readonly note = input.required<Note>();
  readonly isGm = input.required<boolean>();
  readonly startX = input(120);
  readonly startY = input(120);
  /** Put the cursor in the title when the window opens, e.g. for a note just placed. */
  readonly focusTitle = input(false);
  /** Stacking order among the open note windows; the most recently used one is in front. */
  readonly zIndex = input(50);

  /** What was typed in it and could not be saved, and whether it can be now. */
  readonly unsaved = input<NoteTexts | null>(null);
  /** What was typed in it that is not saved yet. */
  readonly held = input<NoteTexts | null>(null);
  readonly maySave = input(false);
  /** Why it is not saved. */
  readonly why = input<UnsavedWhy>('away');
  /** The GM saves or discards what was not saved. */
  readonly settled = output<Settled>();

  /** The GM types: what the field typed in says now. */
  readonly typed = output<NoteTexts>();
  readonly changed = output<NoteEdit>();
  /** GM: the trashcan was pressed; the note goes at once, and the page's Undo (or Ctrl+Z) brings it back. */
  readonly deleteRequested = output<void>();
  readonly closed = output<void>();
  /** The window was pressed somewhere, so it should come to the front. */
  readonly focused = output<void>();

  /** Why it cannot be shown to (more) players now: they would get another text than the window has. */
  protected readonly showTitle = computed(() =>
    this.unsaved() ? 'Save or discard what you typed first' : '',
  );

  /** What it is called while it has no title. */
  protected readonly unnamed = UNNAMED_NOTE;

  // Editable copies: what the GM typed is not clobbered by echoes (see seedTexts).
  protected readonly title = signal('');
  protected readonly playerText = signal('');
  protected readonly gmText = signal('');
  protected readonly revealed = signal(false);

  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');

  constructor() {
    effect(() => {
      const input = this.titleInput()?.nativeElement;
      if (input && this.focusTitle()) {
        // Wait for the click that placed the note to finish, or its mousedown takes the focus straight back.
        setTimeout(() => input.focus());
      }
    });

    seedTexts(
      this.note,
      this.unsaved,
      this.held,
      {
        title: this.title,
        playerText: this.playerText,
        gmText: this.gmText,
      },
      () => UNNAMED_NOTE,
    );
    // Revealed or hidden from elsewhere (the note list): follow it, so an edit here does not undo it.
    effect(() => {
      const revealed = this.note().revealed;
      untracked(() => this.revealed.set(revealed));
    });
  }

  protected onTitle(event: Event): void {
    this.title.set(valueOf(event));
    this.typed.emit({ title: this.title() });
  }

  protected onPlayer(event: Event): void {
    this.playerText.set(valueOf(event));
    this.typed.emit({ playerText: this.playerText() });
  }

  protected onGm(event: Event): void {
    this.gmText.set(valueOf(event));
    this.typed.emit({ gmText: this.gmText() });
  }

  protected onRevealed(event: Event): void {
    this.revealed.set(checkedOf(event));
    const shown = { title: this.title(), playerText: this.playerText(), gmText: this.gmText() };
    // Revealed as the window has it, should another text be on the board
    this.changed.emit({ revealed: this.revealed(), ...(this.revealed() ? shown : {}) });
  }
}
