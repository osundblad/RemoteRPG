import { Component, inject, OnInit } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignSchedule } from '../core/campaign-schedule.service';
import { Schedule } from '../core/models';
import { SessionSchedule } from './session-schedule';

/**
 * The board's People box's planned sessions, for everybody in the game: the next one, and planning (for a GM, not one
 * on the board as a player). Loads them when the box opens; they follow every change while it is open.
 */
@Component({
  selector: 'app-board-schedule',
  imports: [SessionSchedule],
  template: `
    @if (me(); as m) {
      @if (campaign.schedule(); as schedule) {
        <section class="schedule" aria-label="Next session">
          <app-session-schedule
            [participantId]="m.participantId"
            [schedule]="schedule"
            [campaignName]="m.sessionName"
            [displayName]="m.displayName"
            [canPlan]="!m.asPlayer"
            (changed)="changed($event)"
          />
        </section>
      }
    }
  `,
  styles: `
    .schedule {
      margin-bottom: var(--space-md);
      padding-bottom: var(--space-md);
      border-bottom: 1px solid var(--border);
      font-size: var(--text-sm);
    }
  `,
})
export class BoardSchedule implements OnInit {
  private readonly store = inject(BoardStore);
  protected readonly campaign = inject(CampaignSchedule);
  protected readonly me = this.store.me;

  ngOnInit(): void {
    void this.campaign.load().catch(() => undefined);
  }

  protected changed(schedule: Schedule): void {
    this.campaign.set(schedule);
  }
}
