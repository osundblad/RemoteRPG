import { describe, expect, it } from 'vitest';
import { trashedWhen } from './trash-time';

describe('trashedWhen', () => {
  const campaign = { trashedAt: '2026-12-20T18:00:00Z', goneAt: '2027-01-19T18:00:00Z' };

  it.each([
    ['2026-12-23T12:00:00Z', 'Deleted Sun 20 Dec · 28 days left'],
    ['2027-01-18T19:00:00Z', 'Deleted Sun 20 Dec 2026 · 1 day left'],
    ['2027-01-19T18:30:00Z', 'Deleted Sun 20 Dec 2026 · goes any moment'],
  ])('says at %s when it was deleted and how long is left', (now, words) => {
    expect(trashedWhen(campaign, 'Europe/Stockholm', new Date(now))).toBe(words);
  });
});
