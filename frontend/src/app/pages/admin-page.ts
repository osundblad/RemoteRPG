import { FileButton } from '../ui/file-button';
import { errorText } from '../core/api-error';
import { DatePipe } from '@angular/common';
import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import { apiError } from '../core/api-error';
import { AdminApiService } from '../core/admin-api.service';
import { AuthService } from '../core/auth.service';
import { BoardStore } from '../core/board.store';
import { AdminSession } from '../core/models';
import { CampaignImport } from '../core/campaign-import';
import { Icon } from '../ui/icon';
import { InlineEdit } from '../ui/inline-edit';
import { PageHeader } from '../ui/page-header';
import { CampaignImages } from './campaign-images';
import { BOXED_TABLE_STYLES } from './page-styles';

/**
 * GM-only overview, export, import and deletion of every campaign stored by this installation; a campaign's images
 * open under its row ({@link CampaignImages}).
 */
@Component({
  selector: 'app-admin-page',
  providers: [CampaignImport],
  imports: [FileButton, PageHeader, DatePipe, ConfirmDialog, Icon, InlineEdit, CampaignImages],
  host: { '(window:resize)': 'onResize()' },
  template: `
    <main class="page">
      <app-page-header
        heading="Game sessions"
        [subtitle]="
          serverAdmin()
            ? 'All campaigns stored on this RemoteRPG server.'
            : 'Your campaign: switch to it, manage its pictures or delete it. Its files, to download or import, are on the Campaign page.'
        "
      >
        @if (signedInAdmin()) {
          <button type="button" (click)="router.navigate(['/admin/users'])">Users</button>
        }
        @if (canImport() && serverAdmin()) {
          <button
            type="button"
            class="with-icon"
            appFileButton
            accept=".zip,application/zip"
            fileInputName="importInput"
            [disabled]="importer.importing()"
            title="Make a new campaign from a campaign file (made with Download)"
            (picked)="importFile($event)"
          >
            <app-icon name="import" [size]="16" />
            {{ importer.importing() ? 'Importing...' : 'Import campaign' }}
          </button>
        }
      </app-page-header>

      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      } @else if (importer.error(); as message) {
        <p
          class="problem"
          role="alert"
          [class.fading-away]="importer.problem.fading()"
          (mouseenter)="importer.problem.hold()"
          (mouseleave)="importer.problem.release()"
        >
          {{ message }}
        </p>
      }

      @if (importer.imported(); as info) {
        <p class="banner success" role="status">
          Imported {{ info.sessionName }} with you as its game master. Players join with code
          <code>{{ info.joinCode }}</code>.
          <button
            type="button"
            class="small"
            [disabled]="importer.opening()"
            (click)="importer.open(info)"
          >
            Open it now
          </button>
        </p>
      }

      @if (loading()) {
        <p class="empty" role="status">Loading sessions...</p>
      } @else if (sessions().length === 0) {
        <p class="empty">No game sessions found.</p>
      } @else {
        <div #tableWrap class="table-wrap">
          <!-- The buttons drop their words when the table would not fit without scrolling. -->
          <table class="data-table" [class.compact]="compactActions()">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Game Master</th>
                @if (signedInAdmin()) {
                  <th>Owner</th>
                }
                <th>Invitation code</th>
                <th>Participants</th>
                <th>Maps</th>
                <th>Images</th>
                <th>Created</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (session of sessions(); track session.id) {
                <tr [class.current]="session.id === currentSessionId()">
                  <td>
                    <strong [title]="'Campaign id: ' + session.id">{{ session.name }}</strong>
                    @if (session.id === currentSessionId()) {
                      <span class="current-label">Current</span>
                    }
                  </td>
                  <td>{{ session.gameMaster }}</td>
                  @if (signedInAdmin()) {
                    <td>
                      <!-- Changed seldom, so no button: double-click (or F2) the owner, as a map tab is renamed. -->
                      <app-inline-edit
                        trigger="double-click"
                        type="email"
                        required
                        placeholder="Email of an approved user"
                        [label]="'New owner of ' + session.name"
                        [triggerLabel]="
                          'Owner of ' +
                          session.name +
                          ': ' +
                          (session.ownerEmail ?? 'nobody') +
                          '. Double-click or press F2 to change.'
                        "
                        [value]="session.ownerEmail ?? ''"
                        [busy]="savingOwner()"
                        [error]="ownerError()"
                        [editing]="ownerEditing() === session.id"
                        (editingChange)="editOwner($event ? session.id : null)"
                        (save)="saveOwner(session, $event)"
                        >{{ session.ownerEmail ?? 'Nobody' }}</app-inline-edit
                      >
                    </td>
                  }
                  <td>
                    <code>{{ session.joinCode }}</code>
                  </td>
                  <td>{{ session.participantCount }}</td>
                  <td>{{ session.mapCount }}</td>
                  <td>
                    <button type="button" class="link" (click)="toggleImages(session.id)">
                      {{ session.imageCount }}
                      {{ expandedId() === session.id ? '(hide)' : '(manage)' }}
                    </button>
                  </td>
                  <td>{{ session.createdAt | date: 'yyyy-MM-dd HH:mm' }}</td>
                  <td>
                    <div class="actions">
                      @if (session.canOpen) {
                        <button
                          type="button"
                          class="swap"
                          [disabled]="opening() || session.id === currentSessionId()"
                          [attr.aria-label]="'Switch to ' + session.name"
                          [title]="
                            session.id === currentSessionId()
                              ? 'This is your current campaign'
                              : 'Switch to this campaign as its game master'
                          "
                          (click)="switchTo(session)"
                        >
                          <app-icon name="swap" [size]="16" /><span class="label">Switch</span>
                        </button>
                        @if (serverAdmin()) {
                          <a
                            class="export"
                            [href]="exportUrl(session.id)"
                            download
                            [attr.aria-label]="'Export ' + session.name"
                            title="Download the campaign and its images as a file"
                          >
                            <app-icon name="export" [size]="16" /><span class="label"
                              >Download</span
                            >
                          </a>
                        }
                      }
                      <button
                        type="button"
                        class="trash"
                        [disabled]="deleting()"
                        [attr.aria-label]="'Delete ' + session.name"
                        title="Delete the campaign"
                        (click)="sessionToDelete.set(session)"
                      >
                        <app-icon name="trash" [size]="16" /><span class="label">Delete</span>
                      </button>
                    </div>
                  </td>
                </tr>
                @if (expandedId() === session.id) {
                  <tr class="images-row">
                    <td [attr.colspan]="signedInAdmin() ? 9 : 8">
                      <app-campaign-images [sessionId]="session.id" [countChanged]="countChanged" />
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      }
    </main>

    <app-confirm-dialog
      [open]="sessionToDelete() !== null"
      heading="Delete game session?"
      [message]="
        sessionToDelete()?.id === currentSessionId()
          ? 'This is your current campaign. Deleting it will remove you from the game and return you to the home page. All maps, tokens, drawings, notes, fog, participants, and images will be permanently deleted. This cannot be undone.'
          : 'Campaign ' +
            (sessionToDelete()?.name ?? '') +
            ' and all of its maps, tokens, drawings, notes, fog, participants, and images will be permanently deleted. This cannot be undone.'
      "
      confirmLabel="Delete session"
      (confirmed)="deleteSession()"
      (cancelled)="sessionToDelete.set(null)"
    />
  `,
  styles: [
    BOXED_TABLE_STYLES,
    `
      /* As wide as the window: a wider window gives the table room for the row buttons' words. */
      main {
        --page-width: 100vw;
      }
      p {
        margin: 0;
      }
      main > .problem,
      main > .banner {
        margin-bottom: var(--space-lg);
      }
      .banner code {
        font-weight: 600;
      }
      .actions {
        display: flex;
        gap: var(--space-sm);
        align-items: center;
      }
      .with-icon {
        display: inline-flex;
        align-items: center;
        gap: var(--space-sm);
      }
      table.measuring .images-row {
        display: none;
      }
      table.compact .actions .label {
        display: none;
      }
      a.export {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-xs);
        padding: var(--space-xs) var(--space-sm);
        font-size: var(--text-sm);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        background: var(--field);
        color: var(--muted);
        text-decoration: none;
      }
      a.export:hover {
        border-color: var(--accent);
        color: var(--text);
      }
      button.swap,
      .actions button.trash {
        gap: var(--space-xs);
        padding: var(--space-xs) var(--space-sm);
        font-size: var(--text-sm);
      }
      button.swap {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--muted);
      }
      button.swap:hover:not(:disabled) {
        color: var(--text);
      }
      .empty {
        color: var(--muted);
      }
      tbody tr.current {
        background: var(--tint-hover);
      }
      td:first-child {
        white-space: normal;
        min-width: 14rem;
      }
      .current-label {
        display: inline-block;
        margin-left: var(--space-sm);
        padding: var(--space-2xs) var(--space-sm);
        border-radius: 999px;
        background: var(--accent-fill);
        color: #fff;
        font-size: var(--text-xs);
        font-weight: 600;
        vertical-align: middle;
      }
      tr.images-row td {
        white-space: normal;
        background: var(--tint-hover);
      }
    `,
  ],
})
export class AdminPage implements OnInit {
  private readonly adminApi = inject(AdminApiService);
  private readonly auth = inject(AuthService);
  private readonly store = inject(BoardStore);
  protected readonly importer = inject(CampaignImport);
  protected readonly router = inject(Router);

  protected readonly sessions = signal<readonly AdminSession[]>([]);
  protected readonly sessionToDelete = signal<AdminSession | null>(null);
  protected readonly loading = signal(true);
  protected readonly deleting = signal(false);
  protected readonly error = signal<string | null>(null);
  /**
   * Whether the caller administers the whole server: always without the sign-in gate, else an admin or
   * superadmin. Anyone else sees and manages just their own campaign (see AccessControl.md).
   */
  protected readonly serverAdmin = computed(
    () => !this.auth.status()?.loginRequired || this.auth.isAdmin(),
  );
  /** Whether the caller may import a campaign: like creating one, it needs an approved user when the gate is on. */
  protected readonly canImport = this.auth.canHost;
  /** Whether people sign in here, so campaigns have owners (shown to admins only). */
  protected readonly accounts = computed(() => !!this.auth.status()?.loginRequired);
  /** A signed-in admin: manages the users and gives campaigns to other owners. */
  protected readonly signedInAdmin = computed(() => this.accounts() && this.serverAdmin());
  /** The campaign whose owner is being changed, or null. */
  protected readonly ownerEditing = signal<string | null>(null);
  /** Why the owner could not be changed, shown under the email being typed. */
  protected readonly ownerError = signal<string | null>(null);
  /** Whether the row buttons show just their icons, as the table would not fit with their words. */
  protected readonly compactActions = signal(false);
  private readonly tableWrap = viewChild<ElementRef<HTMLElement>>('tableWrap');
  protected readonly savingOwner = signal(false);
  protected readonly opening = signal(false);
  protected readonly currentSessionId = computed(() => this.store.me()?.sessionId ?? null);

  /** The campaign whose images are shown, or null when none is expanded. */
  protected readonly expandedId = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    // Until the server has said who the caller is (or when it cannot be asked), everything is offered: the server
    // refuses what the caller may not do.
    void this.auth.load();
    try {
      this.sessions.set(await firstValueFrom(this.adminApi.adminSessions()));
    } catch (e) {
      this.error.set(errorText(e, 'Could not load game sessions.'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Gives the campaign to the approved user with the email. */
  protected async saveOwner(session: AdminSession, email: string): Promise<void> {
    const owner = email.trim().toLowerCase();
    if (!owner) {
      return;
    }
    this.savingOwner.set(true);
    this.ownerError.set(null);
    try {
      await firstValueFrom(this.adminApi.setCampaignOwner(session.id, owner));
      this.sessions.update((all) =>
        all.map((s) => (s.id === session.id ? { ...s, ownerEmail: owner } : s)),
      );
      this.ownerEditing.set(null);
    } catch (e) {
      this.ownerError.set(
        apiError(e)?.status === 404
          ? `${owner} is not an approved user.`
          : `Could not change the owner of ${session.name}.`,
      );
    } finally {
      this.savingOwner.set(false);
    }
  }

  constructor() {
    // The rows (and what they show) decide how wide the table wants to be.
    afterRenderEffect(() => {
      this.sessions();
      this.ownerEditing();
      this.signedInAdmin();
      this.fitActions();
    });
  }

  /** Opens the owner of a campaign for changing, or closes it (null), without the last refusal. */
  protected editOwner(sessionId: string | null): void {
    this.ownerEditing.set(sessionId);
    this.ownerError.set(null);
  }

  protected onResize(): void {
    this.fitActions();
  }

  /**
   * Gives the row buttons their words when the table fits the page with them, and just their icons otherwise. The
   * table is measured with the words and at its natural width, without the image rows (they wrap to any width), and
   * put back as it was before the browser draws it.
   */
  private fitActions(): void {
    const wrap = this.tableWrap()?.nativeElement;
    const table = wrap?.querySelector('table');
    if (!wrap || !table) {
      return;
    }
    const compact = table.classList.contains('compact');
    const width = table.style.width;
    table.classList.remove('compact');
    table.classList.add('measuring');
    table.style.width = 'max-content';
    const needed = table.getBoundingClientRect().width;
    table.style.width = width;
    table.classList.remove('measuring');
    table.classList.toggle('compact', compact);
    this.compactActions.set(needed > wrap.clientWidth);
  }

  protected exportUrl(sessionId: string): string {
    return this.adminApi.exportSessionUrl(sessionId);
  }

  protected async importFile(files: File[]): Promise<void> {
    const [file] = files;
    if (!file) {
      return;
    }
    this.error.set(null);
    if (!(await this.importer.importFile(file))) {
      return;
    }
    // The import is done; a list that fails to load must not say it failed (importing again would make two).
    try {
      this.sessions.set(await firstValueFrom(this.adminApi.adminSessions()));
    } catch {
      this.error.set(
        'The campaign was imported, but the list could not be reloaded; reload the page.',
      );
    }
  }

  /** Switches to another campaign as its game master, and remembers that game master in this browser. */
  protected async switchTo(session: AdminSession): Promise<void> {
    if (this.opening() || session.id === this.currentSessionId()) {
      return;
    }
    this.opening.set(true);
    this.error.set(null);
    try {
      // Logged in as the campaign's game master by the server; nothing about them changes.
      this.store.enter(await firstValueFrom(this.adminApi.adminEnter(session.id)));
      await this.router.navigate(['/board']);
    } catch (e) {
      this.error.set(errorText(e, `Could not switch to ${session.name}.`));
    } finally {
      this.opening.set(false);
    }
  }

  protected async deleteSession(): Promise<void> {
    const session = this.sessionToDelete();
    if (!session || this.deleting()) {
      return;
    }
    this.deleting.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.adminApi.deleteAdminSession(session.id));
      this.sessionToDelete.set(null);
      this.importer.deleted(session.id);
      if (session.id === this.store.me()?.sessionId) {
        await this.store.leave();
        await this.router.navigate(['/']);
        return;
      }
      this.sessions.update((all) => all.filter((item) => item.id !== session.id));
    } catch (e) {
      this.error.set(errorText(e, 'Could not delete the game session.'));
    } finally {
      this.deleting.set(false);
    }
  }

  /** Shows the images of a campaign under its row, or hides them when they are shown. */
  protected toggleImages(sessionId: string): void {
    this.expandedId.update((open) => (open === sessionId ? null : sessionId));
  }

  /**
   * Counts the pictures a campaign gained (imported) or lost (deleted, merged) in its row, also when its images were
   * hidden meanwhile.
   */
  protected readonly countChanged = (sessionId: string, change: number): void => {
    this.sessions.update((all) =>
      all.map((s) => (s.id === sessionId ? { ...s, imageCount: s.imageCount + change } : s)),
    );
  };
}
