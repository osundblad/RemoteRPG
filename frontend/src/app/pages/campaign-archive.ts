import { FileButton } from '../ui/file-button';
import { Component, computed, inject, OnInit } from '@angular/core';
import { AdminApiService } from '../core/admin-api.service';
import { AuthService } from '../core/auth.service';
import { BoardStore } from '../core/board.store';
import { CampaignImport } from '../core/campaign-import';
import { Icon } from '../ui/icon';

/**
 * GM: the whole campaign as a file (maps, PCs and NPCs with their sheets, notes, drawings, walls, rules and pictures),
 * to keep as a backup or move to another server, and a campaign file imported as a new campaign, which the GM can
 * then open. The campaign they are in stays as it is.
 */
@Component({
  selector: 'app-campaign-archive',
  providers: [CampaignImport],
  imports: [FileButton, Icon],
  template: `
    <div class="actions">
      @if (canDownload() && exportUrl(); as url) {
        <a
          class="file-button"
          [href]="url"
          download
          title="Download everything in the campaign, its pictures too, as one file"
        >
          <app-icon name="export" [size]="16" /> Download campaign
        </a>
      }
      @if (canImport()) {
        <button
          type="button"
          class="small"
          appFileButton
          accept=".zip,application/zip"
          fileInputName="importInput"
          [disabled]="importer.importing()"
          title="Make a new campaign from a campaign file; this one stays as it is"
          (picked)="importFile($event)"
        >
          <app-icon name="import" [size]="16" />
          {{ importer.importing() ? 'Importing...' : 'Import as new campaign' }}
        </button>
      }
    </div>
    @if (!canDownload()) {
      <p class="hint status">Only the campaign's owner can download the whole campaign.</p>
    }
    @if (importer.error(); as message) {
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
      <p class="hint status" role="status">
        Imported {{ info.sessionName }} as a new campaign, with you as its game master. Players join
        it with code <code>{{ info.joinCode }}</code>.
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
  `,
  styles: `
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
    }
    .small,
    .file-button {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    /* A download link dressed like the small button next to it. */
    .file-button {
      padding: var(--space-xs) var(--space-sm);
      font-size: var(--text-sm);
      color: var(--text);
      text-decoration: none;
      background: var(--field);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    .file-button:hover {
      border-color: var(--accent);
    }
    .status,
    .problem {
      margin: var(--space-sm) 0 0;
    }
  `,
})
export class CampaignArchive implements OnInit {
  private readonly adminApi = inject(AdminApiService);
  private readonly auth = inject(AuthService);
  private readonly store = inject(BoardStore);
  protected readonly importer = inject(CampaignImport);

  /** Where the shown campaign downloads from; none outside a campaign. */
  protected readonly exportUrl = computed(() => {
    const sessionId = this.store.me()?.sessionId;
    return sessionId ? this.adminApi.exportSessionUrl(sessionId) : null;
  });
  /** Importing makes a campaign, so it needs what creating one does (an approved user, with the sign-in gate on). */
  protected readonly canImport = this.auth.canHost;
  /** What the server said about the caller; null until it has, when everything is offered. */
  private readonly status = this.auth.status;
  /**
   * Whether the server lets the caller download the campaign: without the sign-in gate every GM; with it a
   * superadmin, the campaign's owner, or any of its GMs while nobody owns it (see AccessControl.md).
   */
  protected readonly canDownload = computed(() => {
    const status = this.status();
    if (!status || !status.loginRequired || status.role === 'SUPERADMIN') {
      return true;
    }
    const participants = this.store.board()?.participants ?? [];
    const owner = participants.find((p) => p.owner);
    return !owner || owner.id === this.store.me()?.participantId;
  });

  ngOnInit(): void {
    // Until the server has said who the caller is (or when it cannot be asked), everything is offered: the server
    // refuses what the caller may not do.
    void this.auth.load();
  }

  protected async importFile(files: File[]): Promise<void> {
    const [file] = files;
    if (file) {
      await this.importer.importFile(file);
    }
  }
}
