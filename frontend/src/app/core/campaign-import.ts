import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { apiError, errorText, leavesOpen, uncertain } from './api-error';
import { AuthApiService } from './auth-api.service';
import { AdminApiService } from './admin-api.service';
import { BoardStore } from './board.store';
import { SessionInfo } from './models';
import { RejoinKeysService } from './rejoin-keys.service';
import { NoticeService } from '../ui/notices';

/**
 * Makes a new campaign from a campaign file (the archive Download campaign makes) or a Universal VTT map (which becomes
 * its first map), with the caller as its game master, and opens it on request. The campaign the caller is in stays as
 * it is. Why an import or an opening failed is told in a notice. Provided by the page that offers it.
 */
@Injectable()
export class CampaignImport {
  private readonly authApi = inject(AuthApiService);
  private readonly adminApi = inject(AdminApiService);
  private readonly store = inject(BoardStore);
  private readonly rejoinKeys = inject(RejoinKeysService);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);

  readonly importing = signal(false);
  /** The caller in the campaign just imported, until another import starts, it is put away or the campaign is deleted. */
  readonly imported = signal<SessionInfo | null>(null);
  readonly opening = signal(false);

  /** Imports the file; whether it worked. */
  async importFile(file: File): Promise<boolean> {
    if (this.importing()) {
      return false;
    }
    this.importing.set(true);
    this.imported.set(null);
    try {
      const info = await firstValueFrom(this.adminApi.importSession(file));
      if (info.joinCode && info.rejoinKey) {
        // Joining with the new code from this browser then gives back the game master, not a new player.
        this.rejoinKeys.remember(info.joinCode, {
          rejoinKey: info.rejoinKey,
          displayName: info.displayName,
          role: info.role,
          sessionId: info.sessionId,
        });
      }
      this.imported.set(info);
      return true;
    } catch (e) {
      this.notices.error(this.whyNotImported(e));
      return false;
    } finally {
      this.importing.set(false);
    }
  }

  /** Why the import failed; without an answer, or when the server failed, the campaign may be there all the same, and the file is not to blame. */
  private whyNotImported(e: unknown): string {
    const failure = apiError(e);
    if (failure?.tooLarge) {
      return `The file is too large to import. ${failure.message ?? ''}`.trim();
    }
    return errorText(
      e,
      leavesOpen(e)
        ? uncertain(
            e,
            'the campaign was imported',
            'Look among your campaigns before you try again.',
          )
        : 'Could not import the campaign. Choose a file made with Download campaign.',
    );
  }

  /** Switches to the imported campaign as its game master. */
  async open(info: SessionInfo): Promise<void> {
    if (!info.joinCode || this.opening()) {
      return;
    }
    this.opening.set(true);
    try {
      const entered = await firstValueFrom(
        this.authApi.joinSession(info.joinCode, info.displayName, info.rejoinKey),
      );
      this.store.enter(entered);
      await this.router.navigate(['/board']);
    } catch (e) {
      // Deleted meanwhile, elsewhere (another tab, another admin): nothing left to open.
      if (apiError(e)?.status === 404) {
        this.deleted(info.sessionId);
        this.notices.error('The imported campaign has been deleted.');
      } else {
        this.notices.error('Could not open the imported campaign.');
      }
    } finally {
      this.opening.set(false);
    }
  }

  /** Puts the notice of the campaign just imported away; joining with its code from this browser still gives the GM. */
  dismissImported(): void {
    this.imported.set(null);
  }

  /** A campaign was deleted: when it is the one just imported, its notice goes. */
  deleted(sessionId: string): void {
    if (this.imported()?.sessionId === sessionId) {
      this.imported.set(null);
    }
  }
}
