import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { CampaignDeletionPreview } from '../core/models';
import { clockTime, dayName, VIEWER_CLOCK } from '../core/session-times';
import { listed } from '../core/words';
import { valueOf } from './dom-events';
import { Modal, ModalActions } from './modal';

/** What is typed to confirm: short, whatever the campaign's name. */
const CONFIRM_WORD = 'delete';
/** The most people named one by one; the rest are counted. */
const MOST_NAMES = 5;

/**
 * Asks to confirm deleting a campaign, from its row on the home page or on the admins' page: says what goes with it,
 * who else loses it and who is on its board now, and the planned session that goes too. With anybody else in it, it is
 * confirmed by typing "delete", so a stray click never takes a campaign from its players; one's own empty campaign
 * needs only the button. The parent loads the preview (null while it loads) and does the deleting.
 */
@Component({
  selector: 'app-delete-campaign-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal
      [heading]="'Delete ' + (preview()?.name ?? name()) + '?'"
      width="32rem"
      [closeOnBackdrop]="!mustType()"
      (canceled)="canceled.emit()"
    >
      @if (preview(); as p) {
        <p>
          Everything in the campaign is deleted for good: its maps, PCs and NPCs with their sheets,
          pictures, notes, handouts and logs. This cannot be undone.
        </p>
        @if (current()) {
          <p class="current">You are in this campaign now, and go back to the home page.</p>
        }
        @if (p.others.length || nextSession()) {
          <ul>
            @if (p.others.length) {
              <li class="others">
                {{ p.others.length === 1 ? '1 other person is' : p.others.length + ' others are' }}
                in it, and {{ p.others.length === 1 ? 'loses' : 'lose' }} it too: {{ others() }}.
                @if (onBoard(); as here) {
                  <strong>{{ here }} on the board now.</strong>
                }
              </li>
            }
            @if (nextSession(); as when) {
              <li class="session">
                The next session, {{ when }}, goes with it. The players are not told.
              </li>
            }
          </ul>
        }
        @if (canHandOver() && p.others.length) {
          <p class="hint hand-over">
            To let the group play on, give the campaign to another GM instead (<strong
              >Make owner</strong
            >
            under <strong>People</strong>).
          </p>
        }
        @if (downloadUrl(); as url) {
          <p><a class="button small" [href]="url" download>Download campaign first</a></p>
        }
        @if (mustType()) {
          <label>
            <span
              >Type <strong>{{ word }}</strong> to confirm</span
            >
            <input
              #field
              name="confirmDelete"
              autocomplete="off"
              autocapitalize="none"
              [value]="typed()"
              (input)="typed.set(valueOf($event))"
            />
          </label>
        }
      } @else if (!error()) {
        <p class="hint" role="status">Finding what goes with it...</p>
      }
      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      <app-modal-actions>
        <button #cancel type="button" (click)="canceled.emit()">
          {{ preview() ? 'Cancel' : 'Close' }}
        </button>
        @if (preview()) {
          <button
            type="button"
            class="danger"
            [disabled]="busy() || !confirmable()"
            (click)="confirmed.emit()"
          >
            Delete campaign
          </button>
        }
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    p {
      margin: 0 0 var(--space-md);
    }
    ul {
      margin: 0 0 var(--space-md);
      padding-left: 1.25rem;
    }
    li {
      overflow-wrap: anywhere;
    }
    li + li {
      margin-top: var(--space-xs);
    }
    label {
      display: grid;
      gap: var(--space-xs);
    }
  `,
})
export class DeleteCampaignDialog {
  /** The campaign's name, for the heading until the preview has it. */
  readonly name = input.required<string>();
  /** What deleting takes with it; null while it loads. */
  readonly preview = input.required<CampaignDeletionPreview | null>();
  /** Where the campaign downloads from, to keep a copy first; null when the viewer may not download it. */
  readonly downloadUrl = input<string | null>(null);
  /** Whether the viewer can give the campaign to another GM instead: its owner. */
  readonly canHandOver = input(false);
  /** Whether this tab is in the campaign. */
  readonly current = input(false);
  /** While the deletion is under way: Delete waits. */
  readonly busy = input(false);
  /** Why loading the preview or deleting failed. */
  readonly error = input<string | null>(null);

  readonly confirmed = output<void>();
  readonly canceled = output<void>();

  protected readonly word = CONFIRM_WORD;
  protected readonly typed = signal('');
  /** Whether the word is asked for: when anybody else is in the campaign. */
  protected readonly mustType = computed(() => !!this.preview()?.others.length);
  protected readonly confirmable = computed(
    () => !this.mustType() || this.typed().trim().toLowerCase() === CONFIRM_WORD,
  );
  /** The others by name, the first few of them when they are many. */
  protected readonly others = computed(() =>
    namesOf((this.preview()?.others ?? []).map((o) => o.name)),
  );
  /** Who of them is on the board now ("Alice and Bo are"); empty when nobody is. */
  protected readonly onBoard = computed(() => {
    const here = (this.preview()?.others ?? []).filter((o) => o.onBoard).map((o) => o.name);
    return here.length ? `${namesOf(here)} ${here.length === 1 ? 'is' : 'are'}` : '';
  });
  /** When the next planned session starts, in the viewer's own time; empty for none. */
  protected readonly nextSession = computed(() => {
    const next = this.preview()?.nextSession;
    if (!next) {
      return '';
    }
    const at = new Date(next);
    return `${dayName(at, this.zone, new Date())}, ${clockTime(at, this.zone)}`;
  });

  protected readonly valueOf = valueOf;
  private readonly zone = inject(VIEWER_CLOCK).zone;
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly cancelButton = viewChild.required<ElementRef<HTMLButtonElement>>('cancel');

  constructor() {
    // Where the viewer goes on from once the preview is there: the word to type, else Cancel, so that a stray Enter
    // deletes nothing.
    afterRenderEffect(() => {
      if (this.preview()) {
        (this.field() ?? this.cancelButton()).nativeElement.focus();
      }
    });
  }
}

/** The names as a sentence lists them, the ones past the first few as a number. */
function namesOf(names: readonly string[]): string {
  return names.length > MOST_NAMES
    ? listed([...names.slice(0, MOST_NAMES), `${names.length - MOST_NAMES} more`])
    : listed(names);
}
