import { durationText, MINUTE, parseDuration } from './game-time';
import { GameTime } from './models';
import { leaveOutUnknown } from './left-out';
import { MAX_REST_NAME } from './models/resources';
import { isRecord, shown } from './plain-values';

/** How long a round, a turn outside fights and each rest take: what a game system's settings file says of the time. */
export interface TimeLengths {
  /** In seconds. */
  roundSeconds: number;
  /** In minutes; null when turns do not move the time. */
  turnMinutes: number | null;
  /** In minutes, by the rest's name. */
  restMinutes: Record<string, number>;
}

/** A round of 10 seconds, turns and rests that take no time. */
export const DEFAULT_TIME_LENGTHS: TimeLengths = {
  roundSeconds: 10,
  turnMinutes: null,
  restMinutes: {},
};

const TIME_KEYS = ['round', 'turn', 'rests'];
/** The longest a round (seconds), a turn and a rest (minutes) may take, as the server takes them. */
const MAX_ROUND_SECONDS = 600;
const MAX_TURN_MINUTES = 1440;
const MAX_REST_MINUTES = 43_200;
/** The most rests that may have a length, as on the server. */
const MAX_REST_LENGTHS = 20;

/**
 * The time's lengths as a settings file writes them, or null when they are the defaults: "round: 6 seconds", "turn: 10
 * minutes", and each rest's length by its name ("Long rest: 8 hours"). Whether the time is kept, what it is now and
 * whether the players see it belong to the campaign, not to its game system, and are not written.
 */
export function timeEntry(time: GameTime | null | undefined): Record<string, unknown> | null {
  if (!time) {
    return null;
  }
  const rests = Object.entries(time.restMinutes ?? {});
  if (
    time.roundSeconds === DEFAULT_TIME_LENGTHS.roundSeconds &&
    !time.turnMinutes &&
    !rests.length
  ) {
    return null;
  }
  return {
    round: durationText(time.roundSeconds),
    ...(time.turnMinutes ? { turn: durationText(time.turnMinutes * MINUTE) } : {}),
    ...(rests.length
      ? {
          rests: Object.fromEntries(
            rests.map(([name, minutes]) => [name, durationText(minutes * MINUTE)]),
          ),
        }
      : {}),
  };
}

/**
 * The time's lengths of a settings file: each a while as the time menu takes it ("6 seconds", "1 h", "8 hours", "15
 * min"). One that is no while, or longer than the server allows (a round 10 minutes, a turn a day, a rest 30 days),
 * is left out; a round of whole seconds, a turn and the rests of whole minutes. So is a rest whose name is too long,
 * and one past the most there may be: the server would refuse them all for it, with part of the file saved already.
 */
export function readTime(value: unknown, ignored: string[]): TimeLengths {
  if (value === undefined || value === null) {
    return DEFAULT_TIME_LENGTHS;
  }
  if (!isRecord(value)) {
    ignored.push('time');
    return DEFAULT_TIME_LENGTHS;
  }
  leaveOutUnknown(ignored, value, TIME_KEYS, 'time');
  const round = lengthOf(value['round'], 1, 1, MAX_ROUND_SECONDS);
  if (value['round'] !== undefined && round === null) {
    ignored.push(`time round ${shown(value['round'])}`);
  }
  const turn = lengthOf(value['turn'], MINUTE, 1, MAX_TURN_MINUTES);
  if (value['turn'] !== undefined && value['turn'] !== null && turn === null) {
    ignored.push(`time turn ${shown(value['turn'])}`);
  }
  const restMinutes: Record<string, number> = {};
  const rests = value['rests'];
  if (isRecord(rests)) {
    for (const [written, length] of Object.entries(rests)) {
      const name = written.trim();
      const minutes = lengthOf(length, MINUTE, 1, MAX_REST_MINUTES);
      if (name.length > MAX_REST_NAME) {
        ignored.push(
          `time rest ${name.slice(0, MAX_REST_NAME)}... (at most ${MAX_REST_NAME} characters)`,
        );
      } else if (minutes === null || !name) {
        ignored.push(`time rest ${name} ${shown(length)}`);
      } else if (
        !Object.hasOwn(restMinutes, name) &&
        Object.keys(restMinutes).length >= MAX_REST_LENGTHS
      ) {
        ignored.push(`time rest ${name} (at most ${MAX_REST_LENGTHS} rests)`);
      } else {
        restMinutes[name] = minutes;
      }
    }
  } else if (rests !== undefined && rests !== null) {
    ignored.push('time rests');
  }
  return {
    roundSeconds: round ?? DEFAULT_TIME_LENGTHS.roundSeconds,
    turnMinutes: turn,
    restMinutes,
  };
}

/**
 * A while of a file in whole units of {@code unit} seconds, from min to max; null for anything else. A bare number
 * counts seconds for the round and minutes for the rest.
 */
function lengthOf(value: unknown, unit: number, min: number, max: number): number | null {
  const seconds =
    typeof value === 'number'
      ? value * (unit === 1 ? 1 : MINUTE)
      : typeof value === 'string'
        ? parseDuration(value)
        : null;
  if (seconds === null || seconds % unit !== 0) {
    return null;
  }
  const count = seconds / unit;
  return count >= min && count <= max ? count : null;
}
