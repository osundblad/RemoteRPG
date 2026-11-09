import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { setTabParticipant, tabLoginInterceptor, tabParticipant } from './tab-login';

describe('tab login', () => {
  afterEach(() => setTabParticipant(null));

  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([tabLoginInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    return { http: TestBed.inject(HttpClient), backend: TestBed.inject(HttpTestingController) };
  }

  it('names the tab login on API calls once the tab is in a game', () => {
    const { http, backend } = setup();
    http.get('/api/me').subscribe();
    expect(backend.expectOne('/api/me').request.headers.has('X-Participant-Id')).toBe(false);

    setTabParticipant('p1');
    expect(tabParticipant()).toBe('p1');
    http.get('/api/me').subscribe();
    expect(backend.expectOne('/api/me').request.headers.get('X-Participant-Id')).toBe('p1');
    http.get('/assets/x.png').subscribe();
    expect(backend.expectOne('/assets/x.png').request.headers.has('X-Participant-Id')).toBe(false);
    backend.verify();
  });

  it('forgets the login', () => {
    setTabParticipant('p1');
    setTabParticipant(null);
    expect(tabParticipant()).toBeNull();
  });
});
