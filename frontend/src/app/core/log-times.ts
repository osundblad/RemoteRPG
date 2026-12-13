import { clockTime, dayName, wallTime } from './session-times';

/** Nothing rolled for longer than this parts two sessions: a divider in the dice log, a new one in Past sessions. */
export const SESSION_GAP_MS = 4 * 60 * 60 * 1000;

/** Whether the moment is on the same day as {@code now} on the zone's clock. */
export function isToday(at: Date, now: Date, zone: string): boolean {
  const a = wallTime(at, zone);
  const b = wallTime(now, zone);
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/** The day of a moment for a person: "Today", or "Sun 20 Dec" (with its year when that is not this one's). */
export function dayOrToday(at: Date, now: Date, zone: string): string {
  return isToday(at, now, zone) ? 'Today' : dayName(at, zone, now);
}

/** When a session (or a divider in the dice log) starts: "Today, 19:02" or "Sun 20 Dec, 19:02". */
export function startedWhen(at: Date, now: Date, zone: string): string {
  return `${dayOrToday(at, now, zone)}, ${clockTime(at, zone)}`;
}

/** A clock time to the second on a 24-hour clock: "19:02:31". */
export function secondsTime(at: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(at);
}

/** When a roll was made, to the second, with its day when that was not today: "19:02:31", "Sun 20 Dec, 19:02:31". */
export function rolledWhen(at: Date, now: Date, zone: string): string {
  const time = secondsTime(at, zone);
  return isToday(at, now, zone) ? time : `${dayName(at, zone, now)}, ${time}`;
}

/**
 * The dividers of a log, oldest first, by the id of the entry each comes before: one after every gap of more than
 * {@link SESSION_GAP_MS}, and one before the first entry when that was not today (so a log that holds an earlier
 * session says when it was). Never one at midnight alone.
 */
export function logDividers(
  entries: readonly { id: string; at: string }[],
  now: Date,
  zone: string,
): ReadonlyMap<string, string> {
  const dividers = new Map<string, string>();
  let before: number | null = null;
  for (const entry of entries) {
    const at = new Date(entry.at);
    const time = at.getTime();
    const first = before === null;
    if (first ? !isToday(at, now, zone) : time - before! > SESSION_GAP_MS) {
      dividers.set(entry.id, startedWhen(at, now, zone));
    }
    before = time;
  }
  return dividers;
}
