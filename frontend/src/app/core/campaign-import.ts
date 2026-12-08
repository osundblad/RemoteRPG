import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { apiError, errorText } from './api-error';
import { AuthApiService } from './auth-api.service';
import { AdminApiService } from './admin-api.service';
import { BoardStore } from './board.store';
import { FadingMessage } from './fading-message';
import { SessionInfo } from './models';
import { RejoinKeysService } from './rejoin-keys.service';

/**
 * Makes a new campaign from a campaign file (the archive Download campaign makes) or a Universal VTT map (which becomes
 * its first map), with the caller as its game master, and opens it on request. The campaign the caller is in stays as it is. Provided by the page that offers it.
 */
@Injectable()
export class CampaignImport {
  private readonly authApi = inject(AuthApiService);
  private readonly adminApi = inject(AdminApiService);
  private readonly store = inject(BoardStore);
  private readonly rejoinKeys = inject(RejoinKeysService);
  private readonly router = inject(Router);

  readonly importing = signal(false);
  /** The caller in the campaign just imported, until another import starts or the campaign is deleted. */
  readonly imported = signal<SessionInfo | null>(null);
  readonly opening = signal(false);
  /** Why the last import or opening failed; it goes by itself, as the board's errors do. */
  readonly problem = new FadingMessage();
  readonly error = this.problem.text;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.problem.stop());
  }

  /** Imports the file; whether it worked. */
  async importFile(file: File): Promise<boolean> {
    if (this.importing()) {
      return false;
    }
    this.importing.set(true);
    this.problem.clear();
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
      this.problem.show(
        apiError(e)?.tooLarge
          ? 'The file is too large to import; the limit is 100 MB.'
          : errorText(
              e,
              'Could not import the campaign. Choose a file made with Download campaign.',
            ),
      );
      return false;
    } finally {
      this.importing.set(false);
    }
  }

  /** Switches to the imported campaign as its game master. */
  async open(info: SessionInfo): Promise<void> {
    if (!info.joinCode || this.opening()) {
      return;
    }
    this.opening.set(true);
    this.problem.clear();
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
        this.problem.show('The imported campaign has been deleted.');
      } else {
        this.problem.show('Could not open the imported campaign.');
      }
    } finally {
      this.opening.set(false);
    }
  }

  /**
   * A campaign was deleted: when it is the one just imported, its notice goes, and the key that would have opened it
   * as its game master.
   */
  deleted(sessionId: string): void {
    if (this.imported()?.sessionId === sessionId) {
      this.imported.set(null);
      this.rejoinKeys.forgetSession(sessionId);
    }
  }
}
