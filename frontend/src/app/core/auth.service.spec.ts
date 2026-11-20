import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { AuthStatus } from './models';

const user: AuthStatus = {
  loginRequired: true,
  canHost: true,
  email: 'olle@example.com',
  role: 'USER',
  displayName: 'Olle',
};

/** The service over a server that answers {@code authStatus} as asked. */
function service(authStatus: () => Observable<AuthStatus>) {
  const ask = vi.fn(authStatus);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: ApiService, useValue: { authStatus: ask } }],
  });
  return { auth: TestBed.inject(AuthService), ask };
}

describe('AuthService', () => {
  it('asks the server once, however often and by whomever it is loaded', async () => {
    const { auth, ask } = service(() => of(user));

    const [first, second] = await Promise.all([auth.load(), auth.load()]);
    expect(await auth.load()).toEqual(user);

    expect(first).toEqual(user);
    expect(second).toEqual(user);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(auth.status()).toEqual(user);
  });

  it('asks again on refresh, e.g. after a new name', async () => {
    let status = user;
    const { auth, ask } = service(() => of(status));
    await auth.load();

    status = { ...user, displayName: 'Olle the Bold' };
    expect(await auth.refresh()).toEqual(status);

    expect(ask).toHaveBeenCalledTimes(2);
    expect(auth.displayName()).toBe('Olle the Bold');
    await auth.load();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('stays unknown when the server cannot be asked, and asks again next time', async () => {
    const { auth, ask } = service(() => throwError(() => new Error('offline')));

    expect(await auth.load()).toBeNull();
    expect(auth.status()).toBeNull();
    expect(await auth.load()).toBeNull();

    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('keeps the last answer when asking again fails', async () => {
    let fail = false;
    const { auth } = service(() => (fail ? throwError(() => new Error('offline')) : of(user)));
    await auth.load();

    fail = true;
    expect(await auth.refresh()).toBeNull();

    expect(auth.status()).toEqual(user);
  });

  it('does not let an older answer that comes late replace a newer one', async () => {
    const answers = [new Subject<AuthStatus>(), new Subject<AuthStatus>()];
    let asked = 0;
    const { auth } = service(() => answers[asked++]);
    const first = auth.load();
    const second = auth.refresh();

    answers[1].next({ ...user, displayName: 'Newer' });
    await second;
    answers[0].next({ ...user, displayName: 'Older' });
    await first;

    expect(auth.displayName()).toBe('Newer');
  });

  describe('what the status says', () => {
    async function loaded(status: AuthStatus) {
      const { auth } = service(() => of(status));
      await auth.load();
      return auth;
    }

    it('says nothing is known before the server has answered, offering hosting', () => {
      const { auth } = service(() => new Subject<AuthStatus>());

      expect(auth.status()).toBeNull();
      expect(auth.signedIn()).toBe(false);
      expect(auth.isAdmin()).toBe(false);
      expect(auth.canHost()).toBe(true);
      expect(auth.displayName()).toBeNull();
    });

    it('knows an admin or superadmin', async () => {
      expect((await loaded({ ...user, role: 'ADMIN' })).isAdmin()).toBe(true);
      expect((await loaded({ ...user, role: 'SUPERADMIN' })).isAdmin()).toBe(true);
      expect((await loaded({ ...user, role: 'USER' })).isAdmin()).toBe(false);
      expect((await loaded({ ...user, role: 'PENDING' })).isAdmin()).toBe(false);
    });

    it('lets anyone host without the sign-in gate, and an approved user with it', async () => {
      const guest: AuthStatus = { loginRequired: false, canHost: false, email: null };
      expect((await loaded(guest)).canHost()).toBe(true);
      expect((await loaded({ ...user, canHost: true })).canHost()).toBe(true);
      expect((await loaded({ ...user, role: 'PENDING', canHost: false })).canHost()).toBe(false);
    });

    it('knows who is signed in, and by what name', async () => {
      const auth = await loaded(user);
      expect(auth.signedIn()).toBe(true);
      expect(auth.displayName()).toBe('Olle');

      const guest = await loaded({ loginRequired: true, canHost: false, email: null });
      expect(guest.signedIn()).toBe(false);
      expect(guest.displayName()).toBeNull();
    });
  });
});
