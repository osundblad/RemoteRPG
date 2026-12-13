import { DiscordSettings } from '../app/core/models';

/** A campaign's Discord channel as the server tells the GM: connected, posting as the Haunted Keep's webhook. */
export function discordSettings(change: Partial<DiscordSettings> = {}): DiscordSettings {
  return {
    available: true,
    connected: true,
    webhookName: 'Haunted Keep hook',
    inThread: false,
    connectedAt: '2026-12-11T19:00:00Z',
    lastPostedAt: null,
    lastFailedAt: null,
    lastFailure: null,
    stoppedAt: null,
    options: { handouts: true, turnPings: true, reminders: 'DAY_BEFORE' },
    mentioned: ['Carol'],
    written: ['Alice'],
    ...change,
  };
}
