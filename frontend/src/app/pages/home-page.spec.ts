import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ApiService } from '../core/api.service';
import { BoardStore } from '../core/board.store';
import { AuthStatus } from '../core/models';
import { RejoinKeysService } from '../core/rejoin-keys.service';
import { HomePage } from './home-page';

async function render(status: AuthStatus) {
  TestBed.configureTestingModule({
    providers: [
      {
        provide: ApiService,
        useValue: {
          authStatus: () => of(status),
          me: () => throwError(() => new Error('no session')),
        },
      },
      { provide: BoardStore, useValue: { restore: async () => false } },
      { provide: Router, useValue: { navigate: async () => true } },
      { provide: RejoinKeysService, useValue: { get: () => null } },
    ],
  });
  const fixture = TestBed.createComponent(HomePage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('HomePage hosting gate', () => {
  it('shows the Google sign-in and hides the create form when hosting needs sign-in', async () => {
    const el = await render({ loginRequired: true, canHost: false, email: null });

    const link = el.querySelector('a.button') as HTMLAnchorElement;
    expect(link?.getAttribute('href')).toBe('/oauth2/authorization/google');
    expect(link.textContent).toContain('Sign in with Google');
    expect(el.querySelector('input[name="sessionName"]')).toBeNull();
  });

  it('shows the create form for an allowed, signed-in host', async () => {
    const el = await render({ loginRequired: true, canHost: true, email: 'olle@eris.se' });

    expect(el.querySelector('input[name="sessionName"]')).not.toBeNull();
    expect(el.querySelector('a.button')).toBeNull();
    expect(el.textContent).toContain('olle@eris.se');
  });

  it('shows the create form with no sign-in when hosting is open', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null });

    expect(el.querySelector('input[name="sessionName"]')).not.toBeNull();
    expect(el.querySelector('a.button')).toBeNull();
  });
});
