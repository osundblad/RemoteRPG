import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../core/api.service';
import { AdminUser, AuthStatus, ServerRole } from '../core/models';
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

async function render(role: ServerRole | Error, list: AdminUser[] | Error = users) {
  const status: AuthStatus | Error =
    role instanceof Error
      ? role
      : {
          loginRequired: true,
          canHost: true,
          email: 'me@example.com',
          role,
          displayName: 'me@example.com',
        };
  const updateUser = vi.fn((id: string, change: Partial<AdminUser>): Observable<AdminUser> =>
    of({ ...users.find((u) => u.id === id)!, ...change }),
  );
  TestBed.configureTestingModule({
    providers: [
      {
        provide: ApiService,
        useValue: {
          authStatus: () => (status instanceof Error ? throwError(() => status) : of(status)),
          adminUsers: () => (list instanceof Error ? throwError(() => list) : of(list)),
          updateUser,
          backupStatus: () =>
            of({
              destination: 'GOOGLE_DRIVE',
              running: true,
              googleDriveAvailable: true,
              requested: false,
              seenAt: null,
              last: null,
            }),
        },
      },
      provideRouter([]),
    ],
  });
  const fixture = TestBed.createComponent(AdminUsersPage);
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const row = (email: string) =>
    [...root.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes(email))!;
  /** The buttons that change a user, Rename (which every row has) left out. */
  const buttons = (email: string) =>
    [...row(email).querySelectorAll('button')]
      .map((b) => b.textContent?.trim())
      .filter((label) => label !== 'Rename');
  return { fixture, root, row, buttons, updateUser };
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
    const { buttons } = await render('ADMIN');

    expect(buttons('new@example.com')).toEqual(['Approve', 'Block']);
    expect(buttons('player@example.com')).toEqual(['Block']);
    expect(buttons('helper@example.com')).toEqual([]);
    expect(buttons('root@example.com')).toEqual([]);
    expect(buttons('me@example.com')).toEqual([]);
  });

  it('lists the users but offers no changes while the server cannot say who is looking', async () => {
    const { root, buttons } = await render(new Error('offline'));

    expect(root.querySelectorAll('tbody tr')).toHaveLength(users.length);
    expect(buttons('new@example.com')).toEqual([]);
    expect(buttons('player@example.com')).toEqual([]);
  });

  it('lets a superadmin make and unmake admins too', async () => {
    const { buttons } = await render('SUPERADMIN');

    expect(buttons('player@example.com')).toEqual(['Block', 'Make admin']);
    expect(buttons('helper@example.com')).toEqual(['Block', 'Unmake admin']);
    expect(buttons('new@example.com')).toEqual(['Approve', 'Block']);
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

    expect(updateUser).toHaveBeenCalledWith('new@example.com', { status: 'APPROVED' });
    expect(row('new@example.com').textContent).toContain('Approved');
  });

  it('lets an admin rename anyone, themselves and superadmins included', async () => {
    const { fixture, row, updateUser } = await render('ADMIN');
    expect(
      row('root@example.com').querySelector('[aria-label="Rename root@example.com"]'),
    ).not.toBeNull();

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

  it('says so when the users cannot be loaded', async () => {
    const { root } = await render('USER', new Error('403'));

    expect(root.textContent).toContain('Could not load the users');
  });
});
