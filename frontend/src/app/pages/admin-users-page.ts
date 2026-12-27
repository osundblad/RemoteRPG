import { DatePipe, formatDate } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  LOCALE_ID,
  OnInit,
  signal,
  untracked,
  viewChild,
  WritableSignal,
} from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../core/admin-api.service';
import { apiError, errorText, leavesOpen, unanswered, uncertain } from '../core/api-error';
import { AuthService } from '../core/auth.service';
import {
  AccountDeletionPreview,
  AdminUser,
  AuthStatus,
  SIGN_IN_LABELS,
  SignInWay,
  signInWayName,
  UserStatus,
  SharedCampaigns,
} from '../core/models';
import { ConfirmService } from '../ui/confirm';
import { DeleteAccountDialog } from '../ui/delete-account-dialog';
import { InlineEdit } from '../ui/inline-edit';
import { Icon } from '../ui/icon';
import { mediaMatches } from '../ui/media-matches';
import { NoticeService } from '../ui/notices';
import { PageHeader } from '../ui/page-header';
import { SignInWaysDialog } from '../ui/sign-in-ways-dialog';
import { AdminBackups } from './admin-backups';
import { AdminMessagesSection } from './admin-messages';
import { AdminNotices } from './admin-notices';
import { AdminRenameDialog } from './admin-rename-dialog';
import { AdminUsersPhone, UserChoice } from './admin-users-phone';
import { isWaiting, WaitingCard, waitingCards } from './admin-waiting-cards';
import { BOXED_TABLE_STYLES } from './page-styles';
import { LimitsService } from '../core/limits';

/**
 * A window too narrow for the table, whose cells never wrap: a phone upright or on its side, a tablet. With names and
 * emails of a usual length the table needs about 1050 pixels.
 */
export const NARROW_USERS = '(max-width: 1100px)';

/** How long the tab must have been out of sight for the users to be loaded again when it is shown. */
export const AWAY_MS = 10_000;

const STATUS_LABELS: Record<UserStatus, string> = {
  PENDING: 'Waiting for approval',
  APPROVED: 'Approved',
  BLOCKED: 'Blocked',
};

/**
 * The users who signed in (with Google, Discord or Telegram), for admins and superadmins (see AccessControl.md): approve, block and unblock
 * them; a superadmin also makes and unmakes admins. The server decides what each may do; the page only offers it.
 * A wide window lists them in a table, a narrow one as {@link AdminUsersPhone} does.
 */
@Component({
  selector: 'app-admin-users-page',
  imports: [
    Icon,
    PageHeader,
    DatePipe,
    InlineEdit,
    AdminBackups,
    AdminMessagesSection,
    AdminNotices,
    AdminRenameDialog,
    AdminUsersPhone,
    DeleteAccountDialog,
    SignInWaysDialog,
  ],
  host: { '(document:visibilitychange)': 'shownOrHidden()' },
  template: `
    <main class="page">
      <app-page-header heading="Users" [subtitle]="narrow() ? undefined : subtitle">
        <button type="button" class="with-icon" (click)="router.navigate(['/admin/limits'])">
          <app-icon name="limits" [size]="16" /> Limits
        </button>
      </app-page-header>

      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }

      @if (loading()) {
        <p class="empty" role="status">Loading users...</p>
      } @else if (loadedAt() === null) {
        <button type="button" class="try-again" (click)="load()">Try again</button>
      } @else if (narrow()) {
        <!-- Always there, so that what is said in it is read out. -->
        <p class="sr-only" role="status">{{ said() }}</p>
        @if (stale()) {
          <p class="stale" role="status">
            Not updated since {{ loadedAt() | date: 'HH:mm' }}.
            <button type="button" (click)="reload()">Try again</button>
          </p>
        }
        <app-admin-users-phone
          [cards]="cards()"
          [users]="users()"
          [decided]="decided()"
          [working]="working()"
          [problems]="problems()"
          [changeable]="mayChange"
          [renamable]="mayRename"
          [superadmin]="superadmin()"
          [viewerId]="viewer()?.userId"
          (chosen)="act($event)"
        />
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
                    @if (renamable(user)) {
                      <app-inline-edit
                        buttonText="Rename"
                        [maxLength]="limits().displayNameLength"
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
                    } @else {
                      <strong>{{ user.displayName }}</strong>
                    }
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
                    @if (problems().get(user.id); as message) {
                      <p class="problem" role="alert">{{ message }}</p>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (renamed(); as user) {
        <app-admin-rename-dialog
          [name]="user.displayName"
          [busy]="busy()"
          [error]="renameError()"
          (save)="renameInDialog(user, $event)"
          (canceled)="startRenameInDialog(null)"
        />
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
          (confirmed)="deleteUser(open.user, $event)"
          (canceled)="deletion.set(null)"
        />
      }

      <!-- Whatever went wrong with the users: a notice being written stays, and one that is up can come down. -->
      @if (!loading() && auth.isAdmin()) {
        <!-- Folded on a narrow window, and one and the same in both, so that a half-written notice is never lost. -->
        <details [open]="!narrow() || noticesOpen()" (toggle)="toggled($event, noticesOpen)">
          <summary [hidden]="!narrow()">Notices on the home page</summary>
          <app-admin-notices />
        </details>
        <app-admin-messages />
      }

      @if (superadmin()) {
        <details [open]="!narrow() || backupsOpen()" (toggle)="toggled($event, backupsOpen)">
          <summary [hidden]="!narrow()">Backups</summary>
          <app-admin-backups />
        </details>
      }
    </main>
  `,
  styles: [
    BOXED_TABLE_STYLES,
    `
      .with-icon {
        display: flex;
        align-items: center;
        gap: var(--space-xs);
      }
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
      /* As wide as the buttons above it, so that a long text makes the row higher and not the table wider. */
      td > .problem {
        width: 0;
        min-width: 100%;
        margin: var(--space-xs) 0 0;
        text-align: right;
      }
      .try-again,
      .stale button {
        min-height: 44px;
      }
      .stale {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-sm);
        margin: 0 0 var(--space-md);
        color: var(--warning);
      }
      summary {
        margin-top: var(--space-md);
        padding: var(--space-md) 0;
        border-top: 1px solid var(--border);
        font-weight: 600;
        cursor: pointer;
      }
      /* The summary says it already; the section is still named by it. */
      summary:not([hidden]) + * ::ng-deep h2 {
        display: none;
      }
    `,
  ],
})
export class AdminUsersPage implements OnInit {
  protected readonly limits = inject(LimitsService).limits;
  private readonly adminApi = inject(AdminApiService);
  private readonly confirm = inject(ConfirmService);
  private readonly locale = inject(LOCALE_ID);
  protected readonly auth = inject(AuthService);

  protected readonly statusLabels = STATUS_LABELS;
  /** Said under the title where there is room for it. */
  protected readonly subtitle =
    "People who signed in. New users wait for an admin's approval before they can run games.";
  protected readonly users = signal<AdminUser[]>([]);
  protected readonly loading = signal(true);
  /** The users being changed. */
  protected readonly working = signal<ReadonlySet<string>>(new Set());
  /** Whether what a dialog asked for is being done. */
  private readonly dialogBusy = signal(false);
  protected readonly busy = computed(() => this.dialogBusy() || this.working().size > 0);
  protected readonly error = signal<string | null>(null);
  /** Who is looking: their role decides what is offered, their id that they cannot change themselves. */
  protected readonly viewer = this.auth.status;
  protected readonly superadmin = computed(() => this.viewer()?.role === 'SUPERADMIN');

  /** Whether the window is too narrow for the table. */
  protected readonly narrow = mediaMatches(NARROW_USERS);
  /** When the users were last loaded; null while they never were. */
  protected readonly loadedAt = signal<Date | null>(null);
  /** Whether loading them again failed, so that they are shown as they were at {@link loadedAt}. */
  protected readonly stale = signal(false);
  /** The cards of those waiting for approval, on a narrow window: each keeps its place while the page is open. */
  protected readonly cards = linkedSignal<readonly AdminUser[], readonly WaitingCard[]>({
    source: this.users,
    computation: (users, before) => waitingCards(users, before?.value ?? []),
  });
  /** Whom the viewer has approved or blocked since the page opened. */
  protected readonly decided = signal<ReadonlySet<string>>(new Set());
  /**
   * Why the last change of a user failed, by their id: said by the user it is about, as a line above the table would
   * move every row under the pointer.
   */
  protected readonly problems = signal<ReadonlyMap<string, string>>(new Map());
  /** What was just done, for a screen reader. */
  protected readonly said = signal('');
  /** The user being renamed in a dialog, on a narrow window. */
  protected readonly renamed = signal<AdminUser | null>(null);
  protected readonly noticesOpen = signal(false);
  protected readonly backupsOpen = signal(false);
  protected readonly mayChange = (user: AdminUser) => this.changeable(user);
  /** {@link renamable}, for the list on a narrow window. */
  protected readonly mayRename = (user: AdminUser) => this.renamable(user);

  protected readonly router = inject(Router);
  private readonly phone = viewChild(AdminUsersPhone);
  /** When the tab went out of sight; null while it is shown. */
  private hiddenSince: number | null = null;
  /** Whether the users are to be loaded again as soon as nothing is being done. */
  private readonly reloadDue = signal(false);
  /** Counts the changes begun and ended, so that a list asked for before one is not shown after it. */
  private changes = 0;
  /** Whether nothing is being changed, asked or typed that a new list would get in the way of. */
  private readonly idle = computed(
    () =>
      !this.busy() &&
      !this.renamed() &&
      !this.renaming() &&
      !this.signInWays() &&
      !this.deletion() &&
      !this.confirm.question(),
  );

  constructor() {
    effect(() => {
      if (this.reloadDue() && this.idle()) {
        this.reloadDue.set(false);
        untracked(() => void this.reload());
      }
    });
    // The name's field goes with the table: a rename left open would hold up loading the users for good.
    effect(() => {
      if (this.narrow() && untracked(this.renaming) !== null) {
        this.startRename(null);
      }
    });
  }

  ngOnInit(): Promise<void> {
    return this.load();
  }

  /** Loads the users for the first time, or once more when that failed. */
  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [, users] = await Promise.all([
        this.auth.load(),
        firstValueFrom(this.adminApi.adminUsers()),
      ]);
      this.show(users);
    } catch (e) {
      this.error.set(errorText(e, 'Could not load the users.'));
      await this.leaveIfNoAdmin(e);
    } finally {
      this.loading.set(false);
    }
  }

  /** Shows the users as loaded, those shown already in the places they have: a row must not move under the pointer. */
  private show(users: AdminUser[]): void {
    const places = new Map(this.users().map((user, place) => [user.id, place]));
    const place = (user: AdminUser) => places.get(user.id) ?? places.size;
    this.users.set([...users].sort((a, b) => place(a) - place(b)));
    this.loadedAt.set(new Date());
    this.stale.set(false);
    this.endRenameWithoutField();
  }

  /**
   * Closes the rename in the table whose user the new list has no field for (made an admin meanwhile, or gone), as it
   * would hold up loading the users for good; one being saved closes itself, saying what came of it.
   */
  private endRenameWithoutField(): void {
    const id = this.renaming();
    if (id === null || this.working().has(id)) {
      return;
    }
    const user = this.users().find((u) => u.id === id);
    if (!user || !this.renamable(user)) {
      this.startRename(null);
    }
  }

  /**
   * Goes to where one signs in for this page when the server refused because the viewer is signed out by now, as in a
   * tab left open overnight, or is no admin any more.
   */
  private async leaveIfNoAdmin(e: unknown): Promise<void> {
    if (e instanceof HttpErrorResponse && (e.status === 401 || e.status === 403)) {
      const status = await this.auth.refresh();
      if (status && !this.auth.isAdmin()) {
        await this.router.navigate(['/users'], { replaceUrl: true });
      }
    }
  }

  /** The tab went out of sight or is shown again: after a while away, a phone's list shows who waits by now. */
  protected shownOrHidden(): void {
    if (document.visibilityState === 'hidden') {
      this.hiddenSince = Date.now();
      return;
    }
    const away = this.hiddenSince === null ? 0 : Date.now() - this.hiddenSince;
    this.hiddenSince = null;
    if (this.narrow() && away >= AWAY_MS && this.loadedAt() !== null) {
      this.reloadDue.set(true);
    }
  }

  /** A folded section was opened or closed by the viewer; on a wide window they are always open. */
  protected toggled(event: Event, open: WritableSignal<boolean>): void {
    if (this.narrow()) {
      open.set((event.target as HTMLDetailsElement).open);
    }
  }

  /** Does what the viewer chose on a narrow window. */
  protected async act({ action, user }: UserChoice): Promise<void> {
    switch (action) {
      case 'approve':
      case 'unblock':
        await this.letIn(user);
        break;
      case 'undo':
        await this.letWaitAgain(user);
        break;
      case 'block':
        await this.block(user);
        break;
      case 'rename':
        this.startRenameInDialog(user);
        break;
      case 'ways':
        await this.openWays(user);
        break;
      case 'make-admin':
        await this.makeAdmin(user);
        break;
      case 'unmake-admin':
        await this.update(user, { admin: false });
        break;
      case 'delete':
        await this.openDeletion(user);
        break;
    }
  }

  /** Remembers whose status the viewer changed, says it to a screen reader, and keeps the focus on their card. */
  private told(user: AdminUser, what: string, decided: boolean): void {
    this.decided.update((ids) => {
      const next = new Set(ids);
      if (decided) {
        next.add(user.id);
      } else {
        next.delete(user.id);
      }
      return next;
    });
    const waiting = this.cards().filter((card) => !card.gone && isWaiting(card.user)).length;
    this.said.set(`${this.label(user)} ${what}. ${waiting} waiting for approval.`);
    this.phone()?.focusCard(user.id);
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

  /** Whether the viewer may rename the user: themselves, and whomever they may change. */
  protected renamable(user: AdminUser): boolean {
    const viewer = this.viewer();
    return !!viewer && (this.isViewer(user, viewer) || this.changeable(user));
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
      return 'Only a superadmin can rename, block or delete an admin';
    }
    return null;
  }

  /** How a user is shown: by their display name. */
  protected label(user: AdminUser): string {
    return user.displayName;
  }

  /** The user being renamed, or null. */
  protected readonly renaming = signal<string | null>(null);
  /** Why the rename that is open failed, shown under the name being typed. */
  protected readonly renameError = signal<string | null>(null);
  /** Counts the renames opened and closed, so that the server's answer to one is not taken for another's. */
  private renames = 0;
  private readonly notices = inject(NoticeService);

  /** Opens a user's name for changing, or closes it (null), without the last refusal. */
  protected startRename(userId: string | null): void {
    this.renames++;
    this.renaming.set(userId);
    this.renameError.set(null);
  }

  /** Opens the dialog that renames the user, or closes it (null), without the last refusal. */
  protected startRenameInDialog(user: AdminUser | null): void {
    this.renames++;
    this.renamed.set(user);
    this.renameError.set(null);
  }

  /** Renames the user (see {@link renamable}); their name in the campaigns they are in changes too. */
  protected async rename(user: AdminUser, name: string): Promise<void> {
    await this.saveName(user, name, () => this.startRename(null));
  }

  /**
   * Saves a user's new name, and closes the rename it was typed in, or says in it why the name was refused. When that
   * one is closed by then (canceled, or gone with the table as the window narrowed), another that is open is left as it
   * is, and a refusal is told in a notice.
   */
  private async saveName(user: AdminUser, name: string, close: () => void): Promise<void> {
    const rename = this.renames;
    this.renameError.set(null);
    let failure: string | null = null;
    const saved = await this.update(user, { displayName: name }, (message, unsure) => {
      failure = unsure
        ? `Renaming ${this.label(user)}: ${message}`
        : `${this.label(user)} was not renamed. ${message}`;
      if (rename === this.renames) {
        this.renameError.set(message);
      } else {
        this.notices.error(failure);
      }
    });
    if (rename !== this.renames) {
      return;
    }
    const now = this.users().find((u) => u.id === user.id);
    if (saved || !now) {
      close();
    } else if (!this.renamable(now)) {
      // Made an admin meanwhile: the field is gone from their row, and with it the reason shown there
      close();
      if (failure) {
        this.notices.error(failure);
      }
    }
  }

  /**
   * Approves or unblocks the user, unless another admin has changed their status since the list was loaded: one just
   * blocked is not let in again.
   */
  protected async letIn(user: AdminUser): Promise<void> {
    if (await this.update(user, { status: 'APPROVED', shownStatus: user.status })) {
      this.told(user, user.status === 'BLOCKED' ? 'unblocked' : 'approved', true);
    }
  }

  /**
   * Takes back an approval just given, by a slip of the thumb: the user waits again, and loses nothing, as they would by
   * a block. Refused when another admin has blocked them since.
   */
  private async letWaitAgain(user: AdminUser): Promise<void> {
    if (await this.update(user, { status: 'PENDING', shownStatus: 'APPROVED' })) {
      this.told(user, 'waits again', false);
    }
  }

  /** Saves the name typed in the dialog, which stays open, saying why, when it is refused. */
  protected async renameInDialog(user: AdminUser, name: string): Promise<void> {
    await this.saveName(user, name, () => this.startRenameInDialog(null));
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
        ' Admins can approve, rename, block and delete users, see, rename, delete and hand over every ' +
        "campaign (to themselves too), change every campaign's pictures and the image library, and put up notices.",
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
    if (sure && (await this.update(user, { status: 'BLOCKED' }))) {
      this.told(user, 'blocked', true);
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
    this.dialogBusy.set(true);
    this.changes++;
    this.signInWays.update((open) => open && { ...open, message: null, error: null });
    try {
      await firstValueFrom(this.adminApi.removeUserSignInWay(user.id, way.id)).catch(async (e) => {
        if (!unanswered(e) || !(await this.wayIsGone(user, way))) {
          throw e;
        }
      });
      this.changes++;
      await this.loadWays(
        user,
        `${signInWayName(way)} removed from ${this.label(user)}'s account. Devices signed in with it are signed out.`,
      );
      if (this.signInWays()?.user.id === user.id) {
        this.waysDialog()?.removed();
      }
      await this.reload();
    } catch (e) {
      const from = `${SIGN_IN_LABELS[way.provider]} was removed from ${this.label(user)}'s account`;
      const error = errorText(
        e,
        leavesOpen(e)
          ? uncertain(e, from)
          : `Could not remove ${SIGN_IN_LABELS[way.provider]} from ${this.label(user)}'s account. Try again.`,
      );
      if (this.signInWays()?.user.id === user.id) {
        this.signInWays.update((open) => open && { ...open, error });
      } else {
        this.notices.error(`Changing how ${this.label(user)} signs in: ${error}`);
      }
    } finally {
      this.dialogBusy.set(false);
    }
  }

  /** Whether the user is known not to sign in this way any more. */
  private async wayIsGone(user: AdminUser, way: SignInWay): Promise<boolean> {
    try {
      const ways = await firstValueFrom(this.adminApi.userSignInWays(user.id));
      return !ways.some((w) => w.id === way.id);
    } catch {
      return false;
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

  /** Deletes the user's account; they leave the list, also when the answer is lost and the list shows them gone. */
  protected async deleteUser(user: AdminUser, shared: SharedCampaigns | null): Promise<void> {
    this.dialogBusy.set(true);
    this.changes++;
    try {
      await firstValueFrom(this.adminApi.deleteUser(user.id, shared));
      this.changes++;
      this.users.update((users) => users.filter((u) => u.id !== user.id));
      this.closeDeletion(user);
    } catch (e) {
      let error = errorText(e, `Could not delete ${this.label(user)}.`);
      if (leavesOpen(e)) {
        this.changes++;
        const loaded = await this.reload();
        if (loaded && !this.users().some((u) => u.id === user.id)) {
          this.closeDeletion(user);
          return;
        }
        error = errorText(e, uncertain(e, `${this.label(user)} was deleted`));
      }
      if (this.deletion()?.user.id === user.id) {
        this.deletion.update((open) => open && { ...open, error });
        if (apiError(e)?.status === 409) {
          await this.askAgain(user);
        }
      } else {
        this.notices.error(`Deleting ${this.label(user)}: ${error}`);
      }
    } finally {
      this.dialogBusy.set(false);
    }
  }

  /**
   * Asks once more what the deletion takes with it: somebody joined a campaign of the user's meanwhile, so that the
   * dialog did not ask what becomes of it. What was refused stays said, also when there is no answer.
   */
  private async askAgain(user: AdminUser): Promise<void> {
    const preview = await firstValueFrom(this.adminApi.userDeletion(user.id)).catch(() => null);
    if (preview) {
      this.deletion.update((open) => (open?.user.id === user.id ? { ...open, preview } : open));
    }
  }

  /** Closes the dialog that deletes the user; one opened for another user meanwhile stays. */
  private closeDeletion(user: AdminUser): void {
    this.deletion.update((open) => (open?.user.id === user.id ? null : open));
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
   * Changes the user as asked; says whether it worked, and tells {@code refused} why not (by default as
   * {@link setProblem}). That the user is gone is said in the page's error line whatever was asked, as their row goes.
   * When the failure leaves open whether the change was saved, the users are loaded again: a lost answer to a change
   * they show counts as worked, and else {@code refused} is told that it is uncertain.
   */
  protected async update(
    user: AdminUser,
    change: {
      status?: UserStatus;
      admin?: boolean;
      displayName?: string;
      shownStatus?: UserStatus;
    },
    refused: (message: string, unsure: boolean) => void = (message) =>
      this.setProblem(user, message),
  ): Promise<boolean> {
    this.setWorking(user, true);
    this.changes++;
    this.error.set(null);
    this.setProblem(user, null);
    try {
      const updated = await firstValueFrom(this.adminApi.updateUser(user.id, change));
      this.changes++;
      this.users.update((users) => users.map((u) => (u.id === updated.id ? updated : u)));
      return true;
    } catch (e) {
      const status = e instanceof HttpErrorResponse ? e.status : 0;
      const message = errorText(e, `Could not change ${this.label(user)}.`);
      this.changes++;
      if (leavesOpen(e)) {
        const loaded = await this.reload();
        const now = this.users().find((u) => u.id === user.id);
        if (loaded && !now) {
          this.error.set(`${this.label(user)} is no longer among the users.`);
        } else if (loaded && now && unanswered(e) && shows(now, change)) {
          return true;
        } else {
          refused(errorText(e, uncertain(e, `${this.label(user)} was changed`)), true);
        }
        return false;
      }
      if (status === GONE) {
        this.error.set(message);
      } else {
        refused(message, false);
      }
      const stale = change.displayName === undefined ? STALE_ANSWERS : STALE_ANSWERS_TO_NAMES;
      if (stale.includes(status)) {
        await this.reload();
      }
      return false;
    } finally {
      this.setWorking(user, false);
    }
  }

  private setWorking(user: AdminUser, on: boolean): void {
    this.working.update((ids) => {
      const next = new Set(ids);
      if (on) {
        next.add(user.id);
      } else {
        next.delete(user.id);
      }
      return next;
    });
  }

  /** Says why a change of the user failed, by the user; null takes it away. */
  private setProblem(user: AdminUser, message: string | null): void {
    this.problems.update((problems) => {
      const next = new Map(problems);
      if (message === null) {
        next.delete(user.id);
      } else {
        next.set(user.id, message);
      }
      return next;
    });
  }

  /**
   * Loads the users again, as they are now: after a change refused because the list was out of date (another admin
   * made the user an admin, say), so it no longer offers what the server refuses; and when a phone's tab is shown again.
   * A failure leaves the list as it was, and a narrow window says so. A list asked for before a change is not shown
   * after it, as it may be from before it: the users are then loaded once more. Says whether the list is now up to date.
   */
  protected async reload(): Promise<boolean> {
    const changes = this.changes;
    try {
      const users = await firstValueFrom(this.adminApi.adminUsers());
      if (changes === this.changes) {
        this.show(users);
        return true;
      }
      this.reloadDue.set(true);
    } catch (e) {
      this.stale.set(true);
      await this.leaveIfNoAdmin(e);
    }
    return false;
  }
}

/**
 * Whether the user is as a change asked for; the status it was asked from does not matter. A block never counts: a user
 * deleting their own account is blocked for a moment too, and let back in when that fails.
 */
function shows(
  user: AdminUser,
  change: { status?: UserStatus; admin?: boolean; displayName?: string },
): boolean {
  return (
    change.status !== 'BLOCKED' &&
    (change.status === undefined || user.status === change.status) &&
    (change.admin === undefined || user.admin === change.admin) &&
    (change.displayName === undefined || user.displayName === tidied(change.displayName))
  );
}

/** The name as the server keeps it, as far as spaces and composed letters go. */
function tidied(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/** The answer that there is no such user any more. */
const GONE = 404;
/** The answers to a new name that mean the list shown was out of date: refused (403), gone (404), in conflict (409). */
const STALE_ANSWERS_TO_NAMES = [403, GONE, 409];
/** Those to any other change: also one the user's status does not allow (400), which for a name is the name's fault. */
const STALE_ANSWERS = [400, ...STALE_ANSWERS_TO_NAMES];
