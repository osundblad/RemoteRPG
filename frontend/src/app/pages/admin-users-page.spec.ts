import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from '../core/api.service';
import { AdminUser, AuthStatus, ServerRole } from '../core/models';
import { AdminUsersPage } from './admin-users-page';

const user = (email: string, extra: Partial<AdminUser> = {}): AdminUser => ({
  id: email,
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
  user('new@example.com', { status: 'PENDING', name: 'New Person' }),
  user('player@example.com'),
  user('helper@example.com', { admin: true }),
  user('root@example.com', { superadmin: true }),
  user('me@example.com', { admin: true }),
];

async function render(role: ServerRole, list: AdminUser[] | Error = users) {
  const status: AuthStatus = { loginRequired: true, canHost: true, email: 'me@example.com', role };
  const updateUser = vi.fn((id: string, change: Partial<AdminUser>) =>
    of({ ...users.find((u) => u.id === id)!, ...change }),
  );
  TestBed.configureTestingModule({
    providers: [
      {
        provide: ApiService,
        useValue: {
          authStatus: () => of(status),
          adminUsers: () => (list instanceof Error ? throwError(() => list) : of(list)),
          updateUser,
        },
      },
      { provide: Router, useValue: { navigate: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(AdminUsersPage);
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const row = (email: string) =>
    [...root.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes(email))!;
  const buttons = (email: string) =>
    [...row(email).querySelectorAll('button')].map((b) => b.textContent?.trim());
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
      user('tg', { email: null, name: 'Tove Telegram', methods: ['TELEGRAM'], status: 'PENDING' }),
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

  it('lets a superadmin make and unmake admins too', async () => {
    const { buttons } = await render('SUPERADMIN');

    expect(buttons('player@example.com')).toEqual(['Block', 'Make admin']);
    expect(buttons('helper@example.com')).toEqual(['Block', 'Unmake admin']);
    expect(buttons('new@example.com')).toEqual(['Approve', 'Block']);
  });

  it('approves a user and shows the change', async () => {
    const { fixture, row, updateUser } = await render('ADMIN');

    (row('new@example.com').querySelector('button') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    expect(updateUser).toHaveBeenCalledWith('new@example.com', { status: 'APPROVED' });
    expect(row('new@example.com').textContent).toContain('Approved');
  });

  it('says so when the users cannot be loaded', async () => {
    const { root } = await render('USER', new Error('403'));

    expect(root.textContent).toContain('Could not load the users');
  });
});
