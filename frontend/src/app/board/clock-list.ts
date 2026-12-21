import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ClockCommands } from '../core/commands/clock-commands';
import { Clock, ClockKind } from '../core/models';
import { readString, write } from '../core/storage';
import { BoardUndo } from '../pages/board/board-undo';
import { Icon } from '../ui/icon';
import { ClockChanges, clockText } from './clock-changes';
import { ClockPie } from './clock-pie';

/** Where this browser keeps whether the GM's last new clock was shown to the players. */
const SHOWN_KEY = 'rrpg.newClockShown';

/** The segments offered as buttons; any other from 2 to 12 is typed. */
const SEGMENT_CHOICES = [4, 6, 8] as const;

/** What the GM fills in to make a clock, or to change one. */
interface ClockForm {
  name: string;
  segments: number;
  /** Whether the segments are typed (Other) rather than one of the buttons. */
  other: boolean;
  kind: ClockKind;
  shown: boolean;
  playersFill: boolean;
}

/**
 * The Clocks section of the left column: the campaign's clocks, newest last, each a pie with its name and how much is
 * filled. The GM makes them (+ Clock), shows or hides each (the eye), puts it on the board or off (the pin), changes
 * and deletes it (with Undo), and fills it: a click on a segment, or − and +. A player sees the shown ones, and fills
 * those the GM lets them.
 */
@Component({
  selector: 'app-clock-list',
  imports: [ClockPie, FormsModule, Icon, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The form that makes a clock, or changes one (then also with who may fill it). -->
    <ng-template #formFields let-making="making">
      <label class="field">
        Name
        <input
          type="text"
          maxlength="100"
          placeholder="Guards alerted"
          [ngModel]="form().name"
          (ngModelChange)="patch({ name: $event })"
          (keydown.enter)="submit()"
          (keydown.escape)="cancel()"
        />
      </label>
      <div class="field">
        Segments
        <span class="choices" role="group" aria-label="Segments">
          @for (n of segmentChoices; track n) {
            <button
              type="button"
              class="small"
              [attr.aria-pressed]="!form().other && form().segments === n"
              (click)="patch({ segments: n, other: false })"
            >
              {{ n }}
            </button>
          }
          <button
            type="button"
            class="small"
            [attr.aria-pressed]="form().other"
            (click)="patch({ other: true })"
          >
            Other
          </button>
          @if (form().other) {
            <input
              type="number"
              class="segments"
              min="2"
              max="12"
              aria-label="Segments, from 2 to 12"
              [ngModel]="form().segments"
              (ngModelChange)="patch({ segments: +$event })"
            />
          }
        </span>
      </div>
      <span class="choices" role="radiogroup" aria-label="Kind">
        <label class="field check">
          <input
            type="radio"
            name="clock-kind"
            [checked]="form().kind === 'DANGER'"
            (change)="patch({ kind: 'DANGER' })"
          />
          Danger
        </label>
        <label class="field check">
          <input
            type="radio"
            name="clock-kind"
            [checked]="form().kind === 'PROGRESS'"
            (change)="patch({ kind: 'PROGRESS' })"
          />
          Progress
        </label>
      </span>
      @if (making) {
        <label class="field check">
          <input
            type="checkbox"
            [checked]="form().shown"
            (change)="patch({ shown: $any($event.target).checked })"
          />
          Show to players
        </label>
      } @else {
        <label class="field check">
          <input
            type="checkbox"
            [checked]="form().playersFill"
            (change)="patch({ playersFill: $any($event.target).checked })"
          />
          Players can fill it
        </label>
      }
      @if (formProblem(); as problem) {
        <p class="hint problem" role="alert">{{ problem }}</p>
      }
      <span class="form-buttons">
        <button type="button" class="primary small" [disabled]="!!formProblem()" (click)="submit()">
          {{ making ? 'Add' : 'Save' }}
        </button>
        <button type="button" class="small" (click)="cancel()">Cancel</button>
      </span>
    </ng-template>

    @if (isGm()) {
      @if (editing() === 'new') {
        <div class="clock-form" role="group" aria-label="New clock">
          <ng-container *ngTemplateOutlet="formFields; context: { making: true }" />
        </div>
      } @else {
        <button type="button" class="small add" (click)="startNew()">
          <app-icon name="plus" [size]="14" /> Clock
        </button>
      }
    }

    @if (clocks().length) {
      <ul class="plain-list clock-list" aria-label="Clocks">
        @for (clock of clocks(); track clock.id) {
          <li
            [attr.data-clock]="clock.id"
            [class.hidden-clock]="isGm() && !clock.shown"
            [class.focused]="focus() === clock.id"
            [class.gm]="isGm()"
          >
            @if (editing() === clock.id) {
              <div class="clock-form" role="group" [attr.aria-label]="'Change ' + clock.name">
                <ng-container *ngTemplateOutlet="formFields; context: { making: false }" />
              </div>
            } @else {
              <!-- The name (and the GM's tools when pointed at), then the pie with how much is filled beside it. -->
              <app-clock-pie
                class="pie"
                [segments]="clock.segments"
                [filled]="clock.filled"
                [kind]="clock.kind"
                [size]="36"
                [pickable]="mayFill(clock)"
                [title]="title(clock)"
                (picked)="changes.set(clock, $event)"
              />
              <span class="first-line">
                <span class="name ellipsis" [title]="title(clock)">{{ clock.name }}</span>
                @if (isGm()) {
                  <span class="hover-actions">
                    @if (clock.filled > 0) {
                      <button
                        type="button"
                        class="row-action"
                        [attr.aria-label]="'Empty ' + clock.name"
                        title="Empty it"
                        (click)="changes.set(clock, 0)"
                      >
                        <app-icon name="reset" [size]="14" />
                      </button>
                    }
                    <button
                      type="button"
                      class="row-action"
                      [attr.aria-label]="'Change ' + clock.name"
                      title="Rename, segments, kind, who fills it"
                      (click)="startEdit(clock)"
                    >
                      <app-icon name="edit" [size]="14" />
                    </button>
                    <button
                      type="button"
                      class="trash"
                      [attr.aria-label]="'Delete ' + clock.name"
                      title="Delete the clock"
                      (click)="delete(clock)"
                    >
                      <app-icon name="trash" [size]="16" />
                    </button>
                  </span>
                }
              </span>
              @if (isGm()) {
                <!-- Beside the pie, under how much is filled: whether the players see it, and whether it is on the board. -->
                <span class="toggles">
                  <button
                    type="button"
                    class="row-action"
                    [attr.aria-label]="(clock.shown ? 'Hide ' : 'Show ') + clock.name"
                    [title]="
                      clock.shown
                        ? 'Shown to players. Click to hide it'
                        : 'Hidden from players. Click to show it'
                    "
                    (click)="commands.update({ clockId: clock.id, shown: !clock.shown })"
                  >
                    <app-icon [name]="clock.shown ? 'eye' : 'eye-off'" [size]="14" />
                  </button>
                  <button
                    type="button"
                    class="row-action"
                    [class.on]="clock.pinned"
                    [attr.aria-pressed]="clock.pinned"
                    [attr.aria-label]="
                      (clock.pinned ? 'Take off the board: ' : 'Put on the board: ') + clock.name
                    "
                    [title]="
                      clock.pinned
                        ? 'On the board' +
                          (clock.shown ? '' : ' (yours only while it is hidden)') +
                          '. Click to take it off'
                        : 'Put it on the board'
                    "
                    (click)="commands.update({ clockId: clock.id, pinned: !clock.pinned })"
                  >
                    <app-icon name="pin" [size]="14" />
                  </button>
                </span>
              }
              <span class="second-line">
                <span class="count">{{ clock.filled }}/{{ clock.segments }}</span>
                @if (mayFill(clock)) {
                  <button
                    type="button"
                    class="row-action step"
                    [attr.aria-label]="'Empty a segment of ' + clock.name"
                    title="Empty a segment"
                    [disabled]="clock.filled === 0"
                    (click)="changes.add(clock, -1)"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    class="row-action step"
                    [attr.aria-label]="'Fill a segment of ' + clock.name"
                    title="Fill a segment"
                    [disabled]="clock.filled >= clock.segments"
                    (click)="changes.add(clock, 1)"
                  >
                    +
                  </button>
                }
              </span>
            }
          </li>
        }
      </ul>
    } @else if (isGm()) {
      @if (editing() !== 'new') {
        <p class="hint empty">
          No clocks yet. A clock is a circle you fill one segment at a time: a danger coming closer,
          or a goal getting nearer.
        </p>
      }
    } @else {
      <p class="hint empty">No clocks to show.</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .add {
      align-self: flex-start;
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
    }
    /*
     * A clock: its name across the row (the panel may be narrow), then the pie with how much is filled beside it, and
     * under that the GM's eye and pin.
     */
    .clock-list li {
      display: grid;
      grid-template-columns: 40px minmax(0, 1fr);
      grid-template-areas:
        'first first'
        'pie second';
      align-items: center;
      column-gap: var(--space-xs);
      padding: var(--space-xs);
      border-radius: var(--radius-sm);
    }
    .clock-list li.gm {
      grid-template-areas:
        'first first'
        'pie second'
        'pie toggles';
    }
    .clock-list li:hover,
    .clock-list li:focus-within {
      background: var(--tint);
    }
    /* The clock opened from the board: marked for a moment. */
    .clock-list li.focused {
      animation: clock-focus 2.5s ease-out;
    }
    @keyframes clock-focus {
      0%,
      40% {
        box-shadow: inset 0 0 0 2px var(--accent);
      }
    }
    .pie {
      grid-area: pie;
      justify-self: start;
    }
    .first-line {
      grid-area: first;
      display: flex;
      align-items: center;
      min-width: 0;
    }
    .name {
      flex: 1;
      min-width: 0;
    }
    .hidden-clock .name {
      color: var(--muted);
    }
    .toggles {
      grid-area: toggles;
      display: flex;
    }
    .second-line {
      grid-area: second;
      display: flex;
      align-items: center;
      gap: var(--space-2xs);
    }
    .count {
      color: var(--muted);
      font-size: var(--text-sm);
      font-variant-numeric: tabular-nums;
      margin-right: auto;
    }
    .step {
      min-width: 1.25em;
      padding: 0;
      justify-content: center;
      font-size: 1rem;
    }
    .clock-form {
      grid-column: 1 / -1;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      flex: 1;
      padding: var(--space-xs) 0;
    }
    .choices {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
    }
    .choices button[aria-pressed='true'] {
      border-color: var(--accent);
      color: var(--accent-text);
    }
    input.segments {
      width: 4em;
    }
    .form-buttons {
      display: flex;
      gap: var(--space-xs);
    }
    .problem {
      color: var(--error);
    }
    /* What is done to a clock now and then, out of the way until the row is pointed at or in focus. */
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
    .row-action:hover:not(:disabled),
    .row-action:focus-visible {
      color: inherit;
    }
    /* The pin of a clock on the board. */
    .row-action.on {
      color: var(--accent-text);
    }
  `,
})
export class ClockList {
  /** The campaign's clocks the viewer may see, in the order they were made. */
  readonly clocks = input<readonly Clock[]>([]);
  /** Whether the viewer is the GM: every clock, with the GM's buttons. */
  readonly isGm = input(false);
  /** The clock picked on the board, brought into view and marked; null for none. */
  readonly focus = input<string | null>(null);

  protected readonly commands = inject(ClockCommands);
  protected readonly changes = inject(ClockChanges);
  private readonly undo = inject(BoardUndo, { optional: true });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly segmentChoices = SEGMENT_CHOICES;
  /** The clock whose form is open: 'new' for one being made, a clock's id, or null for none. */
  protected readonly editing = signal<string | null>(null);
  protected readonly form = signal<ClockForm>(newForm());

  constructor() {
    // The clock picked on the board comes into view in the list.
    effect(() => {
      const id = this.focus();
      if (id) {
        this.host.nativeElement
          .querySelector(`[data-clock="${CSS.escape(id)}"]`)
          ?.scrollIntoView?.({ block: 'nearest' });
      }
    });
  }

  /** Whether the viewer may fill the clock: the GM any, a player a shown one the GM lets the players fill. */
  protected mayFill(clock: Clock): boolean {
    return this.isGm() || (clock.shown && clock.playersFill);
  }

  /** What a clock's pie and name say when pointed at: its kind and how much is filled. */
  protected title(clock: Clock): string {
    return `${clock.kind === 'DANGER' ? 'Danger' : 'Progress'} · ${clockText(clock, clock.filled)}`;
  }

  protected patch(change: Partial<ClockForm>): void {
    this.form.update((f) => ({ ...f, ...change }));
  }

  /** What is wrong with the form, for its message; null when it can be saved. */
  protected formProblem(): string | null {
    const segments = this.form().segments;
    return Number.isInteger(segments) && segments >= 2 && segments <= 12
      ? null
      : 'A clock has from 2 to 12 segments.';
  }

  protected startNew(): void {
    this.form.set(newForm());
    this.editing.set('new');
  }

  protected startEdit(clock: Clock): void {
    this.form.set({
      name: clock.name,
      segments: clock.segments,
      other: !SEGMENT_CHOICES.some((n) => n === clock.segments),
      kind: clock.kind,
      shown: clock.shown,
      playersFill: clock.playersFill,
    });
    this.editing.set(clock.id);
  }

  protected cancel(): void {
    this.editing.set(null);
  }

  protected submit(): void {
    const editing = this.editing();
    if (!editing || this.formProblem()) {
      return;
    }
    const form = this.form();
    const name = form.name.trim() || 'Clock';
    if (editing === 'new') {
      write(SHOWN_KEY, String(form.shown));
      this.commands.add({
        id: crypto.randomUUID(),
        name,
        segments: form.segments,
        kind: form.kind,
        shown: form.shown,
      });
    } else {
      this.commands.update({
        clockId: editing,
        name,
        segments: form.segments,
        kind: form.kind,
        playersFill: form.playersFill,
      });
    }
    this.editing.set(null);
  }

  /** Deletes the clock at once; the notice's Undo brings it back, and its Redo deletes it again. */
  protected delete(clock: Clock): void {
    const send = (undoId: string) => this.commands.remove(clock.id, undoId);
    const undoId = crypto.randomUUID();
    send(undoId);
    this.undo?.deletedOffMap(undoId, `Clock ${clock.name} deleted`, send);
  }
}

/** A new clock's form: 6 segments, a danger, shown to the players as the last new clock in this browser was. */
function newForm(): ClockForm {
  return {
    name: '',
    segments: 6,
    other: false,
    kind: 'DANGER',
    shown: readString(SHOWN_KEY) === 'true',
    playersFill: false,
  };
}
