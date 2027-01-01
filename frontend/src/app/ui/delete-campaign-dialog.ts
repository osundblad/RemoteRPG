import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { daysText, LimitsService } from '../core/limits';
import { CampaignDeletionPreview } from '../core/models';
import { clockTime, dayName, VIEWER_CLOCK } from '../core/session-times';
import { listed } from '../core/words';
import { Modal, ModalActions } from './modal';

/** The most people named one by one; the rest are counted. */
const MOST_NAMES = 5;

/**
 * Asks to confirm deleting a campaign, from its row on the home page or on the admins' page: says that it goes to the
 * trash and can be restored, who else can't open it meanwhile and who is on its board now, and the planned session that
 * is off. As it can be undone, the button is all it takes ({@link DeleteForGoodDialog} asks for more). The parent loads
 * the preview (null while it loads) and does the deleting.
 */
@Component({
  selector: 'app-delete-campaign-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal
      [heading]="'Delete ' + (preview()?.name ?? name()) + '?'"
      width="32rem"
      (canceled)="canceled.emit()"
    >
      @if (preview(); as p) {
        <p>
          It goes to the trash for {{ trashTime() }}, where {{ asAdmin() ? 'an admin' : 'you' }} can
          restore it with everything in it. After that it is deleted for good.
        </p>
        @if (asAdmin()) {
          <p class="as-admin">Unless it is your own, its owner can't restore it.</p>
        }
        @if (current()) {
          <p class="current">You are in this campaign now, and go back to the home page.</p>
        }
        @if (p.others.length || nextSession()) {
          <ul>
            @if (p.others.length) {
              <li class="others">
                {{ p.others.length === 1 ? '1 other person is' : p.others.length + ' others are' }}
                in it, and can't open it meanwhile: {{ others() }}.
                @if (onBoard(); as here) {
                  <strong>{{ here }} on the board now.</strong>
                }
              </li>
            }
            @if (nextSession(); as when) {
              <li class="session">
                The next session, {{ when }}, is off unless
                {{ asAdmin() ? 'the campaign is restored' : 'you restore the campaign' }}. The
                players are not told.
              </li>
            }
          </ul>
        }
        @if (canHandOver() && p.others.length) {
          <p class="hint hand-over">
            To let the group play on, offer the campaign to another GM instead (<strong
              >Offer campaign...</strong
            >
            under <strong>People</strong>).
          </p>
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
          <button type="button" class="danger" [disabled]="busy()" (click)="confirmed.emit()">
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
  `,
})
export class DeleteCampaignDialog {
  /** The campaign's name, for the heading until the preview has it. */
  readonly name = input.required<string>();
  /** What deleting takes with it; null while it loads. */
  readonly preview = input.required<CampaignDeletionPreview | null>();
  /** Whether an admin deletes it on the admins' page, whose own it may not be. */
  readonly asAdmin = input(false);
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

  private readonly trashDays = inject(LimitsService).trashDays;
  /** How long it can be restored: "30 days". */
  protected readonly trashTime = computed(() => daysText(this.trashDays().campaignTrashDays));
  private readonly zone = inject(VIEWER_CLOCK).zone;
  private readonly cancelButton = viewChild.required<ElementRef<HTMLButtonElement>>('cancel');

  constructor() {
    // Cancel once the preview is there, so that a stray Enter deletes nothing.
    afterRenderEffect(() => {
      if (this.preview()) {
        this.cancelButton().nativeElement.focus();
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
