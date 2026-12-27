import { FileButton } from '../ui/file-button';
import { changeErrorText, errorText } from '../core/api-error';
import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  LOCALE_ID,
  Injector,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../core/admin-api.service';
import { BoardStore } from '../core/board.store';
import {
  AdminSession,
  CampaignDeletionPreview,
  NewOwnerChoice,
  NewOwnerChoices,
  quoted,
} from '../core/models';
import { CampaignImport } from '../core/campaign-import';
import { Icon } from '../ui/icon';
import { DeleteCampaignDialog } from '../ui/delete-campaign-dialog';
import { InlineEdit } from '../ui/inline-edit';
import { NoticeService } from '../ui/notices';
import { PageHeader } from '../ui/page-header';
import { BOXED_TABLE_STYLES } from './page-styles';
import { NewOwnerDialog, signsIn } from './new-owner-dialog';
import { ImportedCampaign } from './imported-campaign';
import { AdminTrash } from './admin-trash';
import { LimitsService } from '../core/limits';

/**
 * The admins' overview of every campaign stored by this installation, to rename, give to another owner, export, import
 * and delete (a GM has their own on the home page and the Campaign page); a campaign's pictures open on a page of their
 * own, the Pictures page (`pictures/campaign-pictures-page.ts`).
 */
@Component({
  selector: 'app-admin-page',
  providers: [CampaignImport],
  imports: [
    AdminTrash,
    ImportedCampaign,
    FileButton,
    PageHeader,
    DatePipe,
    DeleteCampaignDialog,
    Icon,
    InlineEdit,
    NewOwnerDialog,
    RouterLink,
  ],
  host: { '(window:resize)': 'onResize()' },
  template: `
    <main class="page">
      <app-page-header
        heading="All campaigns"
        subtitle="All campaigns stored on this RemoteRPG server."
      >
        <button type="button" (click)="router.navigate(['/admin/users'])">Users</button>
        <button type="button" class="with-icon" (click)="router.navigate(['/admin/limits'])">
          <app-icon name="limits" [size]="16" /> Limits
        </button>
        <button type="button" class="with-icon trash-view" (click)="showTrash(!inTrash())">
          @if (inTrash()) {
            Back to all campaigns
          } @else {
            <app-icon name="trash" [size]="16" /> Trash
          }
        </button>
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
      </app-page-header>

      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }

      <app-imported-campaign />

      @if (inTrash()) {
        <app-admin-trash (restored)="reload()" />
      } @else if (loading()) {
        <p class="empty" role="status">Loading campaigns...</p>
      } @else if (sessions().length === 0) {
        <p class="empty">No campaigns found.</p>
      } @else {
        <div #tableWrap class="table-wrap" tabindex="-1">
          <!-- The buttons drop their words when the table would not fit without scrolling. -->
          <table class="data-table" [class.compact]="compactActions()">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Game Master</th>
                <th>Owner</th>
                <th>Invitation code</th>
                <th>Participants</th>
                <th>Maps</th>
                <th>Pictures</th>
                <th>Created</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (session of sessions(); track session.id) {
                <tr [class.current]="session.id === currentSessionId()">
                  <td>
                    <app-inline-edit
                      buttonText="Rename"
                      required
                      [maxLength]="limits().campaignNameLength"
                      [label]="'New name for ' + session.name"
                      [triggerLabel]="'Rename ' + session.name"
                      [value]="session.name"
                      [busy]="savingName()"
                      [error]="nameError()"
                      [editing]="nameEditing() === session.id"
                      (editingChange)="editName($event ? session.id : null)"
                      (save)="saveName(session, $event)"
                      ><strong [title]="'Campaign id: ' + session.id">{{
                        session.name
                      }}</strong></app-inline-edit
                    >
                    @if (session.id === currentSessionId()) {
                      <span class="current-label">Current</span>
                    }
                  </td>
                  <td>{{ session.gameMaster ?? 'None' }}</td>
                  <td>
                    @if (session.ownerEmail) {
                      {{ session.ownerEmail }}
                    } @else {
                      <span class="no-owner">
                        <strong>No owner</strong>
                        @if (session.ownerLeftAt; as left) {
                          &ngsp;<span class="since">since {{ left | date: 'yyyy-MM-dd' }}</span>
                        }
                      </span>
                    }
                    <button
                      type="button"
                      class="link change-owner"
                      [attr.aria-label]="
                        session.ownerEmail
                          ? 'Change the owner of ' + session.name
                          : 'Give ' + session.name + ' to somebody'
                      "
                      (click)="askForOwner(session)"
                    >
                      {{ session.ownerEmail ? 'Change...' : 'Give to...' }}
                    </button>
                  </td>
                  <td>
                    <code>{{ session.joinCode }}</code>
                  </td>
                  <td>{{ session.participantCount }}</td>
                  <td>{{ session.mapCount }}</td>
                  <td>
                    <a
                      [routerLink]="['/admin/pictures', session.id]"
                      [title]="'See, rename and delete the pictures of ' + session.name"
                      >{{ session.imageCount }}
                      {{ session.imageCount === 1 ? 'picture' : 'pictures' }}</a
                    >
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
                      }
                      @if (session.canDownload) {
                        <a
                          class="export"
                          [href]="exportUrl(session.id)"
                          download
                          [attr.aria-label]="'Export ' + session.name"
                          title="Download the campaign and its images as a file"
                        >
                          <app-icon name="export" [size]="16" /><span class="label">Download</span>
                        </a>
                      }
                      <button
                        type="button"
                        class="trash"
                        [disabled]="deleting()"
                        [attr.aria-label]="'Delete ' + session.name"
                        title="Delete the campaign"
                        (click)="askToDelete(session)"
                      >
                        <app-icon name="trash" [size]="16" /><span class="label">Delete</span>
                      </button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </main>

    @if (newOwner(); as asked) {
      <app-new-owner-dialog
        [campaign]="asked.session.name"
        [choices]="asked.choices"
        [busy]="savingOwner()"
        [error]="asked.error"
        (confirmed)="giveTo($event)"
        (canceled)="newOwner.set(null)"
      />
    }

    @if (deletion(); as asked) {
      <app-delete-campaign-dialog
        [name]="asked.session.name"
        [preview]="asked.preview"
        [asAdmin]="true"
        [current]="asked.session.id === currentSessionId()"
        [busy]="deleting()"
        [error]="asked.error"
        (confirmed)="deleteSession()"
        (canceled)="deletion.set(null)"
      />
    }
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
      /* A long name wraps rather than push the buttons out of sight (named as the shared rule it overrides). */
      .table-wrap td:first-child {
        white-space: normal;
        min-width: 14rem;
      }
      /* The field of a name being changed is as wide as its cell. */
      td:first-child app-inline-edit.editing {
        width: 100%;
      }
      /* Since when below, so that the row's buttons stay in view */
      .no-owner {
        display: inline-block;
        vertical-align: middle;
      }
      .since {
        display: block;
        color: var(--muted);
        font-size: var(--text-sm);
      }
      .change-owner {
        margin-left: var(--space-xs);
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
    `,
  ],
})
export class AdminPage implements OnInit {
  private readonly adminApi = inject(AdminApiService);
  private readonly store = inject(BoardStore);
  private readonly notices = inject(NoticeService);
  private readonly locale = inject(LOCALE_ID);
  private readonly injector = inject(Injector);
  protected readonly importer = inject(CampaignImport);
  protected readonly router = inject(Router);

  protected readonly sessions = signal<readonly AdminSession[]>([]);
  /** The campaign asked to be deleted, in its dialog; null while none is. */
  protected readonly deletion = signal<{
    session: AdminSession;
    preview: CampaignDeletionPreview | null;
    error: string | null;
  } | null>(null);
  protected readonly loading = signal(true);
  protected readonly deleting = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The campaign being renamed, or null. */
  protected readonly nameEditing = signal<string | null>(null);
  /** Why it could not be renamed, shown under the name being typed. */
  protected readonly nameError = signal<string | null>(null);
  protected readonly savingName = signal(false);
  protected readonly limits = inject(LimitsService).limits;
  /** The campaign to get another owner, in its dialog, with who it can be given to; null while none is. */
  protected readonly newOwner = signal<{
    session: AdminSession;
    choices: NewOwnerChoices | null;
    error: string | null;
  } | null>(null);
  /** Whether the row buttons show just their icons, as the table would not fit with their words. */
  protected readonly compactActions = signal(false);
  private readonly tableWrap = viewChild<ElementRef<HTMLElement>>('tableWrap');
  protected readonly savingOwner = signal(false);
  protected readonly opening = signal(false);
  protected readonly currentSessionId = computed(() => this.store.me()?.sessionId ?? null);

  async ngOnInit(): Promise<void> {
    try {
      this.sessions.set(await firstValueFrom(this.adminApi.adminSessions()));
    } catch (e) {
      this.error.set(errorText(e, 'Could not load the campaigns.'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Renames the campaign for everybody in it. */
  protected async saveName(session: AdminSession, typed: string): Promise<void> {
    const name = typed.trim();
    if (name === session.name) {
      this.editName(null);
      return;
    }
    this.savingName.set(true);
    this.nameError.set(null);
    try {
      const saved = await firstValueFrom(this.adminApi.renameCampaign(session.id, name));
      this.sessions.update((all) =>
        all.map((s) => (s.id === session.id ? { ...s, name: saved.name } : s)),
      );
      if (session.id === this.currentSessionId()) {
        this.store.campaignRenamed(saved.name);
      }
      this.nameEditing.set(null);
    } catch (e) {
      this.nameError.set(
        changeErrorText(e, `Could not rename ${session.name}.`, `${session.name} was renamed`),
      );
    } finally {
      this.savingName.set(false);
    }
  }

  /** Opens the name of a campaign for changing, or closes it (null), without the last refusal. */
  protected editName(sessionId: string | null): void {
    this.nameEditing.set(sessionId);
    this.nameError.set(null);
  }

  /** Asks who the campaign is to be given to. */
  protected async askForOwner(session: AdminSession): Promise<void> {
    this.newOwner.set({ session, choices: null, error: null });
    // An answer that comes once the dialog was closed, or opened for another campaign, is not for it
    const answered = (choices: NewOwnerChoices | null, error: string | null) =>
      this.newOwner.update((asked) =>
        asked?.session === session ? { session, choices, error } : asked,
      );
    try {
      answered(await firstValueFrom(this.adminApi.newOwnerChoices(session.id)), null);
    } catch (e) {
      answered(null, errorText(e, 'Could not load the users.'));
    }
  }

  /** Gives the campaign to the user chosen. More than its owner may change (who runs it, how many are in it). */
  protected async giveTo(user: NewOwnerChoice): Promise<void> {
    const session = this.newOwner()?.session;
    if (!session || this.savingOwner()) {
      return;
    }
    this.savingOwner.set(true);
    try {
      await firstValueFrom(this.adminApi.setCampaignOwner(session.id, user.id));
    } catch (e) {
      const error = changeErrorText(
        e,
        `Could not change the owner of ${session.name}.`,
        `${session.name} has a new owner`,
      );
      this.newOwner.update((asked) => asked && { ...asked, error });
      return;
    } finally {
      this.savingOwner.set(false);
    }
    this.newOwner.set(null);
    this.notices.success(
      `${quoted(user.displayName)}, who signs in ${signsIn(user, this.locale)}, now owns ${quoted(session.name)}.`,
    );
    await this.reload();
  }

  constructor() {
    // The rows (and what they show) decide how wide the table wants to be.
    afterRenderEffect(() => {
      this.sessions();
      this.nameEditing();
      this.fitActions();
    });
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
    table.style.width = 'max-content';
    const needed = table.getBoundingClientRect().width;
    table.style.width = width;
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

  /** Whether the trash is shown, rather than the campaigns. */
  protected readonly inTrash = signal(false);

  protected showTrash(shown: boolean): void {
    this.inTrash.set(shown);
  }

  /** Reads the campaigns again, one of which was restored. */
  protected async reload(): Promise<void> {
    try {
      this.sessions.set(await firstValueFrom(this.adminApi.adminSessions()));
    } catch (e) {
      this.error.set(errorText(e, 'Could not load the campaigns.'));
    }
  }

  /** Restores the campaign just deleted. */
  private async restore(session: AdminSession): Promise<void> {
    try {
      await firstValueFrom(this.adminApi.restoreSession(session.id));
    } catch (e) {
      this.notices.error(
        changeErrorText(e, `Could not restore ${session.name}.`, `${session.name} was restored`),
      );
      return;
    }
    this.notices.success(`Restored ${session.name}.`);
    await this.reload();
  }

  /** Asks to confirm deleting the campaign, saying what goes with it. */
  protected async askToDelete(session: AdminSession): Promise<void> {
    this.deletion.set({ session, preview: null, error: null });
    // An answer that comes once the dialog was closed, or opened for another campaign, is not for it
    const answered = (preview: CampaignDeletionPreview | null, error: string | null) =>
      this.deletion.update((asked) =>
        asked?.session === session ? { session, preview, error } : asked,
      );
    try {
      answered(await firstValueFrom(this.adminApi.sessionDeletion(session.id)), null);
    } catch (e) {
      answered(null, errorText(e, 'Could not ask the server.'));
    }
  }

  protected async deleteSession(): Promise<void> {
    const session = this.deletion()?.session;
    if (!session || this.deleting()) {
      return;
    }
    this.deleting.set(true);
    try {
      await firstValueFrom(this.adminApi.deleteAdminSession(session.id));
    } catch (e) {
      this.deletion.update(
        (asked) =>
          asked && {
            ...asked,
            error: changeErrorText(
              e,
              'Could not delete the campaign.',
              `${session.name} was moved to the trash`,
            ),
          },
      );
      return;
    } finally {
      this.deleting.set(false);
    }
    this.deletion.set(null);
    this.importer.deleted(session.id);
    this.notices.info(`Moved ${session.name} to the trash.`, {
      label: 'Undo',
      run: () => void this.restore(session),
    });
    if (session.id === this.store.me()?.sessionId) {
      this.store.goHome();
      await this.router.navigate(['/']);
      return;
    }
    this.sessions.update((all) => all.filter((item) => item.id !== session.id));
    // The button that had the focus went with the row
    afterNextRender(() => this.tableWrap()?.nativeElement.focus(), { injector: this.injector });
  }
}
