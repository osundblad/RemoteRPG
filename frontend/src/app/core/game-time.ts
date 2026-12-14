import { GameTime, Light } from './models';

/** Seconds in a day, an hour and a minute. */
export const DAY = 86_400;
export const HOUR = 3_600;
export const MINUTE = 60;
/** Day 1 at 08:00, where kept time starts unless the GM says otherwise. */
export const DEFAULT_START = 8 * HOUR;
/** The latest time there is: the end of Day 100 000. */
export const MAX_TIME = 100_000 * DAY - 1;
/** A light shows that it is burning down in its last ten minutes. */
export const LIGHT_LOW = 10 * MINUTE;

/** A campaign's time while it does not keep one, as an older server sends it (without one). */
export const NO_TIME: GameTime = {
  kept: false,
  now: null,
  playersSee: true,
  roundSeconds: 10,
  turnMinutes: null,
  restMinutes: {},
};

/** The time is kept and has a value: it shows, moves on, and lights burn down. */
export function timeRunning(time: GameTime | null | undefined): time is GameTime & { now: number } {
  return !!time && time.kept && time.now !== null;
}

/** A time as the board shows it: "Day 3 · 14:20". */
export function dayTimeText(seconds: number): string {
  const day = Math.floor(seconds / DAY) + 1;
  const ofDay = seconds - (day - 1) * DAY;
  const hours = Math.floor(ofDay / HOUR);
  const minutes = Math.floor((ofDay % HOUR) / MINUTE);
  return `Day ${day} · ${pad(hours)}:${pad(minutes)}`;
}

/** The day a time is on (1 for Day 1) and its time of day in minutes. */
export function dayAndMinute(seconds: number): { day: number; minute: number } {
  const day = Math.floor(seconds / DAY) + 1;
  return { day, minute: Math.floor((seconds - (day - 1) * DAY) / MINUTE) };
}

/** The time of a day (1 for Day 1) at a minute of it. */
export function timeOf(day: number, minute: number): number {
  return (day - 1) * DAY + minute * MINUTE;
}

/** Night is from 18:00 to 06:00: the board shows a moon then, a sun by day. */
export function isNight(seconds: number): boolean {
  const hour = Math.floor((seconds % DAY) / HOUR);
  return hour < 6 || hour >= 18;
}

/** The next 06:00 after a time: the same day's before dawn, else the next day's. */
export function nextMorning(seconds: number): number {
  const dawn = Math.floor(seconds / DAY) * DAY + 6 * HOUR;
  return dawn > seconds ? dawn : dawn + DAY;
}

/** How long a while is, in words: "1 hour 30 minutes", "8 hours", "6 seconds"; a negative one starts with a minus. */
export function durationText(seconds: number): string {
  if (seconds < 0) {
    return `-${durationText(-seconds)}`;
  }
  const parts: string[] = [];
  let rest = Math.round(seconds);
  for (const [size, unit] of [
    [DAY, 'day'],
    [HOUR, 'hour'],
    [MINUTE, 'minute'],
    [1, 'second'],
  ] as const) {
    const count = Math.floor(rest / size);
    rest -= count * size;
    if (count > 0 && (unit !== 'second' || parts.length === 0)) {
      parts.push(`${count} ${unit}${count === 1 ? '' : 's'}`);
    }
  }
  return parts.length === 0 ? '0 minutes' : parts.join(' ');
}

/** What the players are told of a jump of the time: "8 hours pass. It is now Day 4 · 06:00." */
export function passedText(seconds: number, now: number): string {
  const text = durationText(seconds);
  const one = /^1 [a-z]+$/.test(text);
  return `${text} ${one ? 'passes' : 'pass'}. It is now ${dayTimeText(now)}.`;
}

const UNITS: Record<string, number> = {
  d: DAY,
  day: DAY,
  days: DAY,
  h: HOUR,
  hr: HOUR,
  hrs: HOUR,
  hour: HOUR,
  hours: HOUR,
  m: MINUTE,
  min: MINUTE,
  mins: MINUTE,
  minute: MINUTE,
  minutes: MINUTE,
  s: 1,
  sec: 1,
  secs: 1,
  second: 1,
  seconds: 1,
};

/**
 * A while typed as the time menu takes it, in seconds: "2h 30m", "-15m", "1 day", "1h30" (minutes after hours), or a
 * plain number of minutes; null for anything else, or nothing.
 */
export function parseDuration(text: string): number | null {
  const trimmed = text.trim().toLowerCase();
  const sign = trimmed.startsWith('-') ? -1 : 1;
  const body = trimmed.replace(/^[-+]\s*/, '');
  if (body === '') {
    return null;
  }
  if (/^\d+$/.test(body)) {
    return sign * Number(body) * MINUTE;
  }
  const part = /(\d+(?:\.\d+)?)\s*([a-z]*)\s*/y;
  let total = 0;
  let last = 0;
  let at = 0;
  while (at < body.length) {
    part.lastIndex = at;
    const match = part.exec(body);
    if (!match) {
      return null;
    }
    // a number without a unit after one with a unit counts in the next smaller one ("1h30" is 1 h 30 min)
    const size =
      match[2] === '' ? (last === HOUR ? MINUTE : last === DAY ? HOUR : 0) : UNITS[match[2]];
    if (!size) {
      return null;
    }
    total += Number(match[1]) * size;
    last = size;
    at = part.lastIndex;
  }
  return sign * Math.round(total);
}

/** A time of day typed as 14:20 (or 9:05), in minutes from midnight; null for anything else. */
export function parseClock(text: string): number | null {
  const match = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(text);
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

/** How long a rest takes while the time is kept, in seconds, found by its name in any case; 0 without a length. */
export function restSeconds(time: GameTime | null | undefined, rest: string): number {
  if (!timeRunning(time)) {
    return 0;
  }
  const name = rest.trim().toLowerCase();
  const found = Object.entries(time.restMinutes ?? {}).find(
    ([n]) => n.trim().toLowerCase() === name,
  );
  return found ? found[1] * MINUTE : 0;
}

/** How long a token's light has left to burn at a time, in seconds; null when it burns for ever. */
export function lightLeft(light: Light | null | undefined, now: number | null): number | null {
  if (!light || light.burnsFor == null) {
    return null;
  }
  if (!light.lit) {
    return light.left ?? light.burnsFor;
  }
  return light.outAt == null || now === null ? null : Math.max(0, light.outAt - now);
}

/** A light burnt out: not lit, with no time left to burn. */
export function burntOut(light: Light | null | undefined): boolean {
  return !!light && !light.lit && light.burnsFor != null && light.left != null && light.left <= 0;
}

/**
 * What a token's light that burns down has left while the time is kept, as its card and tip say it after "Light: ":
 * "40 min left", "put out, 40 min left", "burnt out"; null for a light that burns for ever, or while the time is not
 * kept.
 */
export function lightState(light: Light | null | undefined, now: number | null): string | null {
  if (now === null || !light || light.burnsFor == null) {
    return null;
  }
  if (burntOut(light)) {
    return 'burnt out';
  }
  const left = lightLeft(light, now);
  if (left === null) {
    return null;
  }
  return light.lit ? lightLeftText(left) : `put out, ${lightLeftText(left)}`;
}

/** A lit light in the last ten minutes it burns, which the token shows with an amber flame. */
export function lightLow(light: Light | null | undefined, now: number | null): boolean {
  if (!light?.lit || light.burnsFor == null) {
    return false;
  }
  const left = lightLeft(light, now);
  return left !== null && left > 0 && left <= LIGHT_LOW;
}

/** How long a light has left, as its card says it: "40 min left", "2 h 10 min left", "burnt out". */
export function lightLeftText(seconds: number): string {
  if (seconds <= 0) {
    return 'burnt out';
  }
  const minutes = Math.ceil(seconds / MINUTE);
  if (minutes < 60) {
    return `${minutes} min left`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h left` : `${hours} h ${rest} min left`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
