import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { errorText } from '../core/generator-api.service';
import { AdminUser, AuthStatus, SignInProvider, UserStatus } from '../core/models';
import { PageHeader } from '../ui/page-header';

const METHOD_LABELS: Record<SignInProvider, string> = {
  GOOGLE: 'Google',
  DISCORD: 'Discord',
  TELEGRAM: 'Telegram',
};

const STATUS_LABELS: Record<UserStatus, string> = {
  PENDING: 'Waiting for approval',
  APPROVED: 'Approved',
  BLOCKED: 'Blocked',
};

/**
 * The users who signed in (with Google, Discord or Telegram), for admins and superadmins (see AccessControl.md): approve, block and unblock
 * them; a superadmin also makes and unmakes admins. The server decides what each may do; the page only offers it.
 */
@Component({
  selector: 'app-admin-users-page',
  imports: [PageHeader, DatePipe],
  template: `
    <main class="page">
      <app-page-header
        heading="Users"
        subtitle="People who signed in. New users wait for an admin's approval before they can run games."
      />

      @if (error(); as message) {
        <p class="error" role="alert">{{ message }}</p>
      }

      @if (loading()) {
        <p class="empty">Loading users...</p>
      } @else if (users().length === 0) {
        <p class="empty">Nobody has signed in yet.</p>
      } @else {
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>User</th>
                <th>Signs in with</th>
                <th>Status</th>
                <th>Role</th>
                <th>Last signed in</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (user of users(); track user.id) {
                <tr [class.pending]="user.status === 'PENDING'">
                  <td>
                    @if (renaming() === user.id) {
                      <form
                        class="rename"
                        (submit)="$event.preventDefault(); rename(user, nameField.value)"
                      >
                        <input
                          #nameField
                          maxlength="50"
                          [attr.aria-label]="'New name for ' + user.displayName"
                          [value]="user.displayName"
                        />
                        <button type="submit" class="small" [disabled]="busy()">Save</button>
                        <button type="button" class="small" (click)="renaming.set(null)">
                          Cancel
                        </button>
                      </form>
                    } @else {
                      <strong>{{ user.displayName }}</strong>
                      <button
                        type="button"
                        class="link"
                        [attr.aria-label]="'Rename ' + user.displayName"
                        (click)="renaming.set(user.id)"
                      >
                        Rename
                      </button>
                    }
                    @if (user.email) {
                      <span class="muted">{{ user.email }}</span>
                    }
                  </td>
                  <td>{{ methodsText(user) }}</td>
                  <td>{{ user.superadmin ? 'Approved' : statusLabels[user.status] }}</td>
                  <td>{{ user.superadmin ? 'Superadmin' : user.admin ? 'Admin' : 'User' }}</td>
                  <td>{{ user.lastSignedInAt | date: 'yyyy-MM-dd HH:mm' }}</td>
                  <td>
                    @if (changeable(user)) {
                      <div class="actions">
                        @if (user.status !== 'APPROVED') {
                          <button
                            type="button"
                            class="small"
                            [disabled]="busy()"
                            [attr.aria-label]="'Approve ' + label(user)"
                            (click)="update(user, { status: 'APPROVED' })"
                          >
                            {{ user.status === 'BLOCKED' ? 'Unblock' : 'Approve' }}
                          </button>
                        }
                        @if (user.status !== 'BLOCKED') {
                          <button
                            type="button"
                            class="small danger"
                            [disabled]="busy()"
                            [attr.aria-label]="'Block ' + label(user)"
                            (click)="update(user, { status: 'BLOCKED' })"
                          >
                            Block
                          </button>
                        }
                        @if (superadmin() && user.status === 'APPROVED') {
                          <button
                            type="button"
                            class="small"
                            [disabled]="busy()"
                            [attr.aria-label]="
                              (user.admin ? 'Unmake admin ' : 'Make admin ') + label(user)
                            "
                            (click)="update(user, { admin: !user.admin })"
                          >
                            {{ user.admin ? 'Unmake admin' : 'Make admin' }}
                          </button>
                        }
                      </div>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </main>
  `,
  styles: `
    .page {
      max-width: var(--page-width);
      margin: 0 auto;
      padding: var(--space-xl) var(--space-lg);
    }
    .table-wrap {
      overflow-x: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      background: var(--panel);
    }
    th,
    td {
      padding: var(--space-sm) var(--space-md);
      border-bottom: 1px solid var(--border);
      text-align: left;
      white-space: nowrap;
    }
    th {
      color: var(--muted);
      font-size: var(--text-sm);
      font-weight: 600;
    }
    tr.pending td:first-child {
      border-left: 3px solid var(--accent);
    }
    .rename {
      display: flex;
      gap: var(--space-xs);
    }
    button.link {
      padding: 0 var(--space-xs);
      border: none;
      background: none;
      color: var(--accent);
      font-size: var(--text-sm);
      text-decoration: underline;
      cursor: pointer;
    }
    .muted {
      display: block;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .actions {
      display: flex;
      gap: var(--space-xs);
      justify-content: flex-end;
    }
    .empty {
      color: var(--muted);
    }
    .error {
      color: var(--error);
      white-space: pre-line;
    }
  `,
})
export class AdminUsersPage implements OnInit {
  private readonly api = inject(ApiService);

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly users = signal<AdminUser[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Who is looking: their role decides what is offered, their email that they cannot change themselves. */
  private readonly viewer = signal<AuthStatus | null>(null);
  protected readonly superadmin = computed(() => this.viewer()?.role === 'SUPERADMIN');

  async ngOnInit(): Promise<void> {
    try {
      const [viewer, users] = await Promise.all([
        firstValueFrom(this.api.authStatus()),
        firstValueFrom(this.api.adminUsers()),
      ]);
      this.viewer.set(viewer);
      this.users.set(users);
    } catch (e) {
      this.error.set(errorText(e, 'Could not load the users. Only admins can see them.'));
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Whether the viewer may change the user: never a superadmin (named in the configuration) or themselves; an admin
   * only as a superadmin.
   */
  protected changeable(user: AdminUser): boolean {
    const viewer = this.viewer();
    return (
      !user.superadmin &&
      !!viewer &&
      !this.isViewer(user, viewer) &&
      (!user.admin || this.superadmin())
    );
  }

  /** How a user is shown: by their display name. */
  protected label(user: AdminUser): string {
    return user.displayName;
  }

  /** The user being renamed, or null. */
  protected readonly renaming = signal<string | null>(null);

  /** Admins rename anyone; their name in the campaigns they are in changes too. */
  protected async rename(user: AdminUser, name: string): Promise<void> {
    await this.update(user, { displayName: name });
    if (!this.error()) {
      this.renaming.set(null);
    }
  }

  protected methodsText(user: AdminUser): string {
    return user.methods.map((m) => METHOD_LABELS[m]).join(', ');
  }

  /** Whether the user is the viewer, by the display name they are shown by. */
  private isViewer(user: AdminUser, viewer: AuthStatus): boolean {
    return user.displayName === viewer.displayName;
  }

  protected async update(
    user: AdminUser,
    change: { status?: UserStatus; admin?: boolean; displayName?: string },
  ): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const updated = await firstValueFrom(this.api.updateUser(user.id, change));
      this.users.update((users) => users.map((u) => (u.id === updated.id ? updated : u)));
    } catch (e) {
      this.error.set(errorText(e, `Could not change ${this.label(user)}.`));
    } finally {
      this.busy.set(false);
    }
  }
}
