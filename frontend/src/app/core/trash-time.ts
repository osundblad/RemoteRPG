import { dayName } from './session-times';

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a campaign in the trash was deleted, and how long it can be restored: "Deleted Sun 20 Dec · 27 days left". */
export function trashedWhen(
  campaign: { trashedAt: string; goneAt: string },
  zone: string,
  now: Date,
): string {
  const days = Math.ceil((Date.parse(campaign.goneAt) - now.getTime()) / DAY_MS);
  const left = days <= 0 ? 'goes any moment' : days === 1 ? '1 day left' : `${days} days left`;
  return `Deleted ${dayName(new Date(campaign.trashedAt), zone, now)} · ${left}`;
}
