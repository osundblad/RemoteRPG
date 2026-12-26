import { DatePipe, formatDate } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  inject,
  LOCALE_ID,
  OnInit,
  signal,
  viewChild,
  WritableSignal,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../core/admin-api.service';
import { errorText } from '../core/api-error';
import { AuthService } from '../core/auth.service';
import {
  AccountDeletionPreview,
  AdminUser,
  AuthStatus,
  SIGN_IN_LABELS,
  SignInWay,
  signInWayName,
  UserStatus,
} from '../core/models';
import { ConfirmService } from '../ui/confirm';
import { DeleteAccountDialog } from '../ui/delete-account-dialog';
import { InlineEdit } from '../ui/inline-edit';
import { PageHeader } from '../ui/page-header';
import { SignInWaysDialog } from '../ui/sign-in-ways-dialog';
import { AdminBackups } from './admin-backups';
import { AdminMessagesSection } from './admin-messages';
import { AdminNotices } from './admin-notices';
import { BOXED_TABLE_STYLES } from './page-styles';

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
  imports: [
    PageHeader,
    DatePipe,
    InlineEdit,
    AdminBackups,
    AdminMessagesSection,
    AdminNotices,
    DeleteAccountDialog,
    SignInWaysDialog,
  ],
  template: `
    <main class="page">
      <app-page-header
        heading="Users"
        subtitle="People who signed in. New users wait for an admin's approval before they can run games."
      />

      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }

      @if (loading()) {
        <p class="empty" role="status">Loading users...</p>
      } @else if (users().length === 0) {
        <p class="empty">Nobody has signed in yet.</p>
      } @else {
        <div class="table-wrap">
          <table class="data-table">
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
                    <app-inline-edit
                      buttonText="Rename"
                      [maxLength]="50"
                      [label]="'New name for ' + user.displayName"
                      [triggerLabel]="'Rename ' + user.displayName"
                      [value]="user.displayName"
                      [busy]="busy()"
                      [error]="renameError()"
                      [editing]="renaming() === user.id"
                      (editingChange)="startRename($event ? user.id : null)"
                      (save)="rename(user, $event)"
                      ><strong>{{ user.displayName }}</strong></app-inline-edit
                    >
                    @if (user.email) {
                      <span class="muted">{{ user.email }}</span>
                    }
                  </td>
                  <td>
                    {{ methodsText(user) }}
                    @if (changeable(user) && user.methods.length > 1) {
                      <button
                        type="button"
                        class="link change-ways"
                        [disabled]="busy()"
                        [attr.aria-label]="'Change how ' + label(user) + ' signs in'"
                        (click)="openWays(user)"
                      >
                        Change...
                      </button>
                    }
                  </td>
                  <td>{{ user.superadmin ? 'Approved' : statusLabels[user.status] }}</td>
                  <td>{{ user.superadmin ? 'Superadmin' : user.admin ? 'Admin' : 'User' }}</td>
                  <td>{{ user.lastSignedInAt | date: 'yyyy-MM-dd HH:mm' }}</td>
                  <td>
                    <!-- What varies comes first, so that Block and Delete stand in the same place on every row. -->
                    @if (whyNotDeleted(user); as why) {
                      <div class="actions">
                        <span class="why">{{ why }}</span>
                        <button
                          type="button"
                          class="small danger"
                          disabled
                          [attr.aria-label]="'Delete ' + label(user)"
                        >
                          Delete
                        </button>
                      </div>
                    } @else if (changeable(user)) {
                      <div class="actions">
                        @if (user.status === 'PENDING') {
                          <button
                            type="button"
                            class="small"
                            [disabled]="busy()"
                            [attr.aria-label]="'Approve ' + label(user)"
                            (click)="letIn(user)"
                          >
                            Approve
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
                            (click)="user.admin ? update(user, { admin: false }) : makeAdmin(user)"
                          >
                            {{ user.admin ? 'Unmake admin' : 'Make admin' }}
                          </button>
                        }
                        @if (user.status === 'BLOCKED') {
                          <button
                            type="button"
                            class="small"
                            [disabled]="busy()"
                            [attr.aria-label]="'Unblock ' + label(user)"
                            (click)="letIn(user)"
                          >
                            Unblock
                          </button>
                        } @else {
                          <button
                            type="button"
                            class="small danger"
                            [disabled]="busy()"
                            [attr.aria-label]="'Block ' + label(user)"
                            (click)="block(user)"
                          >
                            Block
                          </button>
                        }
                        <button
                          type="button"
                          class="small danger"
                          [disabled]="busy()"
                          [attr.aria-label]="'Delete ' + label(user)"
                          (click)="openDeletion(user)"
                        >
                          Delete
                        </button>
                      </div>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (signInWays(); as open) {
        <app-sign-in-ways-dialog
          [user]="label(open.user)"
          [ways]="open.ways"
          [busy]="busy()"
          [message]="open.message"
          [error]="open.error"
          (remove)="removeWay(open.user, $event)"
          (retry)="openWays(open.user)"
          (closed)="signInWays.set(null)"
        />
      }

      @if (deletion(); as open) {
        <app-delete-account-dialog
          [own]="false"
          [preview]="open.preview"
          [busy]="busy()"
          [error]="open.error"
          (confirmed)="deleteUser(open.user)"
          (canceled)="deletion.set(null)"
        />
      }

      <!-- Whatever went wrong with the users: a notice being written stays, and one that is up can come down. -->
      @if (!loading() && auth.isAdmin()) {
        <app-admin-notices />
        <app-admin-messages />
      }

      @if (superadmin()) {
        <app-admin-backups />
      }
    </main>
  `,
  styles: [
    BOXED_TABLE_STYLES,
    `
      tr.pending td:first-child {
        border-left: 3px solid var(--accent);
      }
      .muted {
        display: block;
        color: var(--muted);
      }
      .actions {
        display: flex;
        align-items: center;
        gap: var(--space-xs);
        justify-content: flex-end;
      }
      .why {
        max-width: 16rem;
        color: var(--muted);
        font-size: var(--text-xs);
        text-align: right;
        white-space: normal;
        text-wrap: balance;
      }
      .empty {
        color: var(--muted);
      }
      .problem {
        white-space: pre-line;
      }
    `,
  ],
})
export class AdminUsersPage implements OnInit {
  private readonly adminApi = inject(AdminApiService);
  private readonly confirm = inject(ConfirmService);
  private readonly locale = inject(LOCALE_ID);
  protected readonly auth = inject(AuthService);

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly users = signal<AdminUser[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Who is looking: their role decides what is offered, their id that they cannot change themselves. */
  private readonly viewer = this.auth.status;
  protected readonly superadmin = computed(() => this.viewer()?.role === 'SUPERADMIN');

  async ngOnInit(): Promise<void> {
    try {
      const [, users] = await Promise.all([
        this.auth.load(),
        firstValueFrom(this.adminApi.adminUsers()),
      ]);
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

  /**
   * Why the viewer cannot delete the user here, said beside the gray button; null when they can, or when the server
   * could not say who is looking.
   */
  protected whyNotDeleted(user: AdminUser): string | null {
    const viewer = this.viewer();
    if (user.superadmin) {
      return "Superadmins are set in the server's configuration";
    } else if (viewer && this.isViewer(user, viewer)) {
      return 'Delete your own account on the home page';
    } else if (viewer?.role === 'ADMIN' && user.admin) {
      return 'Only a superadmin can block or delete an admin';
    }
    return null;
  }

  /** How a user is shown: by their display name. */
  protected label(user: AdminUser): string {
    return user.displayName;
  }

  /** The user being renamed, or null. */
  protected readonly renaming = signal<string | null>(null);
  /** Why the last rename failed, shown under the name being typed. */
  protected readonly renameError = signal<string | null>(null);

  /** Opens a user's name for changing, or closes it (null), without the last refusal. */
  protected startRename(userId: string | null): void {
    this.renaming.set(userId);
    this.renameError.set(null);
  }

  /** Admins rename anyone; their name in the campaigns they are in changes too. */
  protected async rename(user: AdminUser, name: string): Promise<void> {
    if (await this.update(user, { displayName: name }, this.renameError)) {
      this.renaming.set(null);
    }
  }

  /**
   * Approves or unblocks the user, unless another admin has changed their status since the list was loaded: one just
   * blocked is not let in again.
   */
  protected async letIn(user: AdminUser): Promise<void> {
    await this.update(user, { status: 'APPROVED', shownStatus: user.status });
  }

  /**
   * Makes the user an admin, once the superadmin has confirmed it: the button stands where Approve was until the user
   * was approved, so a second click there must not do it.
   */
  protected async makeAdmin(user: AdminUser): Promise<void> {
    const sure = await this.confirm.ask({
      heading: `Make ${this.label(user)} an admin?`,
      message:
        this.signsInAs(user) +
        ' Admins can approve, rename, block and delete users, see, delete and hand over every campaign ' +
        "(to themselves too), change every campaign's pictures and the image library, and put up notices.",
      confirmLabel: 'Make admin',
    });
    if (sure) {
      await this.update(user, { admin: true });
    }
  }

  /** Blocks the user, once the admin has confirmed it: unblocking does not bring back all that it takes. */
  protected async block(user: AdminUser): Promise<void> {
    const sure = await this.confirm.ask({
      heading: `Block ${this.label(user)}?`,
      message:
        `${this.signsInAs(user)} They are signed out everywhere at once. ` +
        (user.status === 'PENDING'
          ? 'Unblocking later approves them, but does not bring back the extra ways to sign in they added.'
          : 'Unblocking later does not bring back an admin role or the extra ways to sign in they added.'),
      confirmLabel: 'Block',
    });
    if (sure) {
      await this.update(user, { status: 'BLOCKED' });
    }
  }

  /** The user whose ways to sign in are shown: the ways (null while they load), and what came of removing one. */
  protected readonly signInWays = signal<{
    user: AdminUser;
    ways: SignInWay[] | null;
    message: string | null;
    error: string | null;
  } | null>(null);
  private readonly waysDialog = viewChild(SignInWaysDialog);

  /** Opens the dialog with the ways the user signs in, to remove one they can no longer use. */
  protected async openWays(user: AdminUser): Promise<void> {
    this.signInWays.set({ user, ways: null, message: null, error: null });
    await this.loadWays(user, null);
  }

  private async loadWays(user: AdminUser, message: string | null): Promise<void> {
    try {
      const ways = await firstValueFrom(this.adminApi.userSignInWays(user.id));
      this.signInWays.update((open) =>
        open?.user.id === user.id ? { ...open, ways, message, error: null } : open,
      );
    } catch (e) {
      const error = errorText(e, `Could not load how ${this.label(user)} signs in.`);
      this.signInWays.update((open) =>
        open?.user.id === user.id ? { ...open, ways: null, message, error } : open,
      );
    }
  }

  /** Removes one of the user's ways to sign in; the list and the page then show those left. */
  protected async removeWay(user: AdminUser, way: SignInWay): Promise<void> {
    this.busy.set(true);
    this.signInWays.update((open) => open && { ...open, message: null, error: null });
    try {
      await firstValueFrom(this.adminApi.removeUserSignInWay(user.id, way.id));
      await this.loadWays(
        user,
        `${signInWayName(way)} removed from ${this.label(user)}'s account. Devices signed in with it are signed out.`,
      );
      this.waysDialog()?.removed();
      await this.reload();
    } catch (e) {
      const error = errorText(
        e,
        `Could not remove ${SIGN_IN_LABELS[way.provider]} from ${this.label(user)}'s account. Try again.`,
      );
      this.signInWays.update((open) => open && { ...open, error });
    } finally {
      this.busy.set(false);
    }
  }

  /** The user whose deletion is being confirmed: what goes with it (null while it loads), and why it failed. */
  protected readonly deletion = signal<{
    user: AdminUser;
    preview: AccountDeletionPreview | null;
    error: string | null;
  } | null>(null);

  /** Opens the dialog that confirms deleting the user's account, saying what goes with it. */
  protected async openDeletion(user: AdminUser): Promise<void> {
    this.deletion.set({ user, preview: null, error: null });
    try {
      const preview = await firstValueFrom(this.adminApi.userDeletion(user.id));
      this.deletion.update((open) => (open?.user === user ? { ...open, preview } : open));
    } catch (e) {
      const error = errorText(e, `Could not ask what deleting ${this.label(user)} takes with it.`);
      this.deletion.update((open) => (open?.user === user ? { ...open, error } : open));
    }
  }

  /** Deletes the user's account; they leave the list. */
  protected async deleteUser(user: AdminUser): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(this.adminApi.deleteUser(user.id));
      this.users.update((users) => users.filter((u) => u.id !== user.id));
      this.deletion.set(null);
    } catch (e) {
      const error = errorText(e, `Could not delete ${this.label(user)}.`);
      this.deletion.update((open) => open && { ...open, error });
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Tells the user from one of a name that looks the same, in a question about them: by their email or, without one,
   * by when they first signed in, which they cannot choose.
   */
  private signsInAs(user: AdminUser): string {
    return user.email
      ? `Signs in as ${user.email} (${this.methodsText(user)}).`
      : `Signs in with ${this.methodsText(user)}, first on ${formatDate(user.createdAt, 'yyyy-MM-dd HH:mm', this.locale)}.`;
  }

  protected methodsText(user: AdminUser): string {
    return user.methods.map((m) => SIGN_IN_LABELS[m]).join(', ');
  }

  /**
   * Whether the user is the viewer, by their id: their display name, which they may have just changed here, or their
   * email (a name, for someone only on Telegram) cannot tell for sure.
   */
  private isViewer(user: AdminUser, viewer: AuthStatus): boolean {
    return !!viewer.userId && user.id === viewer.userId;
  }

  /**
   * Changes the user as asked; says whether it worked, and why not in {@code failed} (the page's error line). That the
   * user is gone is said in the page's error line whatever was asked, as their row goes.
   */
  protected async update(
    user: AdminUser,
    change: {
      status?: UserStatus;
      admin?: boolean;
      displayName?: string;
      shownStatus?: UserStatus;
    },
    failed: WritableSignal<string | null> = this.error,
  ): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    failed.set(null);
    try {
      const updated = await firstValueFrom(this.adminApi.updateUser(user.id, change));
      this.users.update((users) => users.map((u) => (u.id === updated.id ? updated : u)));
      return true;
    } catch (e) {
      const status = e instanceof HttpErrorResponse ? e.status : 0;
      const shownIn = status === GONE ? this.error : failed;
      shownIn.set(errorText(e, `Could not change ${this.label(user)}.`));
      const stale = change.displayName === undefined ? STALE_ANSWERS : STALE_ANSWERS_TO_NAMES;
      if (stale.includes(status)) {
        await this.reload();
      }
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Loads the users again, as they are now: after a change refused because the list was out of date (another admin
   * made the user an admin, say), so it no longer offers what the server refuses. A failure leaves the list as it was.
   */
  private async reload(): Promise<void> {
    try {
      this.users.set(await firstValueFrom(this.adminApi.adminUsers()));
    } catch {
      // the error of the change is shown already
    }
  }
}

/** The answer that there is no such user any more. */
const GONE = 404;
/** The answers to a new name that mean the list shown was out of date: refused (403), gone (404), in conflict (409). */
const STALE_ANSWERS_TO_NAMES = [403, GONE, 409];
/** Those to any other change: also one the user's status does not allow (400), which for a name is the name's fault. */
const STALE_ANSWERS = [400, ...STALE_ANSWERS_TO_NAMES];
