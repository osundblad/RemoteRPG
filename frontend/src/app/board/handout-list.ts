import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import { Handout } from '../core/models';
import { Icon } from '../ui/icon';
import { UnsavedMark } from '../ui/unsaved-text';

/** How many recaps the list shows before All recaps is pressed: the latest ones. */
export const RECAPS_SHOWN = 3;

/** Handout titles in alphabetical order: ignoring case, numbers by value (Letter 2 before Letter 10). */
const TITLE_ORDER = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * The campaign's handouts, to open with a click (or Enter). The GM gets every one, by title, with the eye that reveals
 * or hides it, and on hover the megaphone that opens it on the players' screens and the trash can; Add handout makes
 * one (below the list). Players get those revealed to them, the newest shown first, those not read yet marked.
 * Recaps of past sessions come first under their own heading, the latest session first: the latest three, and the
 * rest after All recaps.
 */
@Component({
  selector: 'app-handout-list',
  imports: [Icon, NgTemplateOutlet, UnsavedMark],
  template: `
    <!-- One handout's row: a click (or Enter) opens it; the GM's eye, megaphone and trash can. -->
    <ng-template #row let-handout>
      <li
        tabindex="0"
        [class.hidden-handout]="isGm() && !handout.revealed"
        [class.unread]="unread().has(handout.id)"
        [title]="name(handout) + (unread().has(handout.id) ? ' (new)' : '') + ': click to open'"
        (click)="opened.emit(handout.id)"
        (keydown.enter)="opened.emit(handout.id)"
      >
        @if (isGm()) {
          <button
            type="button"
            class="row-action eye"
            [attr.aria-label]="(handout.revealed ? 'Hide ' : 'Reveal ') + name(handout)"
            [title]="
              handout.revealed
                ? 'Revealed to players: in their Handouts. Click to hide it'
                : 'Hidden from players. Click to reveal it, without opening it on their screens'
            "
            (click)="
              revealChange.emit({ id: handout.id, revealed: !handout.revealed });
              $event.stopPropagation()
            "
            (keydown.enter)="$event.stopPropagation()"
          >
            <app-icon [name]="handout.revealed ? 'eye' : 'eye-off'" [size]="14" />
          </button>
        } @else {
          <span class="dot" aria-hidden="true"></span>
        }
        <span class="handout-title ellipsis">{{ name(handout) }}</span>
        @if (unsaved().has(handout.id)) {
          <app-unsaved-mark />
        }
        @if (isGm()) {
          <span class="hover-actions">
            <button
              type="button"
              class="row-action"
              [attr.aria-label]="'Open ' + name(handout) + ' for players'"
              title="Open for players: opens it on their screens now; reveals it first if hidden"
              (click)="openForPlayers.emit(handout.id); $event.stopPropagation()"
              (keydown.enter)="$event.stopPropagation()"
            >
              <app-icon name="open-for-players" [size]="14" />
            </button>
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Delete ' + name(handout)"
              title="Delete the handout"
              (click)="deleteRequested.emit(handout.id); $event.stopPropagation()"
              (keydown.enter)="$event.stopPropagation()"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          </span>
        }
      </li>
    </ng-template>
    @if (recaps().length) {
      <h3 class="caps-label group">Recaps</h3>
      <ul class="plain-list handout-list" aria-label="Recaps">
        @for (handout of shownRecaps(); track handout.id) {
          <ng-container *ngTemplateOutlet="row; context: { $implicit: handout }" />
        }
      </ul>
      @if (recaps().length > recapsShown) {
        <button
          type="button"
          class="link more-recaps"
          [attr.aria-expanded]="allRecaps()"
          (click)="allRecaps.set(!allRecaps())"
        >
          {{ allRecaps() ? 'Latest recaps only' : 'All recaps (' + recaps().length + ')' }}
        </button>
      }
      @if (others().length) {
        <h3 class="caps-label group">Handouts</h3>
      }
    }
    <ul class="plain-list handout-list" aria-label="Handouts">
      @for (handout of others(); track handout.id) {
        <ng-container *ngTemplateOutlet="row; context: { $implicit: handout }" />
      } @empty {
        @if (!recaps().length) {
          <li class="empty">
            {{
              isGm()
                ? 'No handouts yet: letters, maps or portraits to show the players.'
                : 'No handouts yet. What the GM gives you appears here.'
            }}
          </li>
        }
      }
    </ul>
    @if (isGm()) {
      <button
        type="button"
        class="add-handout"
        aria-label="Add handout"
        title="Add a handout: a letter, a map or a portrait to give the players"
        (click)="added.emit()"
      >
        <app-icon name="plus" [size]="16" /> Handout
      </button>
    }
  `,
  styles: `
    .group {
      margin: var(--space-xs) 0 var(--space-2xs);
    }
    .more-recaps {
      font-size: var(--text-sm);
    }
    .add-handout {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      margin-top: var(--space-sm);
    }
    .handout-list {
      margin: 0.4rem 0 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      font-size: var(--text-sm);
    }
    .handout-list li {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: var(--space-xs);
      border-radius: var(--radius-sm);
      cursor: pointer;
      user-select: none;
    }
    .handout-list li:hover,
    .handout-list li:focus-visible {
      background: var(--tint);
    }
    .handout-list li.empty {
      color: var(--muted);
      cursor: default;
    }
    .handout-list li.empty:hover {
      background: none;
    }
    .handout-title {
      flex: 1;
    }
    .hidden-handout .handout-title {
      color: var(--muted);
    }
    .unread .handout-title {
      font-weight: 600;
    }
    /* A player's row: a dot before the ones not read yet, the same room kept empty before the others. */
    .dot {
      flex: none;
      width: 7px;
      height: 7px;
      border-radius: 50%;
    }
    .unread .dot {
      background: var(--accent);
    }
    /*
     * What is done to a handout now and then, out of the way until the row is pointed at or in focus: taking no room
     * till then, so the titles have the panel's width.
     */
    .hover-actions {
      display: none;
      align-items: center;
    }
    li:hover .hover-actions,
    li:focus-within .hover-actions {
      display: inline-flex;
    }
    .row-action,
    .trash {
      display: inline-flex;
      align-items: center;
      padding: var(--space-2xs);
      border: none;
      background: none;
    }
    .row-action {
      color: var(--muted);
    }
    .row-action:hover,
    .row-action:focus-visible {
      color: inherit;
    }
  `,
})
export class HandoutList {
  /** The campaign's handouts: every one for the GM, those revealed to them for a player. */
  readonly handouts = input<readonly Handout[]>([]);
  /** Whether the viewer sees as the GM: every handout, by title, with the GM's buttons. */
  readonly isGm = input(false);
  /** GM: the ids of the things with a text that is not saved. */
  readonly unsaved = input<ReadonlySet<string>>(new Set());
  /** Player: the ids of the handouts not read yet. */
  readonly unread = input<ReadonlySet<string>>(new Set());

  /** A handout was clicked (or Enter pressed on it): open its window. */
  readonly opened = output<string>();
  /** GM: Add handout was pressed. */
  readonly added = output<void>();
  /** GM: the eye was clicked, to reveal the handout to its players or hide it again. */
  readonly revealChange = output<{ id: string; revealed: boolean }>();
  /** GM: the megaphone was clicked, to open the handout on its players' screens. */
  readonly openForPlayers = output<string>();
  /** GM: the trash can was clicked; the handout goes at once, and the notice's Undo brings it back. */
  readonly deleteRequested = output<string>();

  protected readonly recapsShown = RECAPS_SHOWN;
  /** Whether every recap is listed, not only the latest. */
  protected readonly allRecaps = signal(false);
  /** The recaps listed, the latest session first. */
  protected readonly recaps = computed(() =>
    this.shown()
      .filter((h) => !!h.recapOf)
      .sort((a, b) => b.recapOf!.localeCompare(a.recapOf!) || a.id.localeCompare(b.id)),
  );
  protected readonly shownRecaps = computed(() =>
    this.allRecaps() ? this.recaps() : this.recaps().slice(0, RECAPS_SHOWN),
  );
  /** The other handouts, in the list's order. */
  protected readonly others = computed(() => this.shown().filter((h) => !h.recapOf));

  protected name(handout: Handout): string {
    return handout.title.trim() || 'Untitled handout';
  }

  /**
   * The GM's by title; a player's (or the GM's as a player: those revealed to every player) the newest shown first.
   */
  protected readonly shown = computed(() => {
    if (this.isGm()) {
      return this.handouts()
        .slice()
        .sort(
          (a, b) => TITLE_ORDER.compare(a.title.trim(), b.title.trim()) || a.id.localeCompare(b.id),
        );
    }
    return this.handouts()
      .filter((h) => h.revealed)
      .slice()
      .sort((a, b) => (b.shownAt ?? '').localeCompare(a.shownAt ?? '') || a.id.localeCompare(b.id));
  });
}
