import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  CalendarFeed,
  LoginSchedule,
  PlanSessionRequest,
  Schedule,
  ScheduleChange,
} from './models';

/** The path of one of the home page's games, by the participant the browser or user is in it. */
function loginPath(participantId: string): string {
  return `/api/me/logins/${encodeURIComponent(participantId)}`;
}

/**
 * The address of one planned session as a calendar file, for a link the browser follows by itself (a download, which
 * the server names by the campaign and the day).
 */
export function sessionCalendarUrl(participantId: string, sessionId: string): string {
  return `${loginPath(participantId)}/schedule/sessions/${encodeURIComponent(sessionId)}/calendar`;
}

/**
 * REST API of planned sessions and calendar feeds. Asked for as one of the home page's games (one this browser is
 * logged in to, or the signed-in user's from another device), so the home page and the board ask alike.
 */
@Injectable({ providedIn: 'root' })
export class ScheduleApiService {
  private readonly http = inject(HttpClient);

  /** The planned sessions of every game of the home page. */
  schedules(): Observable<LoginSchedule[]> {
    return this.http.get<LoginSchedule[]>('/api/me/schedules');
  }

  /** One game's planned sessions. */
  schedule(participantId: string): Observable<Schedule> {
    return this.http.get<Schedule>(`${loginPath(participantId)}/schedule`);
  }

  /** GM: plans a session, posted in Discord when asked; answers once Discord has (or why not). */
  plan(participantId: string, request: PlanSessionRequest): Observable<ScheduleChange> {
    return this.http.post<ScheduleChange>(`${loginPath(participantId)}/schedule/sessions`, request);
  }

  /** GM: changes a planned session's time, length or note. */
  change(
    participantId: string,
    sessionId: string,
    request: PlanSessionRequest,
  ): Observable<ScheduleChange> {
    return this.http.put<ScheduleChange>(
      `${loginPath(participantId)}/schedule/sessions/${encodeURIComponent(sessionId)}`,
      request,
    );
  }

  /** GM: cancels a planned session, posted in Discord when asked. */
  cancel(participantId: string, sessionId: string, post: boolean): Observable<ScheduleChange> {
    return this.http.post<ScheduleChange>(
      `${loginPath(participantId)}/schedule/sessions/${encodeURIComponent(sessionId)}/cancel`,
      null,
      { params: { post } },
    );
  }

  /** A player can't make a planned session, or can after all. */
  absent(participantId: string, sessionId: string, absent: boolean): Observable<Schedule> {
    return this.http.put<Schedule>(
      `${loginPath(participantId)}/schedule/sessions/${encodeURIComponent(sessionId)}/absent`,
      { absent },
    );
  }

  /** The member's calendar feed (a signed-in user's has all their games), made now when they have none. */
  feed(participantId: string): Observable<CalendarFeed> {
    return this.http.get<CalendarFeed>(`${loginPath(participantId)}/calendar-feed`);
  }

  /** A new address for the member's calendar feed: the old one stops showing their games. */
  newFeed(participantId: string): Observable<CalendarFeed> {
    return this.http.post<CalendarFeed>(`${loginPath(participantId)}/calendar-feed/new`, null);
  }

  /** The signed-in user's calendar feed, with all their games. */
  myFeed(): Observable<CalendarFeed> {
    return this.http.get<CalendarFeed>('/api/me/calendar-feed');
  }

  /** A new address for the signed-in user's calendar feed. */
  myNewFeed(): Observable<CalendarFeed> {
    return this.http.post<CalendarFeed>('/api/me/calendar-feed/new', null);
  }
}
