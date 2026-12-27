import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { AdminUser, AuthStatus, ServerRole } from '../core/models';
import { ConfirmService } from '../ui/confirm';
import { NoticeService } from '../ui/notices';
import { AdminUsersPage, AWAY_MS } from './admin-users-page';

const user = (id: string, extra: Partial<AdminUser> = {}): AdminUser => ({
  id,
  displayName: id,
  email: `${id.toLowerCase()}@example.com`,
  name: null,
  status: 'APPROVED',
  admin: false,
  superadmin: false,
  createdAt: '2026-12-20T08:00:00Z',
  lastSignedInAt: '2026-12-20T08:00:00Z',
  methods: ['GOOGLE'],
  ...extra,
});
const waiting = (id: string, day: number, extra: Partial<AdminUser> = {}) =>
  user(id, { status: 'PENDING', createdAt: `2026-12-${day}T08:00:00Z`, ...extra });

const refused = (status: number, message: string) =>
  new HttpErrorResponse({ status, error: { message } });

/** The window: narrow at first, and told when it changes. */
let media: EventTarget & { matches: boolean };

/** The users on the server, changed as asked, and by others in the meantime. */
let server: AdminUser[];

beforeEach(() => {
  media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal('matchMedia', (query: string) =>
    query === '(max-width: 1100px)' ? media : Object.assign(new EventTarget(), { matches: false }),
  );
  server = [waiting('Old', 21), waiting('New', 25), user('Elric'), user('Me', { admin: true })];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function change(id: string, extra: Partial<AdminUser>): AdminUser {
  server = server.map((u) => (u.id === id ? { ...u, ...extra } : u));
  return server.find((u) => u.id === id)!;
}

async function render(role: ServerRole = 'ADMIN', api: Record<string, unknown> = {}) {
  const status = (): AuthStatus => ({
    loginRequired: true,
    canHost: true,
    email: 'me@example.com',
    role,
    displayName: 'Me',
    userId: 'Me',
  });
  const adminUsers = vi.fn((): Observable<AdminUser[]> => of(server));
  const updateUser = vi.fn(
    (id: string, { shownStatus: _, ...changed }: Partial<AdminUser> & { shownStatus?: string }) =>
      of(change(id, changed)) as Observable<AdminUser>,
  );
  TestBed.configureTestingModule({
    providers: [
      ...provideApi({
        authStatus: () => of(status()),
        adminUsers,
        updateUser,
        userDeletion: (id: string) =>
          of({
            displayName: id,
            ownedCampaigns: [],
            sharedCampaigns: [],
            trashedCampaigns: [],
            otherCampaigns: [],
            tableProjects: [],
          }),
        deleteUser: (id: string) => {
          server = server.filter((u) => u.id !== id);
          return of(undefined);
        },
        userSignInWays: () => of([]),
        siteNotices: () => of([]),
        adminMessages: () => of({ bot: true, connected: true, outages: true }),
        backupStatus: () => throwError(() => new Error('none')),
        ...api,
      }),
      provideRouter([]),
    ],
  });
  const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(AdminUsersPage);
  const root = fixture.nativeElement as HTMLElement;
  document.body.append(root);
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  await settle();
  const cards = () => [...root.querySelectorAll<HTMLElement>('article')];
  /** The cards from the top, each with what became of its user. */
  const shown = () =>
    cards().map((c) =>
      [c.dataset['user'], c.querySelector('.state')?.textContent?.trim()]
        .filter(Boolean)
        .join(': '),
    );
  const button = (label: string) =>
    root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const press = async (label: string) => {
    button(label)!.focus();
    button(label)!.click();
    await settle();
  };
  const line = (id: string) => root.querySelector<HTMLElement>(`li[data-user="${id}"]`)!;
  const unfold = async (id: string) => {
    line(id).querySelector<HTMLButtonElement>('.line')!.click();
    await settle();
  };
  const heading = (id: string) => root.querySelector(id)?.textContent?.trim();
  /** The tab goes out of sight, and is shown again after the time. */
  const comeBack = async (after: number) => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now); // the page must not read a millisecond later
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    clock.mockReturnValue(now + after);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
  };
  const widen = async (wide: boolean) => {
    media.dispatchEvent(Object.assign(new Event('change'), { matches: !wide }));
    await settle();
  };
  return {
    root,
    cards,
    shown,
    button,
    press,
    line,
    unfold,
    heading,
    comeBack,
    widen,
    settle,
    ask,
    navigate,
    adminUsers,
    updateUser,
  };
}

describe('AdminUsersPage on a narrow window', () => {
  it('has cards for those waiting, the newest first, and lines for the others, in place of the table', async () => {
    const { root, shown, heading, line, widen } = await render();

    expect(root.querySelector('table')).toBeNull();
    expect(shown()).toEqual(['New', 'Old']);
    expect(root.querySelector('article')!.textContent).toContain('new@example.com');
    expect(root.querySelector('article')!.textContent).toMatch(
      /Google, signed up 2026-12-25 \d\d:/,
    );
    expect(heading('#waiting-heading')).toBe('Waiting for approval (2)');
    expect(heading('#everyone-heading')).toBe('Users (2)');
    expect(line('Me').textContent).toContain('Admin');

    await widen(true);
    expect(root.querySelector('table')).not.toBeNull();
    expect(root.querySelector('app-admin-users-phone')).toBeNull();
  });

  it('approves at once, and the card stays in its place, saying so', async () => {
    const { root, shown, press, heading, ask, updateUser, line } = await render();

    await press('Approve New');

    expect(ask).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledExactlyOnceWith('New', {
      status: 'APPROVED',
      shownStatus: 'PENDING',
    });
    expect(shown()).toEqual(['New: Approved', 'Old']);
    expect(heading('#waiting-heading')).toBe('Waiting for approval (1)');
    expect(line('New')).not.toBeNull();
    expect(root.querySelector('p.sr-only')?.textContent).toBe(
      'New approved. 1 waiting for approval.',
    );
    // On the name: a second press of the key must not press Undo
    expect(document.activeElement?.tagName).toBe('H3');
    expect(document.activeElement?.textContent).toBe('New');
  });

  it('takes an approval back, unless they were made an admin since', async () => {
    const { shown, press, button, updateUser, comeBack } = await render();
    await press('Approve New');

    await press('Undo approving New');

    expect(updateUser).toHaveBeenLastCalledWith('New', {
      status: 'PENDING',
      shownStatus: 'APPROVED',
    });
    expect(shown()).toEqual(['New', 'Old']);

    await press('Approve New');
    change('New', { admin: true });
    await comeBack(AWAY_MS);
    expect(button('Undo approving New')).toBeNull();
  });

  it('asks before a block, and does not offer to undo it', async () => {
    const { shown, press, button, ask } = await render();
    ask.mockResolvedValueOnce(false);
    await press('Block Old');
    expect(shown()).toEqual(['New', 'Old']);

    await press('Block Old');

    expect(shown()).toEqual(['New', 'Old: Blocked']);
    expect(button('Undo approving Old')).toBeNull();
  });

  it('lets one card wait for the server without the others', async () => {
    const answer = new Subject<AdminUser>();
    const { press, button, cards, settle } = await render('ADMIN', { updateUser: () => answer });

    await press('Approve New');
    expect(button('Approve New')!.disabled).toBe(true);
    expect(cards()[0].textContent).toContain('Approving...');
    expect(button('Approve Old')!.disabled).toBe(false);

    answer.next(change('New', { status: 'APPROVED' }));
    answer.complete();
    await settle();
    expect(cards()[0].textContent).toContain('Approved');
  });

  it('says on the card why a change failed', async () => {
    const { root, press, cards, shown } = await render('ADMIN', {
      updateUser: () => {
        change('New', { status: 'BLOCKED' });
        return throwError(() => refused(409, 'New has been blocked meanwhile, and stays blocked'));
      },
    });

    await press('Approve New');

    expect(cards()[0].querySelector('[role="alert"]')?.textContent).toContain('stays blocked');
    expect(root.querySelector('main > .problem')).toBeNull();
    expect(shown()).toEqual(['New: Blocked meanwhile', 'Old']);
  });

  it('says on the card that a deleted user is gone', async () => {
    const { root, press, shown, button } = await render();
    await press('More for New');
    await press('Delete New');
    const field = root.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
    field.value = 'New';
    field.dispatchEvent(new Event('input'));
    await Promise.resolve();
    TestBed.tick();
    [...root.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Delete account')!
      .click();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();

    expect(shown()).toEqual(['New: Account deleted', 'Old']);
    expect(button('More for New')).toBeNull();
  });

  describe('when the tab is shown again', () => {
    it('loads the users, and moves no card: others decide in place, and somebody new comes last', async () => {
      const { shown, comeBack, adminUsers } = await render();
      server = [...server, waiting('Newest', 26)].filter((u) => u.id !== 'Old');
      change('New', { status: 'APPROVED' });

      await comeBack(AWAY_MS - 1);
      expect(adminUsers).toHaveBeenCalledTimes(1);

      await comeBack(AWAY_MS);
      expect(shown()).toEqual(['New: Approved meanwhile', 'Old: Account deleted', 'Newest']);
    });

    it('waits with it while a dialog is open', async () => {
      const { root, comeBack, press, adminUsers, settle } = await render();
      await press('More for New');
      await press('Rename New');

      await comeBack(AWAY_MS);
      expect(adminUsers).toHaveBeenCalledTimes(1);

      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();
      await settle();
      expect(adminUsers).toHaveBeenCalledTimes(2);
    });

    it('does not show a list from before a change made meanwhile', async () => {
      const { adminUsers, comeBack, press, shown, settle } = await render();
      const before = server;
      const late = new Subject<AdminUser[]>();
      adminUsers.mockReturnValueOnce(late);
      await comeBack(AWAY_MS);
      await press('Approve New');

      late.next(before);
      late.complete();
      await settle();
      await settle();

      expect(shown()).toEqual(['New: Approved', 'Old']);
      expect(adminUsers).toHaveBeenCalledTimes(3);
    });

    it('says how old the list is when it cannot be loaded, until it can', async () => {
      const { root, adminUsers, comeBack, shown, settle } = await render();
      adminUsers.mockReturnValueOnce(throwError(() => new Error('offline')));

      await comeBack(AWAY_MS);
      expect(root.querySelector('.stale')?.textContent).toMatch(/Not updated since \d\d:\d\d\./);
      expect(shown()).toEqual(['New', 'Old']);

      root.querySelector<HTMLButtonElement>('.stale button')!.click();
      await settle();
      expect(root.querySelector('.stale')).toBeNull();
    });

    it.each([401, 403])('asks to sign in again when the sign-in has ended (%i)', async (code) => {
      let role: ServerRole | null = 'ADMIN';
      const { adminUsers, comeBack, navigate } = await render('ADMIN', {
        authStatus: () => of({ loginRequired: true, canHost: false, email: null, role }),
      });
      adminUsers.mockReturnValueOnce(throwError(() => refused(code, 'Sign in first')));
      role = null;

      await comeBack(AWAY_MS);

      expect(navigate).toHaveBeenCalledExactlyOnceWith(['/users'], { replaceUrl: true });
    });
  });

  it('never says that nobody waits when the users could not be loaded, and tries again', async () => {
    let away = true;
    const { root, shown, settle } = await render('ADMIN', {
      adminUsers: () => (away ? throwError(() => new Error('offline')) : of(server)),
    });
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Could not load the users');
    expect(root.textContent).not.toContain('Nobody');

    away = false;
    root.querySelector<HTMLButtonElement>('.try-again')!.click();
    await settle();

    expect(shown()).toEqual(['New', 'Old']);
    expect(root.querySelector('main > .problem')).toBeNull();
  });

  it('says so when nobody waits', async () => {
    server = [user('Elric')];

    expect((await render()).root.textContent).toContain('Nobody is waiting for approval.');
  });

  it('finds the others by a part of their name or email', async () => {
    server = [...server, user('Grim', { email: null })];
    const { root, settle } = await render();
    const search = async (text: string) => {
      const field = root.querySelector<HTMLInputElement>('input[type="search"]')!;
      field.value = text;
      field.dispatchEvent(new Event('input'));
      await settle();
      return [...root.querySelectorAll<HTMLElement>('li[data-user]')].map((l) => l.dataset['user']);
    };

    expect(await search(' GRI ')).toEqual(['Grim']);
    expect(await search('elric@')).toEqual(['Elric']);
    expect(await search('nobody')).toEqual([]);
    expect(root.textContent).toContain('Nobody by that name or email.');
  });

  describe('a line unfolded', () => {
    const labels = (line: HTMLElement) =>
      [...line.querySelectorAll('.actions button')].map((b) => b.textContent?.trim());

    it('offers an admin what they may do, and says why not where they may not', async () => {
      server = [
        ...server,
        user('Root', { superadmin: true }),
        user('Helper', { admin: true }),
        user('Grim', { status: 'BLOCKED' }),
      ];
      const { line, unfold } = await render();
      for (const id of ['Elric', 'Me', 'Root', 'Helper', 'Grim']) {
        await unfold(id);
      }

      expect(labels(line('Elric'))).toEqual(['Rename', 'Block', 'Delete']);
      expect(labels(line('Grim'))).toEqual(['Rename', 'Unblock', 'Delete']);
      expect(labels(line('Me'))).toEqual(['Rename']);
      expect(labels(line('Root'))).toEqual([]);
      expect(labels(line('Helper'))).toEqual([]);
      expect(line('Me').textContent).toContain('Delete your own account on the home page.');
      expect(line('Helper').textContent).toContain(
        'Only a superadmin can rename, block or delete an admin.',
      );
      expect(line('Root').textContent).toContain("set in the server's configuration");

      await unfold('Elric');
      expect(labels(line('Elric'))).toEqual([]);
    });

    it('lets a superadmin make and unmake admins, and remove ways to sign in', async () => {
      change('Elric', { methods: ['GOOGLE', 'DISCORD'] });
      const { root, line, unfold, press, ask } = await render('SUPERADMIN');
      await unfold('Elric');
      expect(labels(line('Elric'))).toEqual([
        'Rename',
        'Block',
        'Ways to sign in...',
        'Make admin',
        'Delete',
      ]);

      await press('Make admin Elric');
      expect(ask).toHaveBeenCalledOnce();
      expect(line('Elric').textContent).toContain('Admin');
      await press('Unmake admin Elric');
      expect(server.find((u) => u.id === 'Elric')!.admin).toBe(false);

      await press('Change how Elric signs in');
      expect(root.querySelector('app-sign-in-ways-dialog')).not.toBeNull();
    });

    it('blocks and unblocks, and tells it', async () => {
      const { root, unfold, press, line } = await render();
      await unfold('Elric');

      await press('Block Elric');
      expect(line('Elric').textContent).toContain('Blocked');
      await press('Unblock Elric');

      expect(root.querySelector('p.sr-only')?.textContent).toContain('Elric unblocked.');
    });
  });

  it('renames in a dialog, which keeps what is typed when it is refused and as the window widens', async () => {
    let answer: Observable<AdminUser> = throwError(() => refused(409, 'That name is taken'));
    const { root, unfold, press, widen, settle } = await render('ADMIN', {
      updateUser: () => answer,
    });
    await unfold('Elric');
    await press('Rename Elric');
    const field = () => root.querySelector<HTMLInputElement>('input[name="newName"]');
    field()!.value = 'Moonglum';
    field()!.dispatchEvent(new Event('input'));
    const save = async () => {
      root.querySelector<HTMLButtonElement>('app-admin-rename-dialog [type="submit"]')!.click();
      await settle();
    };

    await save();
    expect(root.querySelector('app-admin-rename-dialog')!.textContent).toContain('name is taken');
    await widen(true);
    expect(field()!.value).toBe('Moonglum');

    answer = of(change('Elric', { displayName: 'Moonglum' }));
    await save();
    expect(field()).toBeNull();
    expect(root.textContent).toContain('Moonglum');
  });

  it('ends a rename in the table as the window narrows, so that the list is loaded again when shown', async () => {
    const { press, widen, comeBack, adminUsers, root } = await render();
    await widen(true);
    await press('Rename Elric');
    expect(root.querySelector('app-inline-edit.editing')).not.toBeNull();

    await widen(false);
    await comeBack(AWAY_MS);
    expect(adminUsers).toHaveBeenCalledTimes(2);

    await widen(true);
    expect(root.querySelector('app-inline-edit.editing')).toBeNull();
  });

  describe('a rename still being saved', () => {
    /** The page, with a new name for Elric sent to the server, which has not answered yet. */
    async function saving(where: 'table' | 'dialog') {
      server = [...server, user('Grim')];
      const answer = new Subject<AdminUser>();
      const page = await render('ADMIN', { updateUser: () => answer });
      const { root, press, unfold, widen, settle } = page;
      if (where === 'table') {
        await widen(true);
      } else {
        await unfold('Elric');
        await unfold('Grim');
      }
      await press('Rename Elric');
      const form = where === 'table' ? 'app-inline-edit.editing' : 'app-admin-rename-dialog';
      root.querySelector<HTMLButtonElement>(`${form} [type="submit"]`)!.click();
      await settle();
      const cancel = async () => {
        [...root.querySelectorAll<HTMLButtonElement>(`${form} button`)]
          .find((b) => b.textContent?.trim() === 'Cancel')!
          .click();
        await settle();
      };
      const refuse = async () => {
        answer.error(refused(409, 'That name is taken'));
        await settle();
      };
      const accept = async () => {
        answer.next(change('Elric', { displayName: 'Moonglum' }));
        answer.complete();
        await settle();
      };
      const told = () =>
        TestBed.inject(NoticeService)
          .notices()
          .map((n) => `${n.kind}: ${n.text}`);
      return { ...page, form, cancel, refuse, accept, told };
    }

    it('is told of when it is refused once the window has narrowed', async () => {
      const { widen, refuse, told } = await saving('table');
      await widen(false);

      await refuse();

      expect(told()).toEqual(['error: Elric was not renamed. That name is taken']);
    });

    it.each(['table', 'dialog'] as const)(
      "says nothing by the next user's name when it is refused (%s)",
      async (where) => {
        const { root, form, cancel, press, refuse, told } = await saving(where);
        await cancel();
        await press('Rename Grim');

        await refuse();

        expect(root.querySelector(form)?.querySelector('[role="alert"]')).toBeNull();
        expect(told()).toEqual(['error: Elric was not renamed. That name is taken']);
      },
    );

    it.each(['table', 'dialog'] as const)(
      "leaves the next user's name being typed when it is saved (%s)",
      async (where) => {
        const { root, form, cancel, press, accept, settle } = await saving(where);
        await cancel();
        await press('Rename Grim');
        const field = () => root.querySelector<HTMLInputElement>(`${form} input`);
        field()!.value = 'Grimmer';
        field()!.dispatchEvent(new Event('input'));
        await settle();

        await accept();

        expect(root.textContent).toContain('Moonglum');
        expect(field()?.value).toBe('Grimmer');
      },
    );

    it('says why by the name when it is still the one open, and tells no notice', async () => {
      const { root, form, refuse, told } = await saving('dialog');

      await refuse();

      expect(root.querySelector(form)!.textContent).toContain('That name is taken');
      expect(told()).toEqual([]);
    });
  });

  describe('a change whose answer is lost', () => {
    /** No answer came, as the browser tells it: the connection broke, before or after the server saved the change. */
    const lost = () =>
      new HttpErrorResponse({ status: 0, error: new TypeError('Failed to fetch') });
    /** The server failed, and gave no reason. */
    const failed = () => new HttpErrorResponse({ status: 502 });
    const UNSURE =
      'The server gave no answer, so it is not certain whether Elric was changed. Load the page again in a moment to be sure.';

    /** The page, whose server saves a change or not, and then fails to answer. */
    async function failing(saves: boolean, error: () => HttpErrorResponse, wide = false) {
      const page = await render('ADMIN', {
        updateUser: (id: string, { shownStatus: _, ...changed }: Record<string, unknown>) => {
          if (saves) {
            change(id, changed['displayName'] ? { displayName: 'Moon Glum' } : changed);
          }
          return throwError(error);
        },
      });
      if (wide) {
        await page.widen(true);
      }
      const alerts = () =>
        [...page.root.querySelectorAll('[role="alert"]')].map((a) => a.textContent?.trim());
      return { ...page, alerts };
    }

    it('counts as done when the users loaded again show that it was saved', async () => {
      const { press, shown, button, alerts, adminUsers } = await failing(true, lost);

      await press('Approve New');

      expect(adminUsers).toHaveBeenCalledTimes(2);
      expect(shown()).toEqual(['New: Approved', 'Old']);
      expect(button('Undo approving New')).not.toBeNull();
      expect(alerts()).toEqual([]);
    });

    it('is not taken for a block that worked, as one deleting their own account is blocked for a moment', async () => {
      const { root, press, unfold, line, alerts } = await failing(true, lost);
      await unfold('Elric');

      await press('Block Elric');

      expect(line('Elric').textContent).toContain('Blocked');
      expect(alerts()).toEqual([UNSURE]);
      expect(root.querySelector('p.sr-only')?.textContent).not.toContain('Elric blocked');
    });

    it("says it in the user's own row of the table, so that the rows above stay where they are", async () => {
      const { root, press } = await failing(false, lost, true);

      await press('Approve New');

      const row = [...root.querySelectorAll('tbody tr')].find((r) =>
        r.querySelector('[aria-label="Approve New"]'),
      )!;
      expect(row.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        UNSURE.replace('Elric', 'New'),
      );
      expect(root.querySelector('main > .problem')).toBeNull();
    });

    it('leaves the rows of the table in their places, with those new to the list last', async () => {
      const { root, press, adminUsers } = await failing(true, lost, true);
      const rows = () =>
        [...root.querySelectorAll('tbody tr')].map((r) =>
          r.querySelector('[aria-label^="Rename "]')!.getAttribute('aria-label')!.slice(7),
        );
      expect(rows()).toEqual(['Old', 'New', 'Elric', 'Me']);
      // As the server gives them: those waiting first
      adminUsers.mockImplementation(() => {
        const all = [...server, waiting('Newer', 26)];
        return of([
          ...all.filter((u) => u.status === 'PENDING'),
          ...all.filter((u) => u.status !== 'PENDING'),
        ]);
      });

      await press('Approve Old');

      expect(rows()).toEqual(['Old', 'New', 'Elric', 'Me', 'Newer']);
      expect(root.querySelector('tbody tr')!.textContent).toContain('Approved');
    });

    it.each([false, true])(
      'is said to be uncertain when they do not show it (wide window: %s)',
      async (wide) => {
        const { press, unfold, alerts, adminUsers } = await failing(false, lost, wide);
        if (!wide) {
          await unfold('Elric');
        }

        await press('Block Elric');

        expect(adminUsers).toHaveBeenCalledTimes(2);
        expect(alerts()).toEqual([UNSURE]);
      },
    );

    it('is said to be uncertain when the server failed, as only a part may be done', async () => {
      const { press, unfold, line, alerts } = await failing(true, failed);
      await unfold('Elric');

      await press('Block Elric');

      expect(line('Elric').textContent).toContain('Blocked');
      expect(alerts()).toEqual([UNSURE.replace('gave no answer', 'failed')]);
    });

    it('is said to be uncertain when the users could not be loaded either', async () => {
      const { root, press, unfold, alerts, adminUsers } = await failing(false, lost);
      await unfold('Elric');
      adminUsers.mockReturnValue(throwError(lost));

      await press('Block Elric');

      expect(alerts()).toEqual([UNSURE]);
      expect(root.textContent).toContain('Not updated since');
    });

    it("keeps the server's own words, and loads the users again", async () => {
      const { press, unfold, alerts, adminUsers } = await failing(false, () =>
        refused(503, 'This was probably not done.'),
      );
      await unfold('Elric');

      await press('Block Elric');

      expect(alerts()).toEqual(['This was probably not done.']);
      expect(adminUsers).toHaveBeenCalledTimes(2);
    });

    it('says so when the user is no longer there', async () => {
      const { press, unfold, line, alerts, adminUsers } = await failing(false, lost);
      await unfold('Elric');
      adminUsers.mockImplementation(() => of(server.filter((u) => u.id !== 'Elric')));

      await press('Block Elric');

      expect(line('Elric')).toBeNull();
      expect(alerts()).toEqual(['Elric is no longer among the users.']);
    });

    describe('of a new name', () => {
      async function renaming(saves: boolean) {
        const page = await failing(saves, lost);
        await page.unfold('Elric');
        await page.press('Rename Elric');
        const dialog = () => page.root.querySelector('app-admin-rename-dialog');
        const field = dialog()!.querySelector<HTMLInputElement>('input[name="newName"]')!;
        field.value = 'Moon  Glum'; // the server keeps one space
        field.dispatchEvent(new Event('input'));
        await page.settle();
        const save = async () => {
          dialog()!.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
          await page.settle();
        };
        return { ...page, dialog, save };
      }

      it('closes the dialog when it was saved', async () => {
        const { root, dialog, save } = await renaming(true);

        await save();

        expect(dialog()).toBeNull();
        expect(root.textContent).toContain('Moon Glum');
      });

      it('leaves the dialog open, saying that it is uncertain, when it does not show', async () => {
        const { dialog, save } = await renaming(false);

        await save();

        expect(dialog()!.textContent).toContain(UNSURE);
      });

      it('is not told as refused in the notice of a rename that is closed', async () => {
        const answer = new Subject<AdminUser>();
        const { press, widen, root, settle } = await render('ADMIN', { updateUser: () => answer });
        await widen(true);
        await press('Rename Elric');
        const editing = root.querySelector('app-inline-edit.editing')!;
        const field = editing.querySelector('input')!;
        field.value = 'Moonglum';
        field.dispatchEvent(new Event('input'));
        await settle();
        editing.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
        await settle();
        await widen(false);

        answer.error(lost());
        await settle();

        const notices = TestBed.inject(NoticeService).notices();
        expect(notices.map((n) => n.text)).toEqual([`Renaming Elric: ${UNSURE}`]);
      });
    });

    describe('of deleting an account', () => {
      async function deleting(deletes: boolean, error = lost) {
        const page = await render('ADMIN', {
          deleteUser: (id: string) => {
            if (deletes) {
              server = server.filter((u) => u.id !== id);
            }
            return throwError(error);
          },
        });
        await page.unfold('Elric');
        await page.press('Delete Elric');
        const dialog = () => page.root.querySelector('app-delete-account-dialog');
        const field = dialog()!.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
        field.value = 'Elric';
        field.dispatchEvent(new Event('input'));
        await page.settle();
        [...dialog()!.querySelectorAll('button')]
          .find((b) => b.textContent?.trim() === 'Delete account')!
          .click();
        await page.settle();
        return { ...page, dialog };
      }

      it('closes the dialog when the user is gone', async () => {
        const { dialog, line } = await deleting(true);

        expect(dialog()).toBeNull();
        expect(line('Elric')).toBeNull();
      });

      it('says that it is uncertain when they are still there', async () => {
        const { dialog } = await deleting(false);

        expect(dialog()!.textContent).toContain(
          'The server gave no answer, so it is not certain whether Elric was deleted. Load the page again in a moment to be sure.',
        );
      });

      it('says why, and loads nothing, when it was refused', async () => {
        const { dialog, adminUsers } = await deleting(false, () => refused(403, 'Not yours'));

        expect(dialog()!.textContent).toContain('Not yours');
        expect(adminUsers).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe.each(['deleting an account', 'removing a way to sign in'])(
    'the late answer to %s, once its dialog is closed',
    (what) => {
      const deletes = what === 'deleting an account';
      const form = deletes ? 'app-delete-account-dialog' : 'app-sign-in-ways-dialog';
      const open = (id: string) => (deletes ? `Delete ${id}` : `Change how ${id} signs in`);

      /** The page after asking it for Elric and canceling, with the same dialog open for Grim. */
      async function late() {
        const methods: AdminUser['methods'] = ['GOOGLE', 'TELEGRAM'];
        server = [user('Elric', { methods }), user('Grim', { methods }), user('Me')];
        const answer = new Subject<void>();
        const way = (id: string, provider: string) => ({
          id,
          provider,
          name: id,
          email: null,
          emailVerified: false,
          addedAt: '2026-12-20T08:00:00Z',
          removal: 'ALLOWED',
        });
        const page = await render('ADMIN', {
          deleteUser: () => answer,
          removeUserSignInWay: () => answer,
          userSignInWays: () => of([way('one', 'GOOGLE'), way('two', 'TELEGRAM')]),
        });
        const { root, press, unfold, settle } = page;
        const dialog = () => root.querySelector<HTMLElement>(form);
        const click = async (label: RegExp) => {
          [...dialog()!.querySelectorAll('button')]
            .find((b) => label.test((b.getAttribute('aria-label') ?? b.textContent)!.trim()))!
            .click();
          await settle();
        };
        await unfold('Elric');
        await unfold('Grim');
        await press(open('Elric'));
        if (deletes) {
          const field = dialog()!.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
          field.value = 'Elric';
          field.dispatchEvent(new Event('input'));
          await settle();
          await click(/^Delete account$/);
        } else {
          await click(/^Remove Google, /);
          await click(/^Remove Google$/);
        }
        await click(deletes ? /^Cancel$/ : /^Close$/);
        expect(dialog()).toBeNull();
        await press(open('Grim'));
        const told = () =>
          TestBed.inject(NoticeService)
            .notices()
            .map((n) => n.text);
        return { ...page, answer, dialog, told };
      }

      it('is told in a notice when it is refused, not in the dialog of another user', async () => {
        const { answer, dialog, settle, told } = await late();

        answer.error(refused(409, 'Not now'));
        await settle();

        expect(dialog()!.textContent).toContain('Grim');
        expect(dialog()!.textContent).not.toContain('Not now');
        expect(told()).toEqual([
          deletes ? 'Deleting Elric: Not now' : 'Changing how Elric signs in: Not now',
        ]);
      });

      it('leaves the dialog of another user open when it was done', async () => {
        const { answer, dialog, settle, told } = await late();

        answer.next();
        answer.complete();
        await settle();

        expect(dialog()!.textContent).toContain('Grim');
        expect(told()).toEqual([]);
      });
    },
  );

  it('folds the notices and the backups, and keeps them as the window changes', async () => {
    const { root, widen } = await render('SUPERADMIN');
    const folds = () => [...root.querySelectorAll('details')];
    const notices = root.querySelector('app-admin-notices');
    expect(folds().map((d) => d.open)).toEqual([false, false]);
    expect(root.querySelector('app-admin-messages')!.closest('details')).toBeNull();

    folds()[0].open = true;
    folds()[0].dispatchEvent(new Event('toggle'));
    await widen(true);
    expect(folds().map((d) => d.open)).toEqual([true, true]);
    folds()[1].dispatchEvent(new Event('toggle')); // the browser tells of the opening by the page too
    await widen(false);

    expect(folds().map((d) => d.open)).toEqual([true, false]);
    expect(root.querySelector('app-admin-notices')).toBe(notices);
  });
});
