import { Component, computed, inject, OnInit, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../core/admin-api.service';
import { changeErrorText, errorText } from '../core/api-error';
import { daysText, LimitsService } from '../core/limits';
import { AdminTrashedCampaign } from '../core/models';
import { RejoinKeysService } from '../core/rejoin-keys.service';
import { VIEWER_CLOCK } from '../core/session-times';
import { trashedWhen } from '../core/trash-time';
import { DeleteForGoodDialog } from '../ui/delete-for-good-dialog';
import { Icon } from '../ui/icon';
import { NoticeService } from '../ui/notices';
import { BOXED_TABLE_STYLES } from './page-styles';

/**
 * The deleted campaigns of this installation that wait in the trash, whoever deleted them, on the admins' page: each
 * can be restored, or deleted for good before its time is up.
 */
@Component({
  selector: 'app-admin-trash',
  imports: [DeleteForGoodDialog, Icon],
  template: `
    <p class="lead">
      Deleted campaigns wait here for {{ trashTime() }}, then they are deleted for good. One an
      admin deleted can't be restored by its owner.
    </p>
    @if (error(); as message) {
      <p class="problem" role="alert">{{ message }}</p>
    }
    @if (campaigns(); as all) {
      @if (all.length) {
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Game Master</th>
                <th>Owner</th>
                <th>Participants</th>
                <th>Deleted</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (campaign of all; track campaign.id) {
                <tr>
                  <td>
                    <strong [title]="'Campaign id: ' + campaign.id">{{ campaign.name }}</strong>
                  </td>
                  <td>{{ campaign.gameMaster }}</td>
                  <td>{{ campaign.owner ?? 'Nobody' }}</td>
                  <td>{{ campaign.participants }}</td>
                  <td>{{ when(campaign) }}{{ campaign.byAdmin ? ' · by an admin' : '' }}</td>
                  <td>
                    <div class="actions">
                      <button
                        type="button"
                        class="small"
                        [disabled]="busy()"
                        [attr.aria-label]="'Restore ' + campaign.name"
                        (click)="restore(campaign)"
                      >
                        <app-icon name="revert" [size]="16" /> Restore
                      </button>
                      <button
                        type="button"
                        class="small"
                        [disabled]="busy()"
                        [attr.aria-label]="'Delete ' + campaign.name + ' for good'"
                        (click)="ask(campaign)"
                      >
                        <app-icon name="trash" [size]="16" /> Delete for good...
                      </button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="empty">The trash is empty.</p>
      }
    } @else if (!error()) {
      <p class="empty" role="status">Loading the trash...</p>
    }
    @if (asked(); as question) {
      <app-delete-for-good-dialog
        [name]="question.campaign.name"
        [others]="question.campaign.participants > 1"
        [busy]="busy()"
        [error]="question.error"
        (confirmed)="deleteForGood()"
        (canceled)="asked.set(null)"
      />
    }
  `,
  styles: [
    BOXED_TABLE_STYLES,
    `
      .lead,
      .empty {
        margin: 0 0 var(--space-lg);
        color: var(--muted);
      }
      .actions {
        display: flex;
        gap: var(--space-sm);
      }
      .actions button {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs);
      }
    `,
  ],
})
export class AdminTrash implements OnInit {
  private readonly adminApi = inject(AdminApiService);
  private readonly notices = inject(NoticeService);
  private readonly rejoinKeys = inject(RejoinKeysService);
  private readonly zone = inject(VIEWER_CLOCK).zone;
  private readonly trashDays = inject(LimitsService).trashDays;
  /** How long a deleted campaign can be restored: "30 days". */
  protected readonly trashTime = computed(() => daysText(this.trashDays().campaignTrashDays));

  /** A campaign was restored: the list of all campaigns has it again. */
  readonly restored = output<void>();

  /** The campaigns in the trash; null until they are read. */
  protected readonly campaigns = signal<readonly AdminTrashedCampaign[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** The campaign asked to be deleted for good, in its dialog, and why that failed; null while none is. */
  protected readonly asked = signal<{
    campaign: AdminTrashedCampaign;
    error: string | null;
  } | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.campaigns.set(await firstValueFrom(this.adminApi.trashedSessions()));
    } catch (e) {
      this.error.set(errorText(e, 'Could not load the trash.'));
    }
  }

  protected when(campaign: AdminTrashedCampaign): string {
    return trashedWhen(campaign, this.zone, new Date()).replace(/^Deleted /, '');
  }

  protected ask(campaign: AdminTrashedCampaign): void {
    this.asked.set({ campaign, error: null });
  }

  protected async restore(campaign: AdminTrashedCampaign): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.adminApi.restoreSession(campaign.id));
    } catch (e) {
      this.error.set(
        changeErrorText(e, `Could not restore ${campaign.name}.`, `${campaign.name} was restored`),
      );
      return;
    } finally {
      this.busy.set(false);
    }
    this.gone(campaign);
    this.notices.success(`Restored ${campaign.name}.`);
    this.restored.emit();
  }

  protected async deleteForGood(): Promise<void> {
    const campaign = this.asked()?.campaign;
    if (!campaign || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.adminApi.deleteSessionForGood(campaign.id));
    } catch (e) {
      this.asked.set({
        campaign,
        error: changeErrorText(e, 'Could not delete the campaign.', `${campaign.name} was deleted`),
      });
      return;
    } finally {
      this.busy.set(false);
    }
    this.asked.set(null);
    this.rejoinKeys.forgetSession(campaign.id);
    this.gone(campaign);
    this.notices.success(`Deleted ${campaign.name} for good.`);
  }

  private gone(campaign: AdminTrashedCampaign): void {
    this.campaigns.update((all) => all && all.filter((c) => c.id !== campaign.id));
  }
}
