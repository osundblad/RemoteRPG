/**
 * Planned sessions' times as people read them: in their own clock (the browser's time zone, on a 24-hour clock as
 * everywhere in the app) with English words ("Today, 19:00", "Fri 20 Dec, 19:00"), the campaign's clock beside it when it differs ("18:00 your time
 * (19:00 Stockholm)"), and the wall-clock arithmetic the plan dialog needs (a date and time in the campaign's zone as
 * an instant, the next session a week or the last gap on), done through Intl rather than fixed offsets, so a change to
 * or from summer time between two sessions keeps them at the same hour.
 */

import { InjectionToken } from '@angular/core';
import { twoDigits } from './words';

/** The viewer's clock: their time zone. */
export interface ViewerClock {
  zone: string;
}

/** A moment as a clock on the wall shows it in some time zone. */
export interface WallTime {
  year: number;
  /** 1–12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * The formatters made, by their shape and zone: making one for a zone is slow (tens of microseconds), and a log of
 * 200 rolls asks for several a line each time it is drawn. As many as the zones the browser knows, at most, for each
 * shape: one that names no zone throws before it is kept.
 */
const formats = new Map<string, Intl.DateTimeFormat>();

/** The formatter of a shape for a zone, made once: {@code options} must be the same for the same shape. */
export function zoneFormat(
  shape: string,
  zone: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${shape}|${zone}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone });
    formats.set(key, format);
  }
  return format;
}

/** The browser's time zone, as an IANA name. */
export function browserZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** The browser's clock, which the specs set to one of their own. */
export const VIEWER_CLOCK = new InjectionToken<ViewerClock>('viewer clock', {
  providedIn: 'root',
  factory: () => ({ zone: browserZone() }),
});

/** Whether the name is a time zone the browser knows. */
export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The zone's place, for a person to read: "Stockholm" for Europe/Stockholm, "Buenos Aires" for its long name. */
export function zonePlace(zone: string): string {
  const place = zone.split('/').pop() ?? zone;
  return place.replace(/_/g, ' ');
}

/** The moment as a clock in the zone shows it. */
export function wallTime(at: Date, zone: string): WallTime {
  const format = zoneFormat('wall', zone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(
    format.formatToParts(at).map((part) => [part.type, part.value]),
  ) as Record<string, string>;
  return {
    year: Number(parts['year']),
    month: Number(parts['month']),
    day: Number(parts['day']),
    hour: Number(parts['hour']) % 24,
    minute: Number(parts['minute']),
  };
}

/** The wall time as if it were UTC, in milliseconds: for comparing and shifting wall times. */
function asUtc(wall: WallTime): number {
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
}

/**
 * The moment a clock in the zone shows the wall time. A time a change to summer time skips is moved on by the gap (as
 * clocks are), and one a change back shows twice is the first of the two.
 */
export function instantOf(wall: WallTime, zone: string): Date {
  const target = asUtc(wall);
  // The zone's offset at a guess, then at the moment that gives, which settles it either side of a change.
  let at = target;
  for (let i = 0; i < 2; i++) {
    at = target - (asUtc(wallTime(new Date(at), zone)) - at);
  }
  // A time shown twice (as summer time ends) is found as the second: the first is an hour before.
  const earlier = at - 60 * MINUTE_MS;
  if (asUtc(wallTime(new Date(earlier), zone)) === target) {
    return new Date(earlier);
  }
  return new Date(at);
}

/** The wall time's date as an input of type date takes it: 2026-12-20. */
export function dateValue(wall: WallTime): string {
  return `${wall.year}-${twoDigits(wall.month)}-${twoDigits(wall.day)}`;
}

/** The wall time's time as an input of type time takes it: 19:00. */
export function timeValue(wall: WallTime): string {
  return `${twoDigits(wall.hour)}:${twoDigits(wall.minute)}`;
}

/** The wall time of a date input's and a time input's values; null when either is not a whole one. */
export function wallOf(date: string, time: string): WallTime | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})/.exec(time);
  if (!d || !t) {
    return null;
  }
  return {
    year: Number(d[1]),
    month: Number(d[2]),
    day: Number(d[3]),
    hour: Number(t[1]),
    minute: Number(t[2]),
  };
}

/** The wall time some days on, at the same hour. */
function daysOn(wall: WallTime, days: number): WallTime {
  const moved = new Date(asUtc(wall) + days * DAY_MS);
  return {
    year: moved.getUTCFullYear(),
    month: moved.getUTCMonth() + 1,
    day: moved.getUTCDate(),
    hour: wall.hour,
    minute: wall.minute,
  };
}

/** Days from one wall date to another, the hour left out. */
function daysBetween(from: WallTime, to: WallTime): number {
  const day = (w: WallTime) => Date.UTC(w.year, w.month - 1, w.day);
  return Math.round((day(to) - day(from)) / DAY_MS);
}

/** The hour a session is suggested at when there was none before. */
const FIRST_HOUR = 19;

/**
 * When to suggest the next session: the last one's weekday and time a week on, or the gap between the last two when
 * that was from one day to four weeks, again until it is ahead; with none before, a week from today at 19:00. In the
 * campaign's clock, so it stays at the same hour across summer time.
 */
export function suggestedStart(previousSlots: readonly string[], zone: string, now: Date): Date {
  const today = wallTime(now, zone);
  if (!previousSlots.length) {
    return instantOf(daysOn({ ...today, hour: FIRST_HOUR, minute: 0 }, 7), zone);
  }
  const last = wallTime(new Date(previousSlots[0]), zone);
  const before = previousSlots[1] ? wallTime(new Date(previousSlots[1]), zone) : null;
  const gap = before ? daysBetween(before, last) : 7;
  const step = gap >= 1 && gap <= 28 ? gap : 7;
  let next = daysOn(last, step);
  while (instantOf(next, zone).getTime() <= now.getTime()) {
    next = daysOn(next, step);
  }
  return instantOf(next, zone);
}

/**
 * The clock time of the moment in the zone: "19:00", on a 24-hour clock as the app writes every time. Not the
 * browser's hour cycle: that follows its language, not where its user lives, so an English (US) browser in Sweden
 * would show "7:00 pm".
 */
export function clockTime(at: Date, zone: string): string {
  return zoneFormat('clock', zone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    at,
  );
}

/** The day of the moment in the zone: "Fri 20 Dec", with its year when that is not this one's. */
export function dayName(at: Date, zone: string, now: Date): string {
  const sameYear = wallTime(at, zone).year === wallTime(now, zone).year;
  return zoneFormat(sameYear ? 'day' : 'day of a year', zone, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
    .format(at)
    .replace(',', '');
}

/** The day of the moment in the viewer's clock, as a word when it is today or tomorrow. */
export function dayWord(at: Date, zone: string, now: Date): string {
  const days = daysBetween(wallTime(now, zone), wallTime(at, zone));
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : dayName(at, zone, now);
}

/** A session's start and length, as the server sends them. */
export interface SessionTime {
  startsAt: string;
  minutes: number;
}

/** The moment the session ends. */
export function endOf(session: SessionTime): Date {
  return new Date(new Date(session.startsAt).getTime() + session.minutes * MINUTE_MS);
}

/**
 * When the session is, in the viewer's clock: "Today, 19:00", "Fri 20 Dec, 19:00", or "On now, until 22:00" while it is
 * under way; with the campaign's clock beside it when that shows another time: "Fri 20 Dec, 18:00 your time (19:00
 * Stockholm)", and its day too when that differs.
 */
export function sessionWhen(
  session: SessionTime,
  now: Date,
  viewerZone: string,
  campaignZone: string | null,
): string {
  const start = new Date(session.startsAt);
  const end = endOf(session);
  if (start.getTime() <= now.getTime() && now.getTime() < end.getTime()) {
    return `On now, until ${clockTime(end, viewerZone)}`;
  }
  const mine = `${dayWord(start, viewerZone, now)}, ${clockTime(start, viewerZone)}`;
  if (!campaignZone || campaignZone === viewerZone || !isZone(campaignZone)) {
    return mine;
  }
  const viewerWall = wallTime(start, viewerZone);
  const campaignWall = wallTime(start, campaignZone);
  if (asUtc(viewerWall) === asUtc(campaignWall)) {
    return mine;
  }
  const theirDay =
    daysBetween(viewerWall, campaignWall) === 0 ? '' : `${dayName(start, campaignZone, now)}, `;
  return `${mine} your time (${theirDay}${clockTime(start, campaignZone)} ${zonePlace(campaignZone)})`;
}

/** The session's day and hours in the zone: "Fri 20 Dec, 19:00–22:00", or "… 19:00–01:00 next day". */
export function sessionSpan(session: SessionTime, zone: string, now: Date): string {
  const start = new Date(session.startsAt);
  const end = endOf(session);
  const days = daysBetween(wallTime(start, zone), wallTime(end, zone));
  const next = days === 1 ? ' next day' : days > 1 ? ` ${dayName(end, zone, now)}` : '';
  return `${dayName(start, zone, now)}, ${clockTime(start, zone)}–${clockTime(end, zone)}${next}`;
}

/** A length in minutes for a person: "3 hours", "1½ hours", "30 minutes". */
export function lengthWords(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} minutes`;
  }
  const hours = Math.floor(minutes / 60);
  const half = minutes % 60 === 30 ? '½' : '';
  const rest = minutes % 60 && !half ? ` ${minutes % 60} min` : '';
  return hours === 1 && !half && !rest ? '1 hour' : `${hours}${half} hours${rest}`;
}

/** When something happened, for a person: "today at 14:20", "yesterday at 14:20", "on Fri 20 Dec at 14:20". */
export function happenedWhen(at: Date, now: Date, zone: string): string {
  const days = daysBetween(wallTime(at, zone), wallTime(now, zone));
  const day = days === 0 ? 'today' : days === 1 ? 'yesterday' : `on ${dayName(at, zone, now)}`;
  return `${day} at ${clockTime(at, zone)}`;
}
