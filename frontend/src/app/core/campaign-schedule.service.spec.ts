import { signal, WritableSignal } from '@angular/core';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { setupHttp } from '../../testing/http';
import { schedule } from '../../testing/schedule';
import { CampaignSchedule } from './campaign-schedule.service';
import { SessionInfo } from './models';

describe('CampaignSchedule', () => {
  let me: WritableSignal<SessionInfo | null>;
  let scheduleChanged: WritableSignal<number>;
  const url = '/api/me/logins/p1/schedule';

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  const setup = () => {
    me = signal({ sessionId: 's1', participantId: 'p1' } as SessionInfo);
    scheduleChanged = signal(0);
    TestBed.configureTestingModule({ providers: provideBoardStore({ me, scheduleChanged }) });
    return setupHttp(CampaignSchedule);
  };

  it("loads the game's sessions as the board's login, and knows them only in that game", async () => {
    const { api, http } = setup();
    expect(api.schedule()).toBeNull();

    const loading = api.load();
    http.expectOne({ method: 'GET', url }).flush(schedule());
    await loading;

    expect(api.schedule()?.sessions).toHaveLength(1);
    me.set({ sessionId: 's2', participantId: 'p2' } as SessionInfo);
    expect(api.schedule()).toBeNull();
  });

  it('loads them again when the server says they changed, once they were loaded', async () => {
    const { api, http } = setup();
    scheduleChanged.set(1);
    TestBed.tick();
    http.expectNone(url);

    const loading = api.load();
    http.expectOne(url).flush(schedule());
    await loading;
    scheduleChanged.set(2);
    TestBed.tick();

    http.expectOne(url).flush(schedule({ sessions: [] }));
    await Promise.resolve();
    expect(api.schedule()?.sessions).toEqual([]);
  });

  it('keeps a change made here, and drops an answer for a login the board has left', async () => {
    const { api, http } = setup();
    api.set(schedule({ timeZone: 'Europe/London' }));
    expect(api.schedule()?.timeZone).toBe('Europe/London');

    const loading = api.load();
    me.set({ sessionId: 's2', participantId: 'p2' } as SessionInfo);
    http.expectOne(url).flush(schedule());
    await loading;

    expect(api.schedule()).toBeNull();
  });

  it('loads nothing off the board', async () => {
    const { api } = setup();
    me.set(null);

    expect(await api.load()).toBeNull();
    api.set(schedule());
    expect(api.schedule()).toBeNull();
  });
});
