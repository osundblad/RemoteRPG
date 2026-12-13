import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { schedule, SCHEDULE_NOW, STOCKHOLM_CLOCK } from '../../testing/schedule';
import { SessionInfo } from '../core/models';
import { ScheduleApiService } from '../core/schedule-api.service';
import { VIEWER_CLOCK } from '../core/session-times';
import { BoardSchedule } from './board-schedule';

describe('BoardSchedule', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SCHEDULE_NOW);
  });
  afterEach(() => vi.useRealTimers());

  async function create(me: Partial<SessionInfo>, api: Record<string, unknown>) {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          me: signal({ sessionId: 's1', sessionName: 'Kryptan', displayName: 'Gwen', ...me }),
          scheduleChanged: signal(0),
        }),
        { provide: ScheduleApiService, useValue: api },
        { provide: VIEWER_CLOCK, useValue: STOCKHOLM_CLOCK },
      ],
    });
    const fixture = TestBed.createComponent(BoardSchedule);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it("loads the game's sessions as the board's login when the People box opens", async () => {
    const load = vi.fn((_: string) => of(schedule({ gm: true })));
    const root = await create({ participantId: 'p1', role: 'GM' }, { schedule: load });

    expect(load).toHaveBeenCalledWith('p1');
    expect(root.querySelector('.next')?.textContent).toContain('Fri 18 Dec, 19:00');
    expect(root.querySelector('.next button')?.textContent?.trim()).toBe('Change');
  });

  it('lets a GM on the board as a player plan nothing', async () => {
    const root = await create(
      { participantId: 'p1', role: 'GM', asPlayer: true },
      { schedule: () => of(schedule({ gm: true })) },
    );

    expect(root.querySelector('.next button')).toBeNull();
  });

  it('shows nothing until the sessions are loaded', async () => {
    const root = await create({ participantId: 'p1' }, { schedule: () => of() });

    expect(root.querySelector('app-session-schedule')).toBeNull();
  });
});
