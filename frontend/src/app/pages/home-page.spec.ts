import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../core/api.service';
import { BoardStore } from '../core/board.store';
import { AuthStatus, SessionInfo } from '../core/models';
import { RejoinKeysService } from '../core/rejoin-keys.service';
import { setTabParticipant, tabParticipant } from '../core/tab-login';
import { HomePage } from './home-page';

async function render(
  status: AuthStatus,
  logins: SessionInfo[] = [],
  store: Record<string, unknown> = { restore: async () => false },
  navigate = async (_: unknown) => true,
) {
  TestBed.configureTestingModule({
    providers: [
      {
        provide: ApiService,
        useValue: {
          authStatus: () => of(status),
          me: () => throwError(() => new Error('no session')),
          logins: () => of(logins),
        },
      },
      { provide: BoardStore, useValue: store },
      { provide: Router, useValue: { navigate } },
      { provide: RejoinKeysService, useValue: { get: () => null } },
    ],
  });
  const fixture = TestBed.createComponent(HomePage);
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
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

describe('HomePage games of this browser', () => {
  const login = (sessionName: string, participantId: string, role: 'GM' | 'PLAYER'): SessionInfo =>
    ({
      sessionId: `s-${participantId}`,
      sessionName,
      participantId,
      displayName: 'Olle',
      role,
    }) as SessionInfo;
  const open = { loginRequired: false, canHost: true, email: null };

  afterEach(() => setTabParticipant(null));

  it('offers a new tab the games this browser is in, and opens the chosen one in this tab', async () => {
    const enter = vi.fn();
    const navigate = vi.fn(async (_: unknown) => true);
    const restore = vi.fn(async () => true);
    const el = await render(
      open,
      [login('Sasserine', 'p1', 'GM'), login('C1', 'p2', 'PLAYER')],
      { restore, enter },
      navigate,
    );

    expect(restore).not.toHaveBeenCalled();
    const rows = [...el.querySelectorAll('.continue li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toEqual(['SasserineOlle (Game Master) Open', 'C1Olle (player) Open']);
    (el.querySelector('[aria-label="Open C1 as Olle"]') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(enter).toHaveBeenCalledWith(expect.objectContaining({ participantId: 'p2' }));
    expect(navigate).toHaveBeenCalledWith(['/board']);
  });

  it('takes a tab that is in a game straight back to it', async () => {
    setTabParticipant('p1');
    const navigate = vi.fn(async (_: unknown) => true);
    const el = await render(
      open,
      [login('Sasserine', 'p1', 'GM')],
      { restore: async () => true },
      navigate,
    );
    expect(navigate).toHaveBeenCalledWith(['/board']);
    expect(el.querySelector('.continue')).toBeNull();
    expect(tabParticipant()).toBe('p1');
  });

  it('shows no Continue card when the browser is in no game', async () => {
    const el = await render(open);
    expect(el.querySelector('.continue')).toBeNull();
  });
});
