import { Component, computed, input, output } from '@angular/core';
import { Note } from '../core/models';
import { Icon } from '../ui/icon';
import { UnsavedMark } from '../ui/unsaved-text';

/** Note titles in alphabetical order: ignoring case, numbers by value (Room 2 before Room 10). */
const NOTE_ORDER = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * The notes of the map, in alphabetical order, to open with a double-click (or Enter): every note for the GM, who
 * also reveals, hides and deletes them here, and the published ones for players.
 */
@Component({
  selector: 'app-note-list',
  imports: [Icon, UnsavedMark],
  template: `
    <ul class="plain-list note-list" aria-label="Notes on this map">
      @for (note of sortedNotes(); track note.id) {
        <li
          tabindex="0"
          [class.unpublished]="!note.revealed"
          [title]="(note.title || 'Untitled note') + ': double-click (or Enter) to open'"
          (dblclick)="opened.emit(note.id)"
          (keydown.enter)="opened.emit(note.id)"
        >
          <app-icon name="note" [size]="14" />
          <span class="note-title ellipsis" [class.untitled]="!note.title">{{
            note.title || 'Untitled note'
          }}</span>
          @if (unsaved().has(note.id)) {
            <app-unsaved-mark />
          }
          @if (isGm()) {
            <button
              type="button"
              class="note-action"
              [attr.aria-label]="(note.revealed ? 'Hide ' : 'Reveal ') + noteName(note)"
              [title]="
                note.revealed
                  ? 'Published: players see it. Click to hide it'
                  : 'Hidden from players. Click to reveal it'
              "
              (click)="revealChange.emit({ id: note.id, revealed: !note.revealed })"
              (dblclick)="$event.stopPropagation()"
              (keydown.enter)="$event.stopPropagation()"
            >
              <app-icon [name]="note.revealed ? 'eye' : 'eye-off'" [size]="14" />
            </button>
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Delete ' + noteName(note)"
              title="Delete the note"
              (click)="deleteRequested.emit(note.id)"
              (dblclick)="$event.stopPropagation()"
              (keydown.enter)="$event.stopPropagation()"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          }
        </li>
      } @empty {
        <li class="empty">No notes on this map.</li>
      }
    </ul>
  `,
  styles: `
    .note-list {
      margin: 0.4rem 0 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      font-size: var(--text-sm);
    }
    .note-list li {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: var(--space-xs);
      border-radius: var(--radius-sm);
      cursor: pointer;
      user-select: none;
    }
    .note-list li:hover,
    .note-list li:focus-visible {
      background: var(--tint);
    }
    .note-list li.empty {
      color: var(--muted);
      cursor: default;
    }
    .note-list li.empty:hover {
      background: none;
    }
    .note-title {
      flex: 1;
    }
    .note-title.untitled {
      color: var(--muted);
      font-style: italic;
    }
    .unpublished .note-title {
      color: var(--muted);
    }
    /* Small and without a box, to fit the row; the trashcan keeps the colors of every trashcan. */
    .note-action,
    .trash {
      display: inline-flex;
      align-items: center;
      padding: var(--space-2xs);
      border: none;
      background: none;
    }
    .note-action {
      color: var(--muted);
    }
    .note-action:hover,
    .note-action:focus-visible {
      color: inherit;
    }
  `,
})
export class NoteList {
  /** The notes of the map shown; for players the server only sends the published ones. */
  readonly notes = input<readonly Note[]>([]);
  /** Whether the viewer sees as the GM: sees every note, with the reveal and delete buttons. */
  readonly isGm = input(false);
  /** GM: the ids of the things with a text that is not saved. */
  readonly unsaved = input<ReadonlySet<string>>(new Set());
  /** A note was double-clicked (or Enter pressed on it): open its window. */
  readonly opened = output<string>();
  /** GM: the eye of a note was clicked, to publish it to the players or hide it again. */
  readonly revealChange = output<{ id: string; revealed: boolean }>();
  /** GM: the trash can of a note was clicked; the note is deleted at once, and Undo (or Ctrl+Z) brings it back. */
  readonly deleteRequested = output<string>();

  protected noteName(note: Note): string {
    return note.title.trim() || 'Untitled note';
  }

  /** The notes the viewer may see (published ones only when the GM looks as a player), by title. */
  protected readonly sortedNotes = computed(() =>
    this.notes()
      .filter((n) => this.isGm() || n.revealed)
      .slice()
      .sort(
        (a, b) => NOTE_ORDER.compare(a.title.trim(), b.title.trim()) || a.id.localeCompare(b.id),
      ),
  );
}
