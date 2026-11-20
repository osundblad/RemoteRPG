import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  Injector,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import { ApiService, THUMBNAIL_SIZE } from '../core/api.service';
import { BoardStore } from '../core/board.store';
import { AdminSession, ImageInfo, ImageType } from '../core/models';
import { CampaignImport } from '../core/campaign-import';
import { Icon } from '../ui/icon';
import { PageHeader } from '../ui/page-header';

/** GM-only overview, export, import and deletion of every campaign stored by this installation. */
@Component({
  selector: 'app-admin-page',
  providers: [CampaignImport],
  imports: [PageHeader, DatePipe, NgTemplateOutlet, ConfirmDialog, Icon],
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
          <input
            #importInput
            type="file"
            class="sr-only"
            accept=".zip,application/zip"
            tabindex="-1"
            aria-hidden="true"
            (change)="importFile($event)"
          />
          <button
            type="button"
            class="with-icon"
            [disabled]="importer.importing()"
            title="Make a new campaign from a campaign file (made with Download)"
            (click)="importInput.click()"
          >
            <app-icon name="import" [size]="16" />
            {{ importer.importing() ? 'Importing...' : 'Import campaign' }}
          </button>
        }
      </app-page-header>

      @if (error() ?? importer.error(); as message) {
        <p class="error" role="alert">{{ message }}</p>
      }

      @if (importer.imported(); as info) {
        <p class="notice" role="status">
          Imported {{ info.sessionName }} with you as its game master. Players join with code
          <code>{{ info.joinCode }}</code
          >.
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
        <p class="empty">Loading sessions...</p>
      } @else if (sessions().length === 0) {
        <p class="empty">No game sessions found.</p>
      } @else {
        <div #tableWrap class="table-wrap">
          <!-- The buttons drop their words when the table would not fit without scrolling. -->
          <table [class.compact]="compactActions()">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Game Master</th>
                @if (signedInAdmin()) {
                  <th>Owner</th>
                }
                <th>Join code</th>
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
                      @if (ownerEditing() === session.id) {
                        <form
                          class="owner"
                          (submit)="$event.preventDefault(); saveOwner(session, ownerInput.value)"
                          (keydown.escape)="cancelOwnerEdit(session.id)"
                        >
                          <input
                            #ownerInput
                            type="email"
                            required
                            [attr.aria-label]="'New owner of ' + session.name"
                            placeholder="Email of an approved user"
                            [value]="session.ownerEmail ?? ''"
                          />
                          <button type="submit" class="small" [disabled]="savingOwner()">
                            Save
                          </button>
                          <button type="button" class="small" (click)="cancelOwnerEdit(session.id)">
                            Cancel
                          </button>
                        </form>
                      } @else {
                        <!-- Changed seldom, so no button: double-click (or F2) the owner, as a map tab is renamed. -->
                        <span
                          class="owner-email"
                          tabindex="0"
                          title="Double-click to change"
                          [attr.aria-label]="
                            'Owner of ' +
                            session.name +
                            ': ' +
                            (session.ownerEmail ?? 'nobody') +
                            '. Double-click or press F2 to change.'
                          "
                          [attr.data-session]="session.id"
                          (dblclick)="editOwner(session.id)"
                          (keydown.f2)="editOwner(session.id)"
                          >{{ session.ownerEmail ?? 'Nobody' }}</span
                        >
                      }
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
                      @if (imagesLoading()) {
                        <p class="empty">Loading images...</p>
                      } @else if (imagesError(); as message) {
                        <p class="error" role="alert">{{ message }}</p>
                      } @else {
                        @for (group of groups(); track group.type) {
                          <details class="group" open>
                            <summary>{{ group.label }} ({{ group.count }})</summary>
                            @if (group.type === 'TOKEN') {
                              <div class="group-actions">
                                <input
                                  #libraryInput
                                  type="file"
                                  class="sr-only"
                                  accept=".zip,application/zip"
                                  tabindex="-1"
                                  aria-hidden="true"
                                  (change)="importLibrary(session.id, $event)"
                                />
                                <button
                                  type="button"
                                  class="with-icon"
                                  [disabled]="importingImages()"
                                  title="Add every image in a ZIP file as a token image; the folders in the file become image folders"
                                  (click)="libraryInput.click()"
                                >
                                  <app-icon name="import" [size]="16" />
                                  {{
                                    importingImages() ? 'Importing...' : 'Import token images (zip)'
                                  }}
                                </button>
                                @if (libraryNotice(); as notice) {
                                  <span class="library-notice" role="status">{{ notice }}</span>
                                }
                                @if (libraryError(); as message) {
                                  <span class="library-error" role="alert">{{ message }}</span>
                                }
                              </div>
                            }
                            @if (group.count === 0) {
                              <p class="empty">No {{ group.label.toLowerCase() }}.</p>
                            } @else {
                              @for (folder of group.folders; track folder.name) {
                                @if (folder.name) {
                                  <details class="folder">
                                    <summary>
                                      {{ folder.name }} ({{ folder.images.length }})
                                    </summary>
                                    <ng-container
                                      *ngTemplateOutlet="
                                        imageList;
                                        context: { $implicit: folder.images, sessionId: session.id }
                                      "
                                    />
                                  </details>
                                } @else {
                                  <ng-container
                                    *ngTemplateOutlet="
                                      imageList;
                                      context: { $implicit: folder.images, sessionId: session.id }
                                    "
                                  />
                                }
                              }
                            }
                          </details>
                        }
                      }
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

    <ng-template #imageList let-images let-sessionId="sessionId">
      <ul class="images">
        @for (image of images; track image.id) {
          <li>
            <img
              class="thumb"
              tabindex="0"
              [src]="imageSrc(sessionId, image.id)"
              [alt]="image.name"
              (mouseenter)="showPreview(sessionId, image)"
              (mouseleave)="hidePreview()"
              (focus)="showPreview(sessionId, image)"
              (blur)="hidePreview()"
            />
            <input
              [attr.aria-label]="'Name of ' + image.name"
              [value]="draftFor(image)"
              maxlength="100"
              (input)="setDraft(image.id, $event)"
            />
            <button type="button" [disabled]="!canSave(image)" (click)="saveName(sessionId, image)">
              Save
            </button>
            @if (renameErrorFor(image); as message) {
              <span class="rename-error" role="alert">{{ message }}</span>
            }
          </li>
        }
      </ul>
    </ng-template>

    @if (preview(); as p) {
      <div class="preview-overlay" aria-hidden="true">
        <img [src]="p.src" [alt]="p.name" />
        <span>{{ p.name }}</span>
      </div>
    }
  `,
  styles: `
    /* As wide as the window: a wider window gives the table room for the row buttons' words. */
    main {
      --page-width: 100vw;
    }
    p {
      margin: 0;
    }
    .notice {
      margin-bottom: 1rem;
      padding: var(--space-sm) var(--space-lg);
      border-radius: var(--radius);
      background: #1f3a2a;
    }
    .notice code {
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
    /* A link dressed like the trashcan button next to it. */
    .owner-email {
      cursor: default;
      border-bottom: 1px dotted var(--muted);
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
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-xs);
      padding: var(--space-xs) var(--space-sm);
      font-size: var(--text-sm);
      color: var(--muted);
    }
    button.swap:hover:not(:disabled) {
      color: var(--text);
    }
    .empty {
      color: var(--muted);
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
      padding: var(--space-md);
      border-bottom: 1px solid #ffffff16;
      text-align: left;
      white-space: nowrap;
    }
    th {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    tbody tr:last-child td {
      border-bottom: 0;
    }
    tbody tr.current {
      background: #ffffff0a;
    }
    td:first-child {
      white-space: normal;
      min-width: 14rem;
    }
    .current-label {
      display: inline-block;
      margin-left: 0.5rem;
      padding: var(--space-2xs) var(--space-sm);
      border-radius: 999px;
      background: var(--accent);
      color: #fff;
      font-size: var(--text-xs);
      font-weight: 600;
      vertical-align: middle;
    }
    .error {
      margin-bottom: 1rem;
      color: var(--error);
    }
    form.owner {
      display: flex;
      gap: var(--space-xs);
    }
    button.link {
      background: none;
      border: 0;
      padding: 0;
      color: var(--accent);
      cursor: pointer;
      font: inherit;
    }
    tr.images-row td {
      white-space: normal;
      background: #ffffff08;
    }
    details.group {
      border: 1px solid #ffffff18;
      border-radius: var(--radius);
      padding: var(--space-sm) var(--space-sm);
      margin-bottom: 0.5rem;
    }
    details.group > summary {
      cursor: pointer;
      font-weight: 600;
      user-select: none;
      padding: var(--space-2xs) 0;
    }
    details.group > summary:hover {
      color: var(--accent);
    }
    .group-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      margin: 0.4rem 0;
    }
    .library-notice {
      color: var(--success);
    }
    .library-error,
    .rename-error {
      color: var(--error);
    }
    details.folder {
      margin: 0.3rem 0 0 0.25rem;
      padding-left: var(--space-sm);
      border-left: 1px solid #ffffff18;
    }
    details.folder > summary {
      cursor: pointer;
      color: var(--muted);
      user-select: none;
    }
    details.folder > summary:hover {
      color: var(--accent);
    }
    ul.images {
      list-style: none;
      margin: 0.4rem 0 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    ul.images li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    img.thumb {
      width: 2.5rem;
      height: 2.5rem;
      object-fit: cover;
      border-radius: var(--radius-sm);
      background: #00000033;
      cursor: zoom-in;
      flex: none;
    }
    img.thumb:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    ul.images input {
      flex: 1;
      max-width: 24rem;
    }
    .preview-overlay {
      position: fixed;
      right: 1.5rem;
      bottom: 1.5rem;
      z-index: 50;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm);
      background: var(--panel);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      box-shadow: 0 10px 30px #000000aa;
      pointer-events: none;
    }
    .preview-overlay img {
      max-width: min(40vw, 480px);
      max-height: min(60vh, 480px);
      object-fit: contain;
      border-radius: var(--radius);
    }
    .preview-overlay span {
      color: var(--muted);
      font-size: var(--text-sm);
      max-width: 40vw;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class AdminPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly store = inject(BoardStore);
  protected readonly importer = inject(CampaignImport);
  protected readonly router = inject(Router);

  protected readonly sessions = signal<readonly AdminSession[]>([]);
  protected readonly sessionToDelete = signal<AdminSession | null>(null);
  protected readonly loading = signal(true);
  protected readonly deleting = signal(false);
  protected readonly error = signal<string | null>(null);
  /**
   * Whether the caller administers the whole server: always without the Google sign-in gate, else an admin or
   * superadmin. Anyone else sees and manages just their own campaign (see AccessControl.md).
   */
  protected readonly serverAdmin = signal(true);
  /** Whether the caller may import a campaign: like creating one, it needs an approved user when the gate is on. */
  protected readonly canImport = signal(true);
  /** Whether people sign in with Google here, so campaigns have owners (shown to admins only). */
  protected readonly accounts = signal(false);
  /** An admin signed in with Google: manages the users and gives campaigns to other owners. */
  protected readonly signedInAdmin = computed(() => this.accounts() && this.serverAdmin());
  /** The campaign whose owner is being changed, or null. */
  protected readonly ownerEditing = signal<string | null>(null);
  /** Whether the row buttons show just their icons, as the table would not fit with their words. */
  protected readonly compactActions = signal(false);
  private readonly tableWrap = viewChild<ElementRef<HTMLElement>>('tableWrap');
  private readonly injector = inject(Injector);
  protected readonly savingOwner = signal(false);
  protected readonly opening = signal(false);
  protected readonly currentSessionId = computed(() => this.store.me()?.sessionId ?? null);

  /** The campaign whose images are shown, or null when none is expanded. */
  protected readonly expandedId = signal<string | null>(null);
  protected readonly images = signal<readonly ImageInfo[]>([]);
  protected readonly imagesLoading = signal(false);
  /** Why the images could not be loaded, shown instead of them. */
  protected readonly imagesError = signal<string | null>(null);
  /** Why the last rename failed, shown beside its image while the list stays. */
  protected readonly renameError = signal<{ imageId: string; message: string } | null>(null);
  /** Edited-but-unsaved names, keyed by image id. */
  private readonly drafts = signal<Record<string, string>>({});
  /** The image shown enlarged while a thumbnail is hovered or focused. */
  protected readonly preview = signal<{ src: string; name: string } | null>(null);
  protected readonly importingImages = signal(false);
  /** The outcome of the last token image import, for the campaign whose images are shown. */
  protected readonly libraryNotice = signal<string | null>(null);
  protected readonly libraryError = signal<string | null>(null);

  /** The images split into independently foldable groups, backgrounds first, each sorted into folders. */
  protected readonly groups = computed(() => {
    const all = this.images();
    return IMAGE_GROUPS.map(({ type, label }) => {
      const images = all.filter((i) => i.type === type);
      return { type, label, count: images.length, folders: byFolder(images) };
    });
  });

  async ngOnInit(): Promise<void> {
    void this.loadAuthStatus();
    try {
      this.sessions.set(await firstValueFrom(this.api.adminSessions()));
    } catch {
      this.error.set('Could not load game sessions.');
    } finally {
      this.loading.set(false);
    }
  }

  private async loadAuthStatus(): Promise<void> {
    try {
      const status = await firstValueFrom(this.api.authStatus());
      this.serverAdmin.set(
        !status.loginRequired || status.role === 'ADMIN' || status.role === 'SUPERADMIN',
      );
      this.canImport.set(!status.loginRequired || status.canHost);
      this.accounts.set(status.loginRequired);
    } catch {
      // Keep offering everything: the server refuses what the caller may not do.
    }
  }

  /** Gives the campaign to the approved user with the email. */
  protected async saveOwner(session: AdminSession, email: string): Promise<void> {
    const owner = email.trim().toLowerCase();
    if (!owner) {
      return;
    }
    this.savingOwner.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.setCampaignOwner(session.id, owner));
      this.sessions.update((all) =>
        all.map((s) => (s.id === session.id ? { ...s, ownerEmail: owner } : s)),
      );
      this.ownerEditing.set(null);
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && e.status === 404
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

  /** Opens the owner of the campaign for changing, with the cursor in the email field. */
  protected editOwner(sessionId: string): void {
    this.ownerEditing.set(sessionId);
    afterNextRender(
      () =>
        this.tableWrap()
          ?.nativeElement.querySelector<HTMLInputElement>('form.owner input')
          ?.focus(),
      { injector: this.injector },
    );
  }

  /** Leaves the owner as it was (Cancel or Escape), with the focus back on it. */
  protected cancelOwnerEdit(sessionId: string): void {
    this.ownerEditing.set(null);
    afterNextRender(
      () =>
        this.tableWrap()
          ?.nativeElement.querySelector<HTMLElement>(`.owner-email[data-session="${sessionId}"]`)
          ?.focus(),
      { injector: this.injector },
    );
  }

  @HostListener('window:resize')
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
    return this.api.exportSessionUrl(sessionId);
  }

  protected async importFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again imports it again
    if (!file) {
      return;
    }
    this.error.set(null);
    if (!(await this.importer.importFile(file))) {
      return;
    }
    // The import is done; a list that fails to load must not say it failed (importing again would make two).
    try {
      this.sessions.set(await firstValueFrom(this.api.adminSessions()));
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
      this.store.enter(await firstValueFrom(this.api.adminEnter(session.id)));
      await this.router.navigate(['/board']);
    } catch {
      this.error.set(`Could not switch to ${session.name}.`);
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
      await firstValueFrom(this.api.deleteAdminSession(session.id));
      this.sessionToDelete.set(null);
      if (session.id === this.store.me()?.sessionId) {
        await this.store.leave();
        await this.router.navigate(['/']);
        return;
      }
      this.sessions.update((all) => all.filter((item) => item.id !== session.id));
    } catch {
      this.error.set('Could not delete the game session.');
    } finally {
      this.deleting.set(false);
    }
  }

  protected async toggleImages(sessionId: string): Promise<void> {
    if (this.expandedId() === sessionId) {
      this.expandedId.set(null);
      return;
    }
    this.expandedId.set(sessionId);
    this.images.set([]);
    this.drafts.set({});
    this.imagesError.set(null);
    this.renameError.set(null);
    this.libraryNotice.set(null);
    this.libraryError.set(null);
    this.imagesLoading.set(true);
    // Another campaign may be opened while this one's images load: then its answer is not shown.
    const stillOpen = () => this.expandedId() === sessionId;
    try {
      const loaded = await firstValueFrom(this.api.adminSessionImages(sessionId));
      if (stillOpen()) {
        this.images.set(loaded);
        this.drafts.set(Object.fromEntries(loaded.map((image) => [image.id, image.name])));
      }
    } catch {
      if (stillOpen()) {
        this.imagesError.set('Could not load the images.');
      }
    } finally {
      if (stillOpen()) {
        this.imagesLoading.set(false);
      }
    }
  }

  /** Adds the images in a ZIP file to the campaign as token images, each in the folder it has in the file. */
  protected async importLibrary(sessionId: string, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again imports it again
    if (!file || this.importingImages()) {
      return;
    }
    this.importingImages.set(true);
    this.libraryNotice.set(null);
    this.libraryError.set(null);
    try {
      const result = await firstValueFrom(this.api.importImages(sessionId, file));
      const added = result.images;
      if (this.expandedId() === sessionId) {
        this.images.update((all) => [...added, ...all]);
        this.drafts.update((all) => ({
          ...all,
          ...Object.fromEntries(added.map((image) => [image.id, image.name])),
        }));
      }
      this.sessions.update((all) =>
        all.map((s) =>
          s.id === sessionId ? { ...s, imageCount: s.imageCount + added.length } : s,
        ),
      );
      const skipped = result.skipped
        ? `; skipped ${result.skipped} ${result.skipped === 1 ? 'file that is' : 'files that are'} not an image`
        : '';
      this.libraryNotice.set(
        `Imported ${added.length} token ${added.length === 1 ? 'image' : 'images'}${skipped}.`,
      );
    } catch (e) {
      this.libraryError.set(
        e instanceof HttpErrorResponse && e.status === 413
          ? 'The file is too large to import; the limit is 100 MB.'
          : 'Could not import the images. Choose a ZIP file with PNG, JPEG, GIF or WebP images.',
      );
    } finally {
      this.importingImages.set(false);
    }
  }

  protected imageSrc(sessionId: string, imageId: string): string {
    return this.api.adminImageUrl(sessionId, imageId, THUMBNAIL_SIZE);
  }

  protected showPreview(sessionId: string, image: ImageInfo): void {
    this.preview.set({
      src: this.api.adminImageUrl(sessionId, image.id, PREVIEW_SIZE),
      name: image.name,
    });
  }

  protected hidePreview(): void {
    this.preview.set(null);
  }

  protected draftFor(image: ImageInfo): string {
    return this.drafts()[image.id] ?? image.name;
  }

  protected setDraft(imageId: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.drafts.update((all) => ({ ...all, [imageId]: value }));
  }

  /** Why the last rename of this image failed, or null. */
  protected renameErrorFor(image: ImageInfo): string | null {
    const failed = this.renameError();
    return failed?.imageId === image.id ? failed.message : null;
  }

  /** A name may be saved when it is non-blank and differs from the stored one. */
  protected canSave(image: ImageInfo): boolean {
    const draft = this.draftFor(image).trim();
    return draft.length > 0 && draft !== image.name;
  }

  protected async saveName(sessionId: string, image: ImageInfo): Promise<void> {
    if (!this.canSave(image)) {
      return;
    }
    const name = this.draftFor(image).trim();
    this.renameError.set(null);
    try {
      const updated = await firstValueFrom(this.api.renameImage(sessionId, image.id, name));
      this.images.update((all) => all.map((item) => (item.id === image.id ? updated : item)));
      this.drafts.update((all) => ({ ...all, [image.id]: updated.name }));
    } catch {
      this.renameError.set({ imageId: image.id, message: 'Could not rename the image.' });
    }
  }
}

/** Pixels asked for the hover preview, which is shown at most 480 CSS pixels wide. */
const PREVIEW_SIZE = 512;

const IMAGE_GROUPS: readonly { type: ImageType; label: string }[] = [
  { type: 'BACKGROUND', label: 'Backgrounds' },
  { type: 'TOKEN', label: 'Tokens' },
  { type: 'OBJECT', label: 'Objects' },
];

/** The images by folder, the images in no folder first and the folders in alphabetical order. */
function byFolder(images: readonly ImageInfo[]): { name: string; images: ImageInfo[] }[] {
  const folders = new Map<string, ImageInfo[]>();
  for (const image of images) {
    const name = image.folder ?? '';
    const list = folders.get(name);
    if (list) {
      list.push(image);
    } else {
      folders.set(name, [image]);
    }
  }
  return [...folders]
    .map(([name, list]) => ({ name, images: list }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
