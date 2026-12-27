import { formatDate } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import {
  AccountDeletionPreview,
  AdminUser,
  AuthStatus,
  ServerRole,
  SignInWay,
} from '../core/models';
import { signInWay } from '../../testing/sign-in-ways';
import { ConfirmService } from '../ui/confirm';
import { NoticeService } from '../ui/notices';
import { AdminUsersPage } from './admin-users-page';

const user = (email: string, extra: Partial<AdminUser> = {}): AdminUser => ({
  id: email,
  displayName: email,
  email,
  name: null,
  status: 'APPROVED',
  admin: false,
  superadmin: false,
  createdAt: '2026-11-18T08:00:00Z',
  lastSignedInAt: '2026-11-18T08:00:00Z',
  methods: ['GOOGLE'],
  ...extra,
});

const users: AdminUser[] = [
  user('new@example.com', { status: 'PENDING', displayName: 'New Person' }),
  user('player@example.com'),
  user('helper@example.com', { admin: true }),
  user('root@example.com', { superadmin: true }),
  user('me@example.com', { admin: true }),
];

async function render(
  role: ServerRole | Error,
  list: AdminUser[] | Error = users,
  adminUsers?: () => Observable<AdminUser[]>,
) {
  const status: AuthStatus | Error =
    role instanceof Error
      ? role
      : {
          loginRequired: true,
          canHost: true,
          email: 'me@example.com',
          role,
          displayName: 'me@example.com',
          userId: 'me@example.com',
        };
  const updateUser = vi.fn((id: string, change: Partial<AdminUser>): Observable<AdminUser> =>
    of({ ...users.find((u) => u.id === id)!, ...change }),
  );
  const userDeletion = vi.fn((id: string): Observable<AccountDeletionPreview> =>
    of({
      displayName: id,
      ownedCampaigns: ['Their game'],
      sharedCampaigns: [],
      trashedCampaigns: [],
      otherCampaigns: [],
      tableProjects: [],
    }),
  );
  const deleteUser = vi.fn((_id: string, _shared: string | null): Observable<void> =>
    of(undefined),
  );
  TestBed.configureTestingModule({
    providers: [
      ...provideApi({
        authStatus: () => (status instanceof Error ? throwError(() => status) : of(status)),
        adminUsers:
          adminUsers ?? (() => (list instanceof Error ? throwError(() => list) : of(list))),
        updateUser,
        userDeletion,
        deleteUser,
        siteNotices: () => of([]),
        adminMessages: () => of({ bot: true, connected: true, outages: true }),
        backupStatus: () =>
          of({
            destination: 'GOOGLE_DRIVE',
            running: true,
            googleDriveAvailable: true,
            requested: false,
            seenAt: null,
            last: null,
          }),
      }),
      provideRouter([]),
    ],
  });
  const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
  const fixture = TestBed.createComponent(AdminUsersPage);
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const row = (email: string) =>
    [...root.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes(email))!;
  /** The buttons that change a user, Rename left out. */
  const buttons = (email: string) =>
    [...row(email).querySelectorAll('button')]
      .map((b) => b.textContent?.trim())
      .filter((label) => label !== 'Rename');
  /** Presses the button with the label on the user's row, and waits for what it does. */
  const press = async (email: string, label: string) => {
    row(email).querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  return { fixture, root, row, buttons, press, ask, updateUser, userDeletion, deleteUser };
}

describe('AdminUsersPage', () => {
  it('lists the users with their status and role', async () => {
    const { row } = await render('ADMIN');

    expect(row('new@example.com').textContent).toContain('Waiting for approval');
    expect(row('new@example.com').textContent).toContain('New Person');
    expect(row('helper@example.com').textContent).toContain('Admin');
    expect(row('root@example.com').textContent).toContain('Superadmin');
  });

  it('shows how each signs in, and someone without an email by their name', async () => {
    const { row } = await render('ADMIN', [
      ...users,
      user('tg', {
        email: null,
        name: 'Tove',
        displayName: 'Tove Telegram',
        methods: ['TELEGRAM'],
        status: 'PENDING',
      }),
      user('both@example.com', { methods: ['GOOGLE', 'DISCORD'] }),
    ]);

    expect(row('Tove Telegram').textContent).toContain('Telegram');
    expect(
      row('Tove Telegram').querySelector('[aria-label="Approve Tove Telegram"]'),
    ).not.toBeNull();
    expect(row('both@example.com').textContent).toContain('Google, Discord');
  });

  it('lets an admin approve and block users, but not change admins, superadmins or themselves', async () => {
    const { row, buttons } = await render('ADMIN');

    expect(buttons('new@example.com')).toEqual(['Approve', 'Block', 'Delete']);
    expect(buttons('player@example.com')).toEqual(['Block', 'Delete']);
    expect(row('player@example.com').querySelector('.why')).toBeNull();
  });

  it.each<[ServerRole, string, string]>([
    ['ADMIN', 'root@example.com', "Superadmins are set in the server's configuration"],
    ['SUPERADMIN', 'root@example.com', "Superadmins are set in the server's configuration"],
    ['ADMIN', 'me@example.com', 'Delete your own account on the home page'],
    ['ADMIN', 'helper@example.com', 'Only a superadmin can rename, block or delete an admin'],
  ])('shows %s a gray Delete on the row of %s, and why', async (role, email, why) => {
    const { row, buttons } = await render(role);

    expect(buttons(email)).toEqual(['Delete']);
    expect(
      row(email).querySelector<HTMLButtonElement>(`[aria-label="Delete ${email}"]`)!.disabled,
    ).toBe(true);
    expect(row(email).querySelector('.why')?.textContent).toBe(why);
  });

  it("says of a superadmin's own row what it says of any superadmin's", async () => {
    const { row } = await render('SUPERADMIN', [user('me@example.com', { superadmin: true })]);

    expect(row('me@example.com').querySelector('.why')?.textContent).toBe(
      "Superadmins are set in the server's configuration",
    );
  });

  it('lists the users but offers no changes while the server cannot say who is looking', async () => {
    const { root, buttons } = await render(new Error('offline'));

    expect(root.querySelectorAll('tbody tr')).toHaveLength(users.length);
    expect(buttons('new@example.com')).toEqual([]);
    expect(buttons('player@example.com')).toEqual([]);
  });

  it('lets a superadmin make and unmake admins too', async () => {
    const { buttons } = await render('SUPERADMIN');

    expect(buttons('player@example.com')).toEqual(['Make admin', 'Block', 'Delete']);
    expect(buttons('helper@example.com')).toEqual(['Unmake admin', 'Block', 'Delete']);
    expect(buttons('new@example.com')).toEqual(['Approve', 'Block', 'Delete']);
  });

  it('offers Unblock where Block stands, called so to a screen reader too', async () => {
    const blocked = user('gone@example.com', { status: 'BLOCKED' });
    const { buttons, press, ask, updateUser } = await render('SUPERADMIN', [...users, blocked]);

    expect(buttons('gone@example.com')).toEqual(['Unblock', 'Delete']);
    await press('gone@example.com', 'Unblock gone@example.com');

    expect(ask).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith('gone@example.com', {
      status: 'APPROVED',
      shownStatus: 'BLOCKED',
    });
  });

  it.each([
    ['Make admin', 'Make player@example.com an admin?', { admin: true }],
    ['Block', 'Block player@example.com?', { status: 'BLOCKED' }],
  ])('asks before %s, and does nothing when that is canceled', async (label, heading, change) => {
    const { press, ask, updateUser } = await render('SUPERADMIN');

    ask.mockResolvedValueOnce(false);
    await press('player@example.com', `${label} player@example.com`);
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ heading, confirmLabel: label }));
    expect(updateUser).not.toHaveBeenCalled();

    await press('player@example.com', `${label} player@example.com`);
    expect(updateUser).toHaveBeenCalledExactlyOnceWith('player@example.com', change);
  });

  it.each(['Make admin', 'Block'])(
    'says before %s how they sign in, as another may have a name that looks the same',
    async (label) => {
      const twins = [
        user('erik@example.com', { displayName: 'Erik', methods: ['GOOGLE', 'DISCORD'] }),
        user('tg', { displayName: 'Er\u0456k', email: null, methods: ['TELEGRAM'] }),
      ];
      const { root, ask } = await render('SUPERADMIN', twins);

      for (const [name, signsIn] of [
        ['Erik', 'Signs in as erik@example.com (Google, Discord).'],
        ['Er\u0456k', 'Signs in with Telegram, first on '],
      ]) {
        ask.mockResolvedValueOnce(false);
        root.querySelector<HTMLButtonElement>(`[aria-label="${label} ${name}"]`)!.click();
        expect(ask).toHaveBeenLastCalledWith(
          expect.objectContaining({ message: expect.stringContaining(signsIn) }),
        );
      }
    },
  );

  it('says what an admin may do before making one', async () => {
    const { press, ask } = await render('SUPERADMIN');

    await press('player@example.com', 'Make admin player@example.com');

    expect(ask.mock.lastCall![0].message).toBe(
      'Signs in as player@example.com (Google). Admins can approve, rename, block and delete users, see, ' +
        "rename, delete and hand over every campaign (to themselves too), change every campaign's pictures and the " +
        'image library, and put up notices.',
    );
  });

  it.each([
    [
      'player@example.com',
      'player@example.com',
      'Unblocking later does not bring back an admin role or the extra ways to sign in they added.',
    ],
    [
      'new@example.com',
      'New Person',
      'Unblocking later approves them, but does not bring back the extra ways to sign in they added.',
    ],
  ])('says before blocking %s (%s) what unblocking will do', async (email, name, unblocking) => {
    const { press, ask } = await render('ADMIN');

    await press(email, `Block ${name}`);

    expect(ask.mock.lastCall![0].message).toBe(
      `Signs in as ${email} (Google). They are signed out everywhere at once. ${unblocking}`,
    );
  });

  it('tells two users without an email and with names that look the same by when they first signed in', async () => {
    const known = '2026-03-01T10:15:00Z';
    const lookalike = '2026-12-22T21:40:00Z';
    const telegram = { email: null, methods: ['TELEGRAM' as const] };
    const { root, ask } = await render('SUPERADMIN', [
      user('tg1', { ...telegram, displayName: 'Erik', createdAt: known }),
      user('tg2', { ...telegram, displayName: 'Er\u0456k', createdAt: lookalike }),
    ]);

    for (const [name, createdAt] of [
      ['Erik', known],
      ['Er\u0456k', lookalike],
    ]) {
      ask.mockResolvedValueOnce(false);
      root.querySelector<HTMLButtonElement>(`[aria-label="Block ${name}"]`)!.click();
      const first = formatDate(createdAt, 'yyyy-MM-dd HH:mm', 'en-US');
      expect(ask.mock.lastCall![0].message).toContain(`Signs in with Telegram, first on ${first}.`);
    }
  });

  it('says that a user another admin has blocked meanwhile was not approved, and shows them blocked', async () => {
    const blocked = users.map((u) =>
      u.status === 'PENDING' ? { ...u, status: 'BLOCKED' as const } : u,
    );
    const adminUsers = vi.fn(() => of(users));
    const { root, press, buttons, updateUser } = await render('ADMIN', users, adminUsers);
    const message = 'New Person has been blocked meanwhile, and stays blocked';
    updateUser.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 409, error: { message } })),
    );
    adminUsers.mockReturnValueOnce(of(blocked));

    await press('new@example.com', 'Approve New Person');

    expect(updateUser).toHaveBeenCalledWith('new@example.com', {
      status: 'APPROVED',
      shownStatus: 'PENDING',
    });
    expect(root.querySelector('.problem')?.textContent).toContain(message);
    expect(buttons('new@example.com')).toEqual(['Unblock', 'Delete']);
  });

  it('says on the page why a rename failed when the user is gone, as their row goes', async () => {
    const adminUsers = vi.fn(() => of(users));
    const { fixture, root, updateUser } = await render('SUPERADMIN', users, adminUsers);
    updateUser.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 404, error: { message: 'No such user' } })),
    );
    adminUsers.mockReturnValueOnce(of(users.filter((u) => u.id !== 'player@example.com')));

    root.querySelector<HTMLButtonElement>('[aria-label="Rename player@example.com"]')!.click();
    fixture.detectChanges();
    root
      .querySelector('app-inline-edit form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    expect(root.querySelector('tbody')!.textContent).not.toContain('player@example.com');
    expect(root.querySelector('.problem')?.textContent).toContain('No such user');
  });

  it.each([400, 404])(
    'loads the users again when one changed or went while the question was open (%s)',
    async (status) => {
      const adminUsers = vi.fn(() => of(users));
      const { press, updateUser } = await render('SUPERADMIN', users, adminUsers);
      updateUser.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status })));

      await press('player@example.com', 'Make admin player@example.com');

      expect(adminUsers).toHaveBeenCalledTimes(2);
    },
  );

  it('unmakes an admin at once', async () => {
    const { press, ask, updateUser } = await render('SUPERADMIN');

    await press('helper@example.com', 'Unmake admin helper@example.com');

    expect(ask).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith('helper@example.com', { admin: false });
  });

  it("deletes a user's account once the admin has typed their name, and drops them from the list", async () => {
    const { fixture, root, row, userDeletion, deleteUser } = await render('ADMIN');
    row('player@example.com')
      .querySelector<HTMLButtonElement>('[aria-label="Delete player@example.com"]')!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();

    const dialog = root.querySelector('app-delete-account-dialog')!;
    expect(userDeletion).toHaveBeenCalledWith('player@example.com');
    expect(dialog.textContent).toContain("Delete player@example.com's account?");
    expect(dialog.textContent).toContain('Their game');
    const field = dialog.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
    field.value = 'player@example.com';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...dialog.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Delete account')!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(deleteUser).toHaveBeenCalledWith('player@example.com', null);
    expect(root.textContent).not.toContain('player@example.com');
    expect(root.querySelector('app-delete-account-dialog')).toBeNull();
  });

  it('asks what becomes of a campaign somebody joined meanwhile, when the server refuses', async () => {
    const { fixture, root, row, userDeletion, deleteUser } = await render('ADMIN');
    deleteUser.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 409, error: { message: 'Others are in it' } }),
      ),
    );
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    row('player@example.com')
      .querySelector<HTMLButtonElement>('button[aria-label^="Delete"]')!
      .click();
    await settle();
    const dialog = root.querySelector('app-delete-account-dialog')!;
    expect(dialog.querySelector('.shared')).toBeNull();
    userDeletion.mockReturnValue(
      of({
        displayName: 'player@example.com',
        ownedCampaigns: [],
        sharedCampaigns: [{ name: 'The River', players: 1, gameMasters: [], offeredTo: null }],
        trashedCampaigns: [],
        otherCampaigns: [],
        tableProjects: [],
      }),
    );
    const field = dialog.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
    field.value = 'player@example.com';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...dialog.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Delete account')!
      .click();
    await settle();
    await settle();

    expect(dialog.querySelector('.shared')?.textContent).toContain('The River: 1 player');
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('Others are in it');
  });

  it('keeps the user, and says why, when the server refuses to delete them', async () => {
    const { fixture, root, row, deleteUser } = await render('ADMIN');
    deleteUser.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 403, error: { message: 'No' } })),
    );
    row('player@example.com')
      .querySelector<HTMLButtonElement>('[aria-label="Delete player@example.com"]')!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();
    const dialog = root.querySelector('app-delete-account-dialog')!;
    const field = dialog.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
    field.value = 'player@example.com';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...dialog.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Delete account')!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(row('player@example.com')).toBeDefined();
    expect(root.querySelector('app-delete-account-dialog [role="alert"]')).not.toBeNull();
  });

  it('offers every admin the notices on the home page, also when the users cannot be loaded', async () => {
    expect((await render('ADMIN')).root.querySelector('app-admin-notices')).not.toBeNull();
    TestBed.resetTestingModule();
    expect(
      (await render('ADMIN', new Error('offline'))).root.querySelector('app-admin-notices'),
    ).not.toBeNull();
    TestBed.resetTestingModule();
    expect(
      (await render('USER', new Error('refused'))).root.querySelector('app-admin-notices'),
    ).toBeNull();
  });

  it('keeps a notice being written when changing a user fails', async () => {
    const { fixture, root, row, updateUser } = await render('ADMIN');
    await new Promise((resolve) => setTimeout(resolve)); // the notices read
    fixture.detectChanges();
    [...root.querySelectorAll<HTMLButtonElement>('app-admin-notices button')]
      .find((b) => b.textContent?.trim() === 'Add notice')!
      .click();
    fixture.detectChanges();
    const field = root.querySelector<HTMLTextAreaElement>('app-notice-form textarea')!;
    field.value = 'Restart at 18:00';
    field.dispatchEvent(new Event('input'));

    updateUser.mockReturnValueOnce(throwError(() => new Error('offline')));
    (
      row('new@example.com').querySelector('[aria-label="Approve New Person"]') as HTMLButtonElement
    ).click();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    expect(root.querySelector('.problem[role="alert"]')).not.toBeNull();
    expect(root.querySelector('app-notice-form textarea')).toBe(field);
    expect(field.value).toBe('Restart at 18:00');
  });

  it('offers an admin their own Telegram messages, and nobody else', async () => {
    expect((await render('ADMIN')).root.querySelector('app-admin-messages')).not.toBeNull();
    TestBed.resetTestingModule();
    expect(
      (await render('USER', new Error('refused'))).root.querySelector('app-admin-messages'),
    ).toBeNull();
  });

  it('shows the backups to superadmins only', async () => {
    expect((await render('SUPERADMIN')).root.querySelector('app-admin-backups')).not.toBeNull();
    TestBed.resetTestingModule();
    expect((await render('ADMIN')).root.querySelector('app-admin-backups')).toBeNull();
  });

  it('approves a user and shows the change', async () => {
    const { fixture, row, updateUser } = await render('ADMIN');

    (
      row('new@example.com').querySelector('[aria-label="Approve New Person"]') as HTMLButtonElement
    ).click();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    expect(updateUser).toHaveBeenCalledWith('new@example.com', {
      status: 'APPROVED',
      shownStatus: 'PENDING',
    });
    expect(row('new@example.com').textContent).toContain('Approved');
  });

  it.each<[ServerRole, string[]]>([
    ['ADMIN', ['New Person', 'player@example.com', 'me@example.com']],
    ['SUPERADMIN', ['New Person', 'player@example.com', 'helper@example.com', 'me@example.com']],
  ])('offers %s to rename only whom they may', async (role, names) => {
    const { root, row } = await render(role);

    expect(
      [...root.querySelectorAll('[aria-label^="Rename "]')].map((b) =>
        b.getAttribute('aria-label')!.slice('Rename '.length),
      ),
    ).toEqual(names);
    expect(row('root@example.com').querySelector('strong')?.textContent).toBe('root@example.com');
  });

  it('says that a rename is uncertain when its answer is lost and the user was made an admin meanwhile', async () => {
    const madeAdmin = users.map((u) => (u.id === 'player@example.com' ? { ...u, admin: true } : u));
    const adminUsers = vi
      .fn<() => Observable<AdminUser[]>>()
      .mockReturnValueOnce(of(users))
      .mockReturnValue(of(madeAdmin));
    const { row, press, updateUser } = await render('ADMIN', users, adminUsers);
    updateUser.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));
    await press('player@example.com', 'Rename player@example.com');
    const form = row('player@example.com').querySelector('form')!;
    form.querySelector('input')!.value = 'Pip';

    form.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));

    const told = TestBed.inject(NoticeService)
      .notices()
      .map((n) => n.text);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(/^Renaming player@example\.com: .*not certain whether/);
  });

  it.each([
    [
      'made an admin',
      users.map((u) => (u.id === 'player@example.com' ? { ...u, admin: true } : u)),
    ],
    ['deleted', users.filter((u) => u.id !== 'player@example.com')],
  ])('ends an open rename when a new list has its user %s', async (_, list) => {
    const adminUsers = vi
      .fn<() => Observable<AdminUser[]>>()
      .mockReturnValueOnce(of(users))
      .mockReturnValueOnce(of(list))
      .mockReturnValue(of(users));
    const { fixture, row, press, updateUser } = await render('ADMIN', users, adminUsers);
    updateUser.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    await press('player@example.com', 'Rename player@example.com');
    expect(row('player@example.com').querySelector('form')).not.toBeNull();

    await press('new@example.com', 'Approve New Person');
    // The user as before in the next list: the field would show again, had the rename stayed open
    await press('new@example.com', 'Approve New Person');
    fixture.detectChanges();

    expect(adminUsers).toHaveBeenCalledTimes(3);
    expect(row('player@example.com').querySelector('form')).toBeNull();
  });

  it.each([
    [
      'made an admin',
      403,
      users.map((u) => (u.id === 'player@example.com' ? { ...u, admin: true } : u)),
    ],
    ['deleted', 404, users.filter((u) => u.id !== 'player@example.com')],
  ])(
    'ends an open rename when another change of its user finds them %s',
    async (_, status, list) => {
      const adminUsers = vi
        .fn<() => Observable<AdminUser[]>>()
        .mockReturnValueOnce(of(users))
        .mockReturnValueOnce(of(list))
        .mockReturnValue(of(users));
      const { row, press, updateUser } = await render('ADMIN', users, adminUsers);
      updateUser.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status })));
      updateUser.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
      await press('player@example.com', 'Rename player@example.com');

      await press('player@example.com', 'Block player@example.com');
      // The user as before in the next list: the field would show again, had the rename stayed open
      await press('new@example.com', 'Approve New Person');

      expect(adminUsers).toHaveBeenCalledTimes(3);
      expect(row('player@example.com').querySelector('form')).toBeNull();
    },
  );

  it('ends an open rename when its user is deleted', async () => {
    const { fixture, root, row, press, updateUser, deleteUser } = await render('ADMIN');
    updateUser.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    await press('player@example.com', 'Rename player@example.com');

    await press('player@example.com', 'Delete player@example.com');
    const field = root.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
    field.value = 'player@example.com';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...root.querySelectorAll<HTMLButtonElement>('app-delete-account-dialog button')]
      .find((b) => b.textContent?.trim() === 'Delete account')!
      .click();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    expect(deleteUser).toHaveBeenCalledTimes(1);
    expect(row('player@example.com')).toBeUndefined();
    // The user is in the next list all the same: the field would show again, had the rename stayed open
    await press('new@example.com', 'Approve New Person');

    expect(row('player@example.com').querySelector('form')).toBeNull();
  });

  it('ends a rename opened again while the canceled one was being saved, once its user is an admin', async () => {
    const madeAdmin = users.map((u) => (u.id === 'player@example.com' ? { ...u, admin: true } : u));
    const adminUsers = vi
      .fn<() => Observable<AdminUser[]>>()
      .mockReturnValueOnce(of(users))
      .mockReturnValueOnce(of(madeAdmin))
      .mockReturnValue(of(users));
    const { fixture, row, press, updateUser } = await render('ADMIN', users, adminUsers);
    const answer = new Subject<AdminUser>();
    updateUser.mockReturnValueOnce(answer);
    updateUser.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    await press('player@example.com', 'Rename player@example.com');
    const form = row('player@example.com').querySelector('form')!;
    form.querySelector('input')!.value = 'Pip';
    form.requestSubmit();
    [...form.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();
    fixture.detectChanges();
    await press('player@example.com', 'Rename player@example.com');
    expect(row('player@example.com').querySelector('form')).not.toBeNull();

    answer.error(new HttpErrorResponse({ status: 403 }));
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    // The user as before in the next list: the field would show again, had the rename stayed open
    await press('new@example.com', 'Approve New Person');

    expect(adminUsers).toHaveBeenCalledTimes(3);
    expect(row('player@example.com').querySelector('form')).toBeNull();
  });

  it('says why a rename was refused when the user was made an admin meanwhile, as its field goes', async () => {
    const madeAdmin = users.map((u) => (u.id === 'player@example.com' ? { ...u, admin: true } : u));
    const adminUsers = vi
      .fn<() => Observable<AdminUser[]>>()
      .mockReturnValueOnce(of(users))
      .mockReturnValue(of(madeAdmin));
    const { fixture, row, press, updateUser } = await render('ADMIN', users, adminUsers);
    const message = 'Only a superadmin can rename another admin';
    updateUser.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 403, error: { message } })),
    );
    await press('player@example.com', 'Rename player@example.com');

    row('player@example.com').querySelector('form')!.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    expect(row('player@example.com').querySelector('app-inline-edit')).toBeNull();
    expect(
      TestBed.inject(NoticeService)
        .notices()
        .map((n) => n.text),
    ).toEqual([`player@example.com was not renamed. ${message}`]);
  });

  it('renames a user in the table', async () => {
    const { fixture, row, updateUser } = await render('ADMIN');

    (
      row('player@example.com').querySelector(
        '[aria-label="Rename player@example.com"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    const field = row('player@example.com').querySelector(
      'input[aria-label="New name for player@example.com"]',
    ) as HTMLInputElement;
    field.value = 'Pip';
    (field.closest('form') as HTMLFormElement).requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    expect(updateUser).toHaveBeenCalledWith('player@example.com', { displayName: 'Pip' });
    expect(row('player@example.com').querySelector('strong')?.textContent).toBe('Pip');
    expect(row('player@example.com').querySelector('input')).toBeNull();
  });

  describe('renaming', () => {
    /** The page, attached so that the focus can be checked. */
    let attached: HTMLElement | undefined;

    async function open() {
      const page = await render('ADMIN');
      attached = page.root;
      document.body.appendChild(page.root);
      const renameButton = () =>
        page
          .row('player@example.com')
          .querySelector<HTMLButtonElement>('[aria-label="Rename player@example.com"]');
      const field = () =>
        page
          .row('player@example.com')
          .querySelector<HTMLInputElement>('input[aria-label="New name for player@example.com"]');
      renameButton()!.click();
      page.fixture.detectChanges();
      await page.fixture.whenStable();
      return { ...page, renameButton, field };
    }

    afterEach(() => attached?.remove());

    it('puts the cursor in the name, and Escape leaves it as it was with the focus back on Rename', async () => {
      const { fixture, field, renameButton, updateUser } = await open();
      expect(document.activeElement).toBe(field());

      field()!.value = 'Pip';
      field()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(field()).toBeNull();
      expect(updateUser).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(renameButton());
    });

    it('says under the name why the server refused it, keeping the name being typed', async () => {
      const { fixture, root, field, updateUser } = await open();
      updateUser.mockReturnValueOnce(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 400,
              error: { message: "Names that look like an admin's are only for admins" },
            }),
        ),
      );
      field()!.value = 'Admin';
      field()!.form!.requestSubmit();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();

      expect(field()!.value).toBe('Admin');
      expect(field()!.closest('td')?.querySelector('[role="alert"]')?.textContent).toContain(
        "Names that look like an admin's are only for admins",
      );
      expect(root.querySelector('main > .problem')).toBeNull();
    });
  });

  it("still knows the viewer's own row after they renamed themselves", async () => {
    const { fixture, row, buttons } = await render('SUPERADMIN');
    expect(buttons('me@example.com')).toEqual(['Delete']);

    (
      row('me@example.com').querySelector(
        '[aria-label="Rename me@example.com"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    const field = row('me@example.com').querySelector('input') as HTMLInputElement;
    field.value = 'Mia';
    field.form!.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    expect(row('me@example.com').querySelector('strong')?.textContent).toBe('Mia');
    // Gray, and no Block or Unmake admin on their own account
    expect(buttons('me@example.com')).toEqual(['Delete']);
    expect(row('me@example.com').querySelector('.why')).not.toBeNull();
  });

  it('loads the users again when a change is refused, so a row out of date is put right', async () => {
    const madeAdmin = users.map((u) => (u.id === 'player@example.com' ? { ...u, admin: true } : u));
    const adminUsers = vi
      .fn<() => Observable<AdminUser[]>>()
      .mockReturnValueOnce(of(users))
      .mockReturnValue(of(madeAdmin)); // another superadmin made the player an admin meanwhile
    const { fixture, root, row, buttons, updateUser } = await render('ADMIN', users, adminUsers);
    updateUser.mockReturnValueOnce(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 403,
            error: { message: 'Only a superadmin can change an admin' },
          }),
      ),
    );

    (
      row('player@example.com').querySelector(
        '[aria-label="Block player@example.com"]',
      ) as HTMLButtonElement
    ).click();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    expect(root.textContent).toContain('Only a superadmin can change an admin');
    expect(adminUsers).toHaveBeenCalledTimes(2);
    expect(row('player@example.com').textContent).toContain('Admin');
    expect(buttons('player@example.com')).toEqual(['Delete']); // gray
  });

  it('says so when the users cannot be loaded', async () => {
    const { root } = await render('USER', new Error('403'));

    expect(root.textContent).toContain('Could not load the users');
  });

  describe("a user's ways to sign in", () => {
    const both = user('two@example.com', { displayName: 'Two', methods: ['GOOGLE', 'TELEGRAM'] });
    const google = signInWay('GOOGLE', { email: 'two@example.com' });
    const telegram = signInWay('TELEGRAM', { name: 'Two' });

    async function open(
      removeUserSignInWay: (user: string, id: string) => Observable<void>,
      removes = true,
    ) {
      let left: SignInWay[] = [google, telegram];
      const { root, settle } = await renderWays([both, users[1]], {
        userSignInWays: () => of(left),
        removeUserSignInWay: (userId: string, id: string) => {
          const answer = removeUserSignInWay(userId, id);
          left = removes ? left.filter((way) => way.id !== id) : left;
          return answer;
        },
      });
      const press = async (label: string) => {
        [...root.querySelectorAll('button')]
          .find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label)!
          .click();
        await settle();
      };
      return { root, press };
    }

    it('are changed only where one can be removed', async () => {
      const { root } = await open(() => of(undefined));

      expect(
        [...root.querySelectorAll('.change-ways')].map((b) => b.getAttribute('aria-label')),
      ).toEqual(['Change how Two signs in']);
    });

    it.each([
      [true, "Google (two@example.com) removed from Two's account."],
      [
        false,
        "The server gave no answer, so it is not certain whether Google was removed from Two's account.",
      ],
    ])('are asked for again when the answer is lost (removed: %s)', async (removes, said) => {
      const lost = () =>
        throwError(
          () => new HttpErrorResponse({ status: 0, error: new TypeError('Failed to fetch') }),
        );
      const { root, press } = await open(lost, removes);
      await press('Change how Two signs in');
      await press('Remove Google, two@example.com');
      await press('Remove Google');

      const dialog = root.querySelector('app-sign-in-ways-dialog')!;
      expect(dialog.textContent).toContain(said);
      expect(dialog.querySelector('[role="alert"]') === null).toBe(removes);
    });

    it('are removed once the admin has said so, and the page says it', async () => {
      const remove = vi.fn((_: string, __: string) => of(undefined));
      const { root, press } = await open(remove);
      await press('Change how Two signs in');
      await press('Remove Google, two@example.com');
      expect(remove).not.toHaveBeenCalled();
      await press('Remove Google');

      expect(remove).toHaveBeenCalledExactlyOnceWith(both.id, google.id);
      expect(root.querySelector('app-sign-in-ways-dialog')?.textContent).toContain(
        "Google (two@example.com) removed from Two's account.",
      );
    });

    it('say why one could not be removed', async () => {
      const { root, press } = await open(() =>
        throwError(() => new HttpErrorResponse({ status: 403, error: { message: 'Not yours' } })),
      );
      await press('Change how Two signs in');
      await press('Remove Google, two@example.com');
      await press('Remove Google');

      expect(root.querySelector('app-sign-in-ways-dialog [role="alert"]')?.textContent).toContain(
        'Not yours',
      );
    });
  });
});

/** The page for an admin, with the users and what else the server answers. */
async function renderWays(list: AdminUser[], api: Record<string, unknown>) {
  TestBed.configureTestingModule({
    providers: [
      ...provideApi({
        authStatus: () =>
          of({ loginRequired: true, canHost: true, email: 'me@example.com', role: 'ADMIN' }),
        adminUsers: () => of(list),
        siteNotices: () => of([]),
        adminMessages: () => of({ bot: true, connected: true, outages: true }),
        ...api,
      }),
      provideRouter([]),
    ],
  });
  const fixture = TestBed.createComponent(AdminUsersPage);
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  await settle();
  return { root: fixture.nativeElement as HTMLElement, settle };
}
