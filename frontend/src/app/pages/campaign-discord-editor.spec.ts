import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { discordSettings } from '../../testing/discord';
import { DiscordChannel } from '../core/discord-channel.service';
import { DiscordOptions, DiscordPostResult, DiscordSettings } from '../core/models';
import { CampaignDiscordEditor } from './campaign-discord-editor';
import { NoticeService } from '../ui/notices';

/** What was told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

describe('CampaignDiscordEditor', () => {
  function create(settings: DiscordSettings | null) {
    const shown = signal<DiscordSettings | null>(null);
    const channel = {
      settings: shown,
      load: vi.fn(async () => {
        shown.set(settings);
        return settings;
      }),
      connect: vi.fn(async () => {
        shown.set(discordSettings());
        return shown()!;
      }),
      disconnect: vi.fn(async () => {
        shown.set(discordSettings({ connected: false, webhookName: null }));
        return shown()!;
      }),
      saveOptions: vi.fn(async (options: DiscordOptions) => {
        shown.set({ ...shown()!, options });
        return shown()!;
      }),
      test: vi.fn(async (): Promise<DiscordPostResult> => ({
        posted: true,
        why: null,
        settings: shown()!,
      })),
    };
    TestBed.configureTestingModule({ providers: [{ provide: DiscordChannel, useValue: channel }] });
    const fixture = TestBed.createComponent(CampaignDiscordEditor);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    const text = () => root.textContent?.replace(/\s+/g, ' ') ?? '';
    return { fixture, root, channel, shown, settle, button, text };
  }

  it('shows how to make a webhook in Discord until one is connected, and connects the link pasted', async () => {
    const page = create(discordSettings({ connected: false, webhookName: null }));
    await page.settle();
    expect(page.channel.load).toHaveBeenCalled();
    expect(
      [...page.root.querySelectorAll('.steps li')].map((li) => li.textContent?.trim()),
    ).toEqual([
      expect.stringContaining('Integrations › Webhooks › New Webhook'),
      expect.stringContaining('Copy Webhook URL'),
      expect.stringContaining('Connect'),
    ]);
    expect(page.text()).toContain("players never see it, and it isn't in campaign files");
    expect(page.button('Connect')?.disabled).toBe(true);

    const input = page.root.querySelector<HTMLInputElement>('input[name="link"]')!;
    input.value = '  https://discord.com/api/webhooks/1/abc  ';
    input.dispatchEvent(new Event('input'));
    await page.settle();
    page.button('Connect')!.click();
    await page.settle();

    expect(page.channel.connect).toHaveBeenCalledWith('https://discord.com/api/webhooks/1/abc');
    expect(page.text()).toContain('Connected: posts as Haunted Keep hook.');
    expect(page.root.querySelector('.steps')).toBeNull();
    expect(page.root.querySelector('input[name="link"]')).toBeNull();
  });

  it('says why Discord refused the link, as the server tells it', async () => {
    const page = create(discordSettings({ connected: false, webhookName: null }));
    await page.settle();
    page.channel.connect.mockRejectedValueOnce(
      new HttpErrorResponse({
        status: 400,
        error: { message: "Discord doesn't know this webhook" },
      }),
    );
    const input = page.root.querySelector<HTMLInputElement>('input[name="link"]')!;
    input.value = 'https://discord.com/api/webhooks/1/abc';
    input.dispatchEvent(new Event('input'));
    await page.settle();

    page.button('Connect')!.click();
    await page.settle();

    expect(told().join('\n')).toContain("error: Discord doesn't know this webhook");
  });

  it('tells which webhook it posts as and how posting went, and tests it', async () => {
    const page = create(
      discordSettings({
        inThread: true,
        lastPostedAt: '2026-12-11T19:14:00Z',
        lastFailedAt: '2026-12-11T19:31:00Z',
        lastFailure: "Discord didn't answer.",
      }),
    );
    await page.settle();
    expect(page.text()).toContain(
      'Connected: posts as Haunted Keep hook, in a thread of its channel.',
    );
    expect(page.root.querySelector('.posting')?.textContent?.replace(/\s+/g, ' ')).toMatch(
      /Last posted \d{2}:\d{2}\. Last try failed \d{2}:\d{2}: Discord didn't answer\./,
    );

    page.button('Send test message')!.click();
    await page.settle();

    expect(page.channel.test).toHaveBeenCalled();
    expect(told()).toEqual(['success: Posted: have a look in the channel.']);
  });

  it('leaves out a failure that a message posted after it made old, within the same second too', async () => {
    const page = create(
      discordSettings({
        lastPostedAt: '2026-12-11T19:31:00.5Z',
        lastFailedAt: '2026-12-11T19:31:00Z',
        lastFailure: "Discord didn't answer.",
      }),
    );
    await page.settle();

    expect(page.root.querySelector('.posting')?.textContent).toContain('Last posted');
    expect(page.root.querySelector('.posting')?.textContent).not.toContain('Last try failed');
  });

  it('says why a test message was not posted', async () => {
    const page = create(discordSettings());
    await page.settle();
    page.channel.test.mockResolvedValueOnce({
      posted: false,
      why: 'The channel is a forum.',
      settings: discordSettings(),
    });

    page.button('Send test message')!.click();
    await page.settle();

    expect(told()).toEqual(['error: The channel is a forum.']);
  });

  it('says only once that the webhook was deleted, when a test message finds it so', async () => {
    const page = create(discordSettings());
    await page.settle();
    const stopped = discordSettings({ stoppedAt: '2026-12-11T19:31:00Z' });
    page.channel.test.mockImplementationOnce(async () => {
      page.shown.set(stopped);
      return { posted: false, why: 'The webhook was deleted in Discord.', settings: stopped };
    });

    page.button('Send test message')!.click();
    await page.settle();

    expect(page.root.querySelectorAll('.problem')).toHaveLength(1);
    expect(told()).toEqual([]); // told in red above, as the section now is
    expect(page.root.querySelector('.problem')?.textContent).toContain(
      'Discord stopped taking messages',
    );
  });

  it('takes another link in place of the one connected, or none', async () => {
    const page = create(discordSettings());
    await page.settle();
    expect(page.root.querySelector('input[name="link"]')).toBeNull();

    page.button('Change link')!.click();
    await page.settle();
    expect(page.root.querySelector('input[name="link"]')).not.toBeNull();
    page.button('Cancel')!.click();
    await page.settle();
    expect(page.root.querySelector('input[name="link"]')).toBeNull();

    page.button('Disconnect')!.click();
    await page.settle();
    expect(page.channel.disconnect).toHaveBeenCalled();
    expect(page.root.querySelector('.steps')).not.toBeNull();
  });

  it('says Discord stopped taking messages, and shows again how to make a new webhook', async () => {
    const page = create(discordSettings({ stoppedAt: '2026-12-11T19:31:00Z' }));
    await page.settle();

    expect(page.root.querySelector('.problem')?.textContent).toContain(
      'the webhook was deleted in Discord. Make a new webhook and connect it',
    );
    expect(page.root.querySelectorAll('.steps li')).toHaveLength(3);
    expect(page.root.querySelector('input[name="link"]')).not.toBeNull();
    expect(page.button('Send test message')).toBeUndefined();
    expect(page.button('Disconnect')).not.toBeUndefined();
  });

  it('chooses what is posted, each with an example, and who is mentioned', async () => {
    const page = create(discordSettings());
    await page.settle();
    const boxes = [
      ...page.root.querySelectorAll<HTMLInputElement>('.options input[type=checkbox]'),
    ];
    expect(boxes.map((b) => b.checked)).toEqual([true, true]);
    expect([...page.root.querySelectorAll('.example')].map((e) => e.textContent?.trim())).toEqual([
      expect.stringContaining('New handout'),
      expect.stringContaining("Vasana's turn"),
      expect.stringContaining('Kryptan starts tomorrow'),
    ]);
    expect(page.root.querySelector('.mentions')?.textContent?.replace(/\s+/g, ' ')).toContain(
      'Mentioned (a ping in Discord): Carol. Alice signs in another way or is a guest',
    );

    boxes[1].checked = false;
    boxes[1].dispatchEvent(new Event('change'));
    await page.settle();

    expect(page.channel.saveOptions).toHaveBeenCalledWith({
      handouts: true,
      turnPings: false,
      reminders: 'DAY_BEFORE',
    });
  });

  it('chooses the reminders before a planned session, the day before unless told otherwise', async () => {
    const page = create(discordSettings());
    await page.settle();
    const select = page.root.querySelector<HTMLSelectElement>('select[name=reminders]')!;
    expect(select.value).toBe('DAY_BEFORE');
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual([
      'A reminder the day before',
      'A reminder two hours before',
      'Both reminders',
      'No reminder',
    ]);

    select.value = 'BOTH';
    select.dispatchEvent(new Event('change'));
    await page.settle();

    expect(page.channel.saveOptions).toHaveBeenCalledWith({
      handouts: true,
      turnPings: true,
      reminders: 'BOTH',
    });
  });

  it('shows nothing on a server without Discord', async () => {
    const page = create(discordSettings({ available: false }));
    await page.settle();

    expect(page.root.textContent?.trim()).toBe('');
  });
});
