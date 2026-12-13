import { PlannedSession, Schedule } from '../app/core/models';
import { ViewerClock } from '../app/core/session-times';

/** Sun 13 Dec 2026, 10:00 in Stockholm: "now" in the schedule specs. */
export const SCHEDULE_NOW = new Date('2026-12-13T09:00:00Z');

/** A viewer in Stockholm who reads a 24-hour clock. */
export const STOCKHOLM_CLOCK: ViewerClock = { zone: 'Europe/Stockholm', hour12: false };

/** A planned session: Fri 18 Dec 2026, 19:00–22:00 in Stockholm, planned on the 10th. */
export function plannedSession(change: Partial<PlannedSession> = {}): PlannedSession {
  return {
    id: 'ps1',
    startsAt: '2026-12-18T18:00:00Z',
    minutes: 180,
    timeZone: 'Europe/Stockholm',
    note: null,
    movedFrom: null,
    cancelled: false,
    sequence: 0,
    changedAt: '2026-12-10T10:00:00Z',
    absent: [],
    absentYou: false,
    ...change,
  };
}

/** A game's sessions as a player of it sees them: the one above, in Stockholm's clock. */
export function schedule(change: Partial<Schedule> = {}): Schedule {
  return {
    timeZone: 'Europe/Stockholm',
    sessions: [plannedSession()],
    previousSlots: ['2026-12-18T18:00:00Z'],
    gm: false,
    discord: null,
    feed: null,
    account: false,
    ...change,
  };
}
