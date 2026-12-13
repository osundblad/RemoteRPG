import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { setupHttp } from '../../testing/http';
import { ScheduleApiService, sessionCalendarUrl } from './schedule-api.service';

describe('ScheduleApiService', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  const setup = () => setupHttp(ScheduleApiService);
  const request = {
    startsAt: '2026-12-20T18:00:00Z',
    minutes: 180,
    timeZone: 'Europe/Stockholm',
    note: '',
    post: true,
  };

  it("asks for the home page's sessions and one game's", () => {
    const { api, http } = setup();

    api.schedules().subscribe();
    expect(http.expectOne('/api/me/schedules').request.method).toBe('GET');
    api.schedule('p 1').subscribe();
    expect(http.expectOne('/api/me/logins/p%201/schedule').request.method).toBe('GET');
  });

  it('plans, changes and cancels as the GM', () => {
    const { api, http } = setup();

    api.plan('p1', request).subscribe();
    const planned = http.expectOne('/api/me/logins/p1/schedule/sessions');
    expect(planned.request.method).toBe('POST');
    expect(planned.request.body).toEqual(request);

    api.change('p1', 's1', request).subscribe();
    expect(http.expectOne('/api/me/logins/p1/schedule/sessions/s1').request.method).toBe('PUT');

    api.cancel('p1', 's1', false).subscribe();
    const cancelled = http.expectOne(
      (r) => r.url === '/api/me/logins/p1/schedule/sessions/s1/cancel',
    );
    expect(cancelled.request.method).toBe('POST');
    expect(cancelled.request.params.get('post')).toBe('false');
  });

  it("says a player can't make it", () => {
    const { api, http } = setup();

    api.absent('p1', 's1', true).subscribe();

    const absent = http.expectOne('/api/me/logins/p1/schedule/sessions/s1/absent');
    expect(absent.request.method).toBe('PUT');
    expect(absent.request.body).toEqual({ absent: true });
  });

  it('gets and renews the calendar feeds, a new address with a POST', () => {
    const { api, http } = setup();

    api.feed('p1').subscribe();
    expect(http.expectOne('/api/me/logins/p1/calendar-feed').request.method).toBe('GET');
    api.newFeed('p1').subscribe();
    expect(http.expectOne('/api/me/logins/p1/calendar-feed/new').request.method).toBe('POST');
    api.myFeed().subscribe();
    expect(http.expectOne('/api/me/calendar-feed').request.method).toBe('GET');
    api.myNewFeed().subscribe();
    expect(http.expectOne('/api/me/calendar-feed/new').request.method).toBe('POST');
  });
});

describe('sessionCalendarUrl', () => {
  it("names a session's calendar file by its game's login", () => {
    expect(sessionCalendarUrl('p 1', 's/1')).toBe(
      '/api/me/logins/p%201/schedule/sessions/s%2F1/calendar',
    );
  });
});
