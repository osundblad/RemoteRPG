import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { BoardStore } from '../core/board.store';
import { AuthStatus } from '../core/models';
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
  imports: [Icon],
  template: `
    <div class="actions">
      @if (canDownload() && exportUrl(); as url) {
        <a
          class="file-button"
          [href]="url"
          download
          title="Download everything in the campaign, its pictures too, as one file"
        >
          <app-icon name="export" [size]="14" /> Download campaign
        </a>
      }
      @if (canImport()) {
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
          class="small"
          [disabled]="importer.importing()"
          title="Make a new campaign from a campaign file; this one stays as it is"
          (click)="importInput.click()"
        >
          <app-icon name="import" [size]="14" />
          {{ importer.importing() ? 'Importing...' : 'Import as new campaign' }}
        </button>
      }
    </div>
    @if (!canDownload()) {
      <p class="status">Only the campaign's owner can download the whole campaign.</p>
    }
    @if (importer.error(); as message) {
      <p class="problem" role="alert">{{ message }}</p>
    }
    @if (importer.imported(); as info) {
      <p class="status" role="status">
        Imported {{ info.sessionName }} as a new campaign, with you as its game master. Players join
        it with code <code>{{ info.joinCode }}</code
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
      font-size: var(--text-sm);
    }
    .status {
      color: var(--muted);
    }
    .problem {
      color: var(--error);
    }
  `,
})
export class CampaignArchive implements OnInit {
  private readonly api = inject(ApiService);
  private readonly store = inject(BoardStore);
  protected readonly importer = inject(CampaignImport);

  /** Where the shown campaign downloads from; none outside a campaign. */
  protected readonly exportUrl = computed(() => {
    const sessionId = this.store.me()?.sessionId;
    return sessionId ? this.api.exportSessionUrl(sessionId) : null;
  });
  /** Importing makes a campaign, so it needs what creating one does (an approved user, with the sign-in gate on). */
  protected readonly canImport = signal(true);
  /** What the server said about the caller; null until it has, when everything is offered. */
  private readonly status = signal<AuthStatus | null>(null);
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
    void this.loadCanImport();
  }

  protected async importFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again imports it again
    if (file) {
      await this.importer.importFile(file);
    }
  }

  private async loadCanImport(): Promise<void> {
    try {
      const status = await firstValueFrom(this.api.authStatus());
      this.status.set(status);
      this.canImport.set(!status.loginRequired || status.canHost);
    } catch {
      // Keep offering it: the server refuses it when the caller may not.
    }
  }
}
