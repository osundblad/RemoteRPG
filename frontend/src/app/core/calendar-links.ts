import { readString, write } from './storage';

/**
 * The ways into someone's calendar feed (see CalendarFeeds on the server), from its address on this server (a path with
 * its secret in it): the address itself, to paste anywhere; webcal, which Apple's Calendar and Outlook open as a
 * subscription; and Google Calendar's page that subscribes to it (Google fetches it on its own, every few hours).
 */
export interface CalendarLinks {
  https: string;
  webcal: string;
  google: string;
}

/** The feed's links, on the server the page is served from. */
export function calendarLinks(path: string, origin = location.origin): CalendarLinks {
  const https = origin + path;
  const webcal = https.replace(/^https?:\/\//, 'webcal://');
  return {
    https,
    webcal,
    google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`,
  };
}

/** Where the version of a session downloaded as a calendar file is kept in the browser. */
function downloadKey(sessionId: string): string {
  return `rrpg.sessionDownloaded.${sessionId}`;
}

/** Notes that this browser downloaded the session at this version (its sequence). */
export function noteDownload(sessionId: string, sequence: number): void {
  write(downloadKey(sessionId), String(sequence));
}

/** The version of the session this browser downloaded; null when it did not. */
export function downloadedVersion(sessionId: string): number | null {
  const kept = readString(downloadKey(sessionId));
  return kept === null || kept === '' || Number.isNaN(Number(kept)) ? null : Number(kept);
}
