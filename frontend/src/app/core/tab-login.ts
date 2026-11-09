import { HttpInterceptorFn } from '@angular/common/http';

/**
 * Which of the browser's campaign logins this tab uses, by participant id. The server keeps every campaign the
 * browser has joined; sessionStorage is per tab and survives a reload, so each tab stays in its own campaign.
 */
const STORAGE_KEY = 'rrpg.participant';
/** The header the server picks the tab's login by; the WebSocket uses the {@code participant} query parameter. */
export const PARTICIPANT_HEADER = 'X-Participant-Id';

export function tabParticipant(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setTabParticipant(participantId: string | null): void {
  try {
    if (participantId) {
      sessionStorage.setItem(STORAGE_KEY, participantId);
    } else {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Without storage the tab uses the browser's latest login, as before.
  }
}

/** Names the tab's login on every API call. */
export const tabLoginInterceptor: HttpInterceptorFn = (request, next) => {
  const participantId = tabParticipant();
  return next(
    participantId && request.url.startsWith('/api/')
      ? request.clone({ setHeaders: { [PARTICIPANT_HEADER]: participantId } })
      : request,
  );
};
