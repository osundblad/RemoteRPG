import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { NoticeService } from '../ui/notices';
import { AuthApiService } from './auth-api.service';
import { AuthService } from './auth.service';
import { BoardTool, FIRST_DEFAULTS, inToolOrder } from './board-tools';
import { isArray, readJson, remove, writeJson } from './storage';

/** Where a guest's browser keeps the tools their new campaigns start with. */
export const BROWSER_TOOLS_KEY = 'rrpg.newCampaignTools';

/** What the notice says when a guest's defaults are taken into the account they signed in to. */
export const MOVED_TO_ACCOUNT = 'Your tools for new campaigns are now saved with your account.';

/** The tools kept in this browser; null for none kept (or none readable). */
function browserTools(): BoardTool[] | null {
  const kept = readJson<unknown[] | null>(BROWSER_TOOLS_KEY, isArray, null);
  return kept && inToolOrder(kept.filter((t): t is string => typeof t === 'string'));
}

/**
 * The tools a campaign the user creates starts with: their own, chosen on the Settings page or by turning a tool on in
 * a campaign ("Also in my new campaigns"); the first defaults (Draw) until they choose. A signed-in user's are kept with
 * their account, so they follow them to every device, and the server applies them itself when a campaign is created;
 * a guest's are kept in this browser and sent with the new campaign. Each campaign keeps its own set after.
 */
@Injectable({ providedIn: 'root' })
export class ToolDefaults {
  private readonly auth = inject(AuthService);
  private readonly authApi = inject(AuthApiService);
  private readonly notices = inject(NoticeService);

  /** The account's, once read: null while the user has chosen none; undefined until read. */
  private readonly account = signal<BoardTool[] | null | undefined>(undefined);
  /** This browser's, a guest's. */
  private readonly browser = signal<BoardTool[] | null>(browserTools());
  /** The reading of the account's under way, once. */
  private loading: Promise<void> | null = null;

  constructor() {
    // Signed in, as the server says once it has answered (later than asked, when it could not be asked at first):
    // the account's are read then, so that they become known without waiting for another page.
    effect(() => {
      if (this.auth.signedIn() && this.account() === undefined) {
        untracked(() => void this.load());
      }
    });
  }

  /** Whether they are kept with the account (the user is signed in) rather than in this browser. */
  readonly savedWithAccount = computed(() => this.auth.signedIn());

  /** The tools a new campaign starts with, as they are known now. */
  readonly tools = computed<readonly BoardTool[]>(
    () => (this.savedWithAccount() ? this.account() : this.browser()) ?? FIRST_DEFAULTS,
  );

  /** Whether they are known: once the server has said who the user is, a guest's at once, the account's once read. */
  readonly known = computed(
    () => this.auth.status() !== null && (!this.savedWithAccount() || this.account() !== undefined),
  );

  /**
   * Reads the account's, once, when the user is signed in. An account without any takes this browser's (chosen while
   * a guest), with a notice, and the browser forgets its own, so that a later sign-out starts afresh rather than from
   * old ones; an account that has some keeps them.
   */
  load(): Promise<void> {
    this.loading ??= this.read();
    return this.loading;
  }

  /** Saves the tools new campaigns start with; with the account when signed in, else in this browser. */
  async save(tools: Iterable<BoardTool>): Promise<void> {
    const ordered = inToolOrder(tools);
    await this.auth.load();
    if (!this.savedWithAccount()) {
      writeJson(BROWSER_TOOLS_KEY, ordered);
      this.browser.set(ordered);
      return;
    }
    try {
      const saved = await firstValueFrom(
        this.authApi.saveUserSettings({ newCampaignTools: ordered }),
      );
      this.account.set(saved.newCampaignTools);
    } catch {
      this.notices.error('Your tools for new campaigns could not be saved. Try again.');
    }
  }

  /** Adds a tool to those new campaigns start with (a tool turned on in a campaign, "Also in my new campaigns"). */
  async add(tool: BoardTool): Promise<void> {
    await this.load();
    if (!this.tools().includes(tool)) {
      await this.save([...this.tools(), tool]);
    }
  }

  /** What a guest's new campaign sends: this browser's tools, or nothing (the first defaults) while none are kept. */
  forNewGuestCampaign(): BoardTool[] | undefined {
    return this.browser() ?? undefined;
  }

  private async read(): Promise<void> {
    const status = await this.auth.load();
    if (status === null && this.auth.status() === null) {
      this.loading = null; // who the user is is not known yet: read again once it is
      return;
    }
    if (!this.savedWithAccount()) {
      return;
    }
    try {
      const settings = await firstValueFrom(this.authApi.userSettings());
      const kept = this.browser();
      if (settings.newCampaignTools === null && kept) {
        const saved = await firstValueFrom(
          this.authApi.saveUserSettings({ newCampaignTools: kept }),
        );
        this.account.set(saved.newCampaignTools);
        this.forgetBrowser();
        this.notices.info(MOVED_TO_ACCOUNT);
        return;
      }
      this.account.set(settings.newCampaignTools);
      if (kept) {
        this.forgetBrowser();
      }
    } catch {
      this.loading = null; // asked again next time
    }
  }

  private forgetBrowser(): void {
    remove(BROWSER_TOOLS_KEY);
    this.browser.set(null);
  }
}
