import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { discordSettings } from '../../testing/discord';
import { ANNOUNCED_MS, DiscordChannel } from '../core/discord-channel.service';
import { DiscordPostResult, DiscordSettings } from '../core/models';
import { DiscordAnnounce } from './discord-announce';
import { NoticeService } from '../ui/notices';

/** What was told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

describe('DiscordAnnounce', () => {
  afterEach(() => vi.useRealTimers());

  function create(settings: DiscordSettings | null) {
    const announcedAt = signal<number | null>(null);
    const channel = {
      settings: signal(settings),
      announcedAt,
      announce: vi.fn(async (): Promise<DiscordPostResult> => {
        announcedAt.set(Date.now());
        return { posted: true, why: null, settings: settings! };
      }),
    };
    TestBed.configureTestingModule({ providers: [{ provide: DiscordChannel, useValue: channel }] });
    const fixture = TestBed.createComponent(DiscordAnnounce);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = () => root.querySelector('button');
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { fixture, root, channel, button, settle };
  }

  it('is there only once a channel that takes messages is connected', () => {
    expect(create(null).button()).toBeNull();
    TestBed.resetTestingModule();
    expect(create(discordSettings({ connected: false })).button()).toBeNull();
    TestBed.resetTestingModule();
    expect(create(discordSettings({ stoppedAt: '2026-12-11T20:00:00Z' })).button()).toBeNull();
    TestBed.resetTestingModule();
    expect(create(discordSettings({ available: false })).button()).toBeNull();
    TestBed.resetTestingModule();
    expect(create(discordSettings()).button()?.textContent?.trim()).toBe('Announce on Discord');
  });

  it('announces the session, then says it was posted for a while so nobody posts it twice', async () => {
    vi.useFakeTimers();
    const page = create(discordSettings());

    page.button()!.click();
    // whenStable waits on a timer, which is fake here: moving the clock lets the post finish.
    await vi.advanceTimersByTimeAsync(0);
    page.fixture.detectChanges();

    expect(page.channel.announce).toHaveBeenCalledTimes(1);
    expect(page.button()?.textContent?.trim()).toBe('Posted in Discord');
    expect(page.button()?.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(ANNOUNCED_MS + 15_000);
    page.fixture.detectChanges();
    expect(page.button()?.textContent?.trim()).toBe('Announce on Discord');
    expect(page.button()?.disabled).toBe(false);
  });

  it('says why Discord did not take it', async () => {
    const page = create(discordSettings());
    page.channel.announce.mockResolvedValueOnce({
      posted: false,
      why: "Discord didn't answer.",
      settings: discordSettings(),
    });

    page.button()!.click();
    await page.settle();

    expect(told()).toEqual(["error: Discord didn't answer."]);
    expect(page.button()?.textContent?.trim()).toBe('Announce on Discord');
  });

  it('says why the server refused it', async () => {
    const page = create(discordSettings());
    page.channel.announce.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 400, error: { message: 'No Discord channel is connected' } }),
    );

    page.button()!.click();
    await page.settle();

    expect(told()).toEqual(['error: No Discord channel is connected']);
  });
});
