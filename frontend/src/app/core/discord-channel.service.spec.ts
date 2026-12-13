import { signal, WritableSignal } from '@angular/core';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { discordSettings } from '../../testing/discord';
import { setupHttp } from '../../testing/http';
import { DiscordChannel } from './discord-channel.service';
import { SessionInfo } from './models';

describe('DiscordChannel', () => {
  let me: WritableSignal<SessionInfo | null>;
  let discordChanged: WritableSignal<number>;
  const url = '/api/sessions/s1/discord';

  beforeEach(() => localStorage.clear());
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  const setup = () => {
    me = signal({ sessionId: 's1' } as SessionInfo);
    discordChanged = signal(0);
    TestBed.configureTestingModule({
      providers: provideBoardStore({
        me,
        discordChanged,
        requireSessionId: () => me()!.sessionId,
      }),
    });
    return setupHttp(DiscordChannel);
  };

  it("loads the campaign's channel, and knows it only in that campaign", async () => {
    const { api, http } = setup();
    expect(api.settings()).toBeNull();

    const loading = api.load();
    http.expectOne({ method: 'GET', url }).flush(discordSettings());
    await loading;

    expect(api.settings()?.webhookName).toBe('Haunted Keep hook');
    me.set({ sessionId: 's2' } as SessionInfo);
    expect(api.settings()).toBeNull();
  });

  it('connects, saves what is posted and disconnects', async () => {
    const { api, http } = setup();

    const connecting = api.connect('https://discord.com/api/webhooks/1/abc');
    const put = http.expectOne({ method: 'PUT', url });
    expect(put.request.body).toEqual({ link: 'https://discord.com/api/webhooks/1/abc' });
    put.flush(discordSettings());
    expect((await connecting).connected).toBe(true);

    const saving = api.saveOptions({ handouts: false, turnPings: true, reminders: 'BOTH' });
    const options = http.expectOne({ method: 'PUT', url: `${url}/options` });
    expect(options.request.body).toEqual({ handouts: false, turnPings: true, reminders: 'BOTH' });
    options.flush(
      discordSettings({ options: { handouts: false, turnPings: true, reminders: 'BOTH' } }),
    );
    await saving;
    expect(api.settings()?.options.handouts).toBe(false);

    const disconnecting = api.disconnect();
    http.expectOne({ method: 'DELETE', url }).flush(discordSettings({ connected: false }));
    await disconnecting;
    expect(api.settings()?.connected).toBe(false);
  });

  it('tests the channel, keeping how it is after', async () => {
    const { api, http } = setup();

    const testing = api.test();
    http.expectOne({ method: 'POST', url: `${url}/test` }).flush({
      posted: true,
      why: null,
      settings: discordSettings({ lastPostedAt: '2026-12-11T20:14:00Z' }),
    });

    expect((await testing).posted).toBe(true);
    expect(api.settings()?.lastPostedAt).toBe('2026-12-11T20:14:00Z');
    expect(api.announcedAt()).toBeNull();
  });

  it("remembers announcing the session's start once it was posted", async () => {
    const { api, http } = setup();

    const refused = api.announce();
    http
      .expectOne({ method: 'POST', url: `${url}/announce` })
      .flush({ posted: false, why: 'No answer', settings: discordSettings() });
    await refused;
    expect(api.announcedAt()).toBeNull();

    const announcing = api.announce();
    http
      .expectOne({ method: 'POST', url: `${url}/announce` })
      .flush({ posted: true, why: null, settings: discordSettings() });
    await announcing;
    expect(api.announcedAt()).toBeGreaterThan(Date.now() - 1000);
    me.set({ sessionId: 's2' } as SessionInfo);
    expect(api.announcedAt()).toBeNull();
  });

  it('loads it again when the server says it changed, once it has been loaded', async () => {
    const { api, http } = setup();
    discordChanged.set(1);
    TestBed.tick();
    http.expectNone(url);

    const loading = api.load();
    http.expectOne(url).flush(discordSettings());
    await loading;
    discordChanged.set(2);
    TestBed.tick();

    http.expectOne(url).flush(discordSettings({ stoppedAt: '2026-12-11T20:30:00Z' }));
    await Promise.resolve();
    expect(api.settings()?.stoppedAt).toBe('2026-12-11T20:30:00Z');
  });

  it('tells the GM posting stopped until they dismiss it, once for each stop', async () => {
    const { api, http } = setup();
    const load = async (stoppedAt: string | null) => {
      const loading = api.load();
      http.expectOne(url).flush(discordSettings({ stoppedAt }));
      await loading;
    };
    await load(null);
    expect(api.stoppedNotice()).toBe(false);

    await load('2026-12-11T20:30:00Z');
    expect(api.stoppedNotice()).toBe(true);
    api.dismissStopped();
    expect(api.stoppedNotice()).toBe(false);
    await load('2026-12-11T20:30:00Z');
    expect(api.stoppedNotice()).toBe(false);

    await load('2026-12-12T18:00:00Z');
    expect(api.stoppedNotice()).toBe(true);
  });
});
