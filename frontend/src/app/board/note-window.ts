import {
  afterNextRender,
  Component,
  effect,
  ElementRef,
  HostListener,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MarkdownPipe } from '../core/markdown.pipe';
import { Note } from '../core/models';
import { Icon } from '../ui/icon';
import { fitInViewport } from '../ui/viewport';
import { ConfirmDialog } from './confirm-dialog';

/** What the GM editor sends when any field changes. Matches the server's update command minus the id. */
export interface NoteEdit {
  title: string;
  playerText: string;
  gmText: string;
  revealed: boolean;
}

/**
 * A draggable floating window for a single note. Players get a read-only view (title + player markdown); the GM gets an
 * editor with the title, a reveal toggle, the player and GM markdown sections, a live preview and a delete button.
 */
@Component({
  selector: 'app-note-window',
  imports: [MarkdownPipe, Icon, ConfirmDialog],
  template: `
    <div
      #window
      class="window"
      [style.left.px]="x()"
      [style.top.px]="y()"
      [style.z-index]="zIndex()"
      (pointerdown)="focused.emit()"
    >
      <div class="titlebar" (pointerdown)="startDrag($event)">
        <span class="name">{{ note().title || 'Note' }}</span>
        <button type="button" class="close" aria-label="Close" (click)="closed.emit()">×</button>
      </div>

      @if (isGm()) {
        <div class="content">
          <label class="field">
            <span>Title</span>
            <input
              #titleInput
              type="text"
              maxlength="100"
              [value]="title()"
              (input)="onTitle($event)"
            />
          </label>
          <label class="reveal">
            <input type="checkbox" [checked]="revealed()" (change)="onRevealed($event)" />
            <span>Revealed to players</span>
          </label>
          <label class="field">
            <span>Shown to players once revealed</span>
            <textarea
              rows="5"
              [title]="formatting"
              [value]="playerText()"
              (input)="onPlayer($event)"
            ></textarea>
          </label>
          <label class="field">
            <span>Only for you (GM)</span>
            <textarea
              rows="5"
              [title]="formatting"
              [value]="gmText()"
              (input)="onGm($event)"
            ></textarea>
          </label>
          @if (playerText().trim()) {
            <div class="preview">
              <span class="preview-label">Player preview</span>
              <div class="md" [innerHTML]="playerText() | markdown"></div>
            </div>
          }
          <button
            type="button"
            class="trash delete"
            aria-label="Delete note"
            title="Delete note"
            (click)="requestDelete()"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        </div>
        <app-confirm-dialog
          [open]="confirmingDelete()"
          heading="Delete note?"
          message="The note and everything written in it will be deleted."
          confirmLabel="Delete note"
          (confirmed)="confirmDelete()"
          (cancelled)="confirmingDelete.set(false)"
        />
      } @else {
        <div class="content reader">
          @if (note().title) {
            <h3 class="reader-title">{{ note().title }}</h3>
          }
          <div class="md" [innerHTML]="note().playerText | markdown"></div>
        </div>
      }
    </div>
  `,
  styles: `
    .window {
      position: fixed;
      width: 320px;
      max-height: 70vh;
      display: flex;
      flex-direction: column;
      background: var(--panel);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
    }
    .titlebar {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm) var(--space-sm);
      background: var(--panel-strong);
      border-bottom: 1px solid var(--border-strong);
      border-radius: var(--radius) var(--radius) 0 0;
      cursor: move;
      touch-action: none;
      user-select: none;
    }
    .name {
      flex: 1;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .close {
      flex: 0 0 auto;
      width: 1.6rem;
      height: 1.6rem;
      line-height: 1;
      padding: 0;
      font-size: var(--text-lg);
    }
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-sm);
      overflow-y: auto;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    .field input,
    .field textarea {
      width: 100%;
      box-sizing: border-box;
      font: inherit;
    }
    .field textarea {
      resize: vertical;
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
      font-size: var(--text-xs);
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
      margin-bottom: 0.25rem;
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

  readonly changed = output<NoteEdit>();
  readonly deleteRequested = output<void>();
  readonly closed = output<void>();
  /** The window was pressed somewhere, so it should come to the front. */
  readonly focused = output<void>();

  protected readonly x = signal(0);
  protected readonly y = signal(0);

  // Editable copies, reseeded only when a different note is shown so the GM's typing is not clobbered by echoes.
  protected readonly title = signal('');
  protected readonly playerText = signal('');
  protected readonly gmText = signal('');
  protected readonly revealed = signal(false);
  protected readonly confirmingDelete = signal(false);

  private dragOffset: { x: number; y: number } | null = null;
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  private readonly window = viewChild.required<ElementRef<HTMLElement>>('window');

  constructor() {
    effect(() => {
      const input = this.titleInput()?.nativeElement;
      if (input && this.focusTitle()) {
        // Wait for the click that placed the note to finish, or its mousedown takes the focus straight back.
        setTimeout(() => input.focus());
      }
    });

    effect(() => {
      this.x.set(untracked(this.startX));
      this.y.set(untracked(this.startY));
    });
    afterNextRender(() => this.moveTo(this.x(), this.y()));

    // Reseed the editor only when the note identity changes.
    let seededId: string | null = null;
    effect(() => {
      const note = this.note();
      if (note.id === seededId) {
        return;
      }
      seededId = note.id;
      untracked(() => {
        this.title.set(note.title);
        this.playerText.set(note.playerText);
        this.gmText.set(note.gmText ?? '');
        this.revealed.set(note.revealed);
      });
    });
    // Revealed or hidden from elsewhere (the note list): follow it, so an edit here does not undo it.
    effect(() => {
      const revealed = this.note().revealed;
      untracked(() => this.revealed.set(revealed));
    });
  }

  protected startDrag(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    this.dragOffset = { x: event.clientX - this.x(), y: event.clientY - this.y() };
    event.preventDefault();
  }

  @HostListener('document:pointermove', ['$event'])
  protected onPointerMove(event: PointerEvent): void {
    if (!this.dragOffset) {
      return;
    }
    this.moveTo(event.clientX - this.dragOffset.x, event.clientY - this.dragOffset.y);
  }

  @HostListener('window:resize')
  protected onResize(): void {
    this.moveTo(this.x(), this.y());
  }

  /** Moves the window as close to (x, y) as it can be while staying inside the browser window. */
  private moveTo(x: number, y: number): void {
    const { width, height } = this.window().nativeElement.getBoundingClientRect();
    const fitted = fitInViewport(x, y, width, height);
    this.x.set(fitted.x);
    this.y.set(fitted.y);
  }

  @HostListener('document:pointerup')
  protected onPointerUp(): void {
    this.dragOffset = null;
  }

  protected onTitle(event: Event): void {
    this.title.set((event.target as HTMLInputElement).value);
    this.emit();
  }

  protected onPlayer(event: Event): void {
    this.playerText.set((event.target as HTMLTextAreaElement).value);
    this.emit();
  }

  protected onGm(event: Event): void {
    this.gmText.set((event.target as HTMLTextAreaElement).value);
    this.emit();
  }

  protected onRevealed(event: Event): void {
    this.revealed.set((event.target as HTMLInputElement).checked);
    this.emit();
  }

  /** An empty note goes at once; one with any text asks first. */
  protected requestDelete(): void {
    if ([this.title(), this.playerText(), this.gmText()].some((text) => text.trim())) {
      this.confirmingDelete.set(true);
    } else {
      this.deleteRequested.emit();
    }
  }

  protected confirmDelete(): void {
    this.confirmingDelete.set(false);
    this.deleteRequested.emit();
  }

  private emit(): void {
    this.changed.emit({
      title: this.title(),
      playerText: this.playerText(),
      gmText: this.gmText(),
      revealed: this.revealed(),
    });
  }
}
