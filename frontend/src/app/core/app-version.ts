import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injectable,
  Injector,
  signal,
  untracked,
} from '@angular/core';
import { GuardsCheckEnd, NavigationError, NavigationStart, Router } from '@angular/router';
import { NoticeService } from '../ui/notices';
import { LimitsService } from './limits';
import { AppVersion } from './models';
import { pathOf } from './path-of';
import { UnsavedWork } from '../ui/unsaved-work';
import { BoardSocketService } from './board-socket.service';

/** How often an open page asks whether a new version is out, while it is in sight. */
export const VERSION_CHECK_EVERY_MS = 15 * 60_000;
/** The least time between two checks that nothing forces (each page opened asks, the tab back in sight does not wait). */
export const VERSION_CHECK_GAP_MS = 60_000;
/** How long a board tab must have been out of sight to load a new version by itself when it comes back. */
export const BOARD_AWAY_RELOAD_MS = 60 * 60_000;
/** What the notice of a new version says; it offers Reload. */
export const NEW_VERSION_TEXT =
  'A new version of RemoteRPG is ready. Reload when it suits you; your game is kept.';
/** What Reload says instead of reloading while a page has drafts that are not saved. */
export const SAVE_FIRST_TEXT = 'Save or revert your changes first, then reload.';
/** Where the tab notes the page it loaded again after a page's code failed to load, so it does so only once. */
const CHUNK_RELOAD_KEY = 'rrpg.chunkReload';

/** The build's main script and styles, as the production build names them: with a hash of their content. */
const HASHED = /(?:^|\/)((?:main|styles)-[A-Za-z0-9_-]{8}\.(?:js|css))$/;

/**
 * Which build a page is of: its hashed main script and styles, e.g. "main-U7V6TMID.js styles-7TPPFDOW.css"; empty
 * when it names none (the dev server's page, or an error page while the server restarts).
 */
export function buildOf(page: Document): string {
  return [...page.querySelectorAll('script[src], link[href]')]
    .map(
      (element) =>
        (element.getAttribute('src') ?? element.getAttribute('href') ?? '').match(HASHED)?.[1],
    )
    .filter((name): name is string => !!name)
    .sort()
    .join(' ');
}

/** Whether the focus is where something is typed, so that a notice would come in the middle of it. */
export function isTyping(element: Element | null): boolean {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
    return true;
  }
  if (element instanceof HTMLInputElement) {
    return ![
      'button',
      'checkbox',
      'radio',
      'range',
      'color',
      'file',
      'submit',
      'reset',
      'image',
    ].includes(element.type);
  }
  return element instanceof HTMLElement && element.isContentEditable === true;
}

/** Whether a page's code failed to load: what each browser says when a dynamic import's file is not there. */
export function isCodeMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    /dynamically imported module|Importing a module script failed/i.test(error.message)
  );
}

/** How many characters of a commit the version line shows, as git's short form does. */
const SHORT_COMMIT = 8;

/**
 * The line that ends an approved user's account menu on the home page, e.g. "Version 2026-12-15 · c570d8df", and its
 * title, "Built 2026-12-15 05:41 UTC from commit c570d8df". The date and time are UTC's, as the deploy tags' are
 * (deployed-20261215-054335), so both say the same day wherever the browser is. "Version" comes first, so the commit is
 * not taken for an invitation code.
 */
export function versionLine(version: AppVersion): { text: string; title: string } {
  const built = new Date(version.builtAt).toISOString();
  const day = built.slice(0, 10);
  const time = built.slice(11, 16);
  const sha = version.commit?.replace(/-dirty$/, '');
  const commit = sha ? sha.slice(0, SHORT_COMMIT) + (sha === version.commit ? '' : '-dirty') : null;
  return {
    text: commit ? `Version ${day} · ${commit}` : `Version ${day}`,
    title: `Built ${day} ${time} UTC` + (commit ? ` from commit ${commit}` : ''),
  };
}

/** Loads the page again, at the app's route given or where it is. */
@Injectable({ providedIn: 'root' })
export class PageLoad {
  reload(route?: string): void {
    if (route !== undefined) {
      location.hash = route;
    }
    location.reload();
  }
}

/**
 * Tells an open page that a new version of the app is out, and brings it in where that loses nothing. A deploy
 * replaces the app's code, but a page keeps running what it loaded, and the code of pages it has not opened yet is no
 * longer there to load. So it asks the server's page which build it names: when the board reconnects (a deploy
 * restarts the server), when a page is opened, when the tab comes back in sight, and every
 * {@link VERSION_CHECK_EVERY_MS} while it is in sight. A build it cannot tell (an error page, a script that does not
 * answer yet) is no news; the build it runs again (a deploy taken back) withdraws the news.
 *
 * The server's limits are asked for at the same times (see {@link LimitsService}).
 *
 * Once a new version is out, the headers offer Reload and a notice says so, once per version (after the typing, if
 * any). Opening another page loads the new version with it, as does a page whose code failed to load; a page other
 * than the board loads it by itself when it comes back in sight, and the board only after an hour out of sight, both
 * only with nothing unsaved and nothing open that would be lost (pictures added to the token maker). Reload saves first
 * what waits to save by itself, and refuses while drafts are unsaved.
 */
@Injectable({ providedIn: 'root' })
export class AppVersionService {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);
  private readonly unsaved = inject(UnsavedWork);
  private readonly socket = inject(BoardSocketService);
  private readonly limits = inject(LimitsService);
  private readonly page = inject(PageLoad);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  /** The build this page runs; empty on the dev server, which never asks. */
  private readonly running = buildOf(this.document);
  /** The newer build the server's page names, if any. */
  private readonly newer = signal<string | null>(null);
  /** Whether a newer version of the app is out than this page runs. */
  readonly available = computed(() => this.newer() !== null);

  private started = false;
  private checking = false;
  private lastCheck = -Infinity;
  private hiddenSince: number | null = null;
  private announced: string | null = null;
  private noticeId: number | null = null;
  private reloading = false;

  /** Starts watching; the app's root component calls it once. */
  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    const navigation = this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        void this.check();
      } else if (
        event instanceof GuardsCheckEnd &&
        event.shouldActivate &&
        this.newer() !== null &&
        pathOf(event.urlAfterRedirects) !== pathOf(this.router.url)
      ) {
        // Another page, its guards passed (they ask about unsaved drafts): it comes with the new version
        void this.load(event.urlAfterRedirects);
      } else if (event instanceof NavigationError && isCodeMissing(event.error)) {
        this.loadMissingCode(event.url);
      }
    });
    const visibility = () => this.visibilityChanged();
    this.document.addEventListener('visibilitychange', visibility);
    const every = setInterval(() => {
      if (this.document.visibilityState === 'visible') {
        void this.check();
      }
    }, VERSION_CHECK_EVERY_MS);
    this.destroyRef.onDestroy(() => {
      navigation.unsubscribe();
      this.document.removeEventListener('visibilitychange', visibility);
      clearInterval(every);
    });
    this.followReconnects();
    effect(
      () => {
        const build = this.newer();
        untracked(() => (build ? this.announce(build) : this.withdraw()));
      },
      { injector: this.injector },
    );
  }

  /**
   * Asks the server's page which build it names, unless asked less than {@link VERSION_CHECK_GAP_MS} ago (forced:
   * anyway), or already asking.
   */
  async check(force = false): Promise<void> {
    const now = Date.now();
    if (!this.running || this.checking || (!force && now - this.lastCheck < VERSION_CHECK_GAP_MS)) {
      return;
    }
    this.checking = true;
    this.lastCheck = now;
    void this.limits.refresh(); // a limit raised meanwhile would otherwise hold until the page is loaded again
    try {
      const build = await this.servedBuild();
      if (build !== null) {
        this.newer.set(build === this.running ? null : build);
      }
    } finally {
      this.checking = false;
    }
  }

  /** Reload, as the headers and the notice offer it: refused while drafts are unsaved, as the notice then says. */
  async reload(): Promise<void> {
    if (this.unsaved.anyDraft()) {
      this.notices.warning(SAVE_FIRST_TEXT);
      return;
    }
    await this.load();
  }

  /** The build the server's page names, or null when it cannot tell (no page, no build in it, or no script yet). */
  private async servedBuild(): Promise<string | null> {
    try {
      const response = await fetch('index.html', { cache: 'no-store' });
      if (!response.ok) {
        return null;
      }
      const build = buildOf(new DOMParser().parseFromString(await response.text(), 'text/html'));
      if (!build || build === this.running) {
        return build || null;
      }
      // Announced only once its script is there, not in the middle of a deploy
      const main = build.split(' ').find((name) => name.startsWith('main-'));
      const script = main ? await fetch(main, { method: 'HEAD', cache: 'no-store' }) : null;
      return script?.ok ? build : null;
    } catch {
      return null;
    }
  }

  /** Saves what waits to save by itself, then loads the page again (at the route given). */
  private async load(route?: string): Promise<void> {
    if (this.reloading) {
      return;
    }
    this.reloading = true;
    await this.unsaved.saveAll();
    this.page.reload(route);
  }

  /** A page's code is no longer there (a deploy replaced it): loads that page anew, once, so a broken one cannot loop. */
  private loadMissingCode(route: string): void {
    const now = Date.now();
    try {
      const last = JSON.parse(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 'null') as {
        route: string;
        at: number;
      } | null;
      if (last && last.route === route && now - last.at < VERSION_CHECK_GAP_MS) {
        return;
      }
      sessionStorage.setItem(CHUNK_RELOAD_KEY, JSON.stringify({ route, at: now }));
    } catch {
      // Without session storage it may load again each time; still better than a click that does nothing
    }
    void this.load(route);
  }

  private visibilityChanged(): void {
    if (this.document.visibilityState === 'hidden') {
      this.hiddenSince = Date.now();
      return;
    }
    const awayFor = this.hiddenSince === null ? 0 : Date.now() - this.hiddenSince;
    this.hiddenSince = null;
    void this.check(true).then(() => this.loadIfUnnoticed(awayFor));
  }

  /**
   * Back in sight with a new version out: a page other than the board loads it at once, before anything is done on it;
   * the board only after {@link BOARD_AWAY_RELOAD_MS} away (a tab left open since the last game). Only with nothing
   * unsaved, nothing open that would be lost, and nothing being typed.
   */
  private loadIfUnnoticed(awayFor: number): void {
    if (
      this.newer() === null ||
      this.unsaved.anyDraft() ||
      this.unsaved.anyOpen() ||
      isTyping(this.document.activeElement)
    ) {
      return;
    }
    if (pathOf(this.router.url) === '/board' && awayFor < BOARD_AWAY_RELOAD_MS) {
      return;
    }
    void this.load();
  }

  /** Asks again whenever the board's connection comes back after it was lost: a deploy restarts the server. */
  private followReconnects(): void {
    let connectedBefore = false;
    let lost = false;
    effect(
      () => {
        const state = this.socket.state();
        untracked(() => {
          if (state === 'connected') {
            if (lost) {
              void this.check(true);
            }
            connectedBefore = true;
            lost = false;
          } else if (state === 'connecting') {
            lost = connectedBefore;
          } else {
            connectedBefore = false;
            lost = false;
          }
        });
      },
      { injector: this.injector },
    );
  }

  /** The notice of a new version, once per version, after the typing if something is being typed. */
  private announce(build: string): void {
    if (this.newer() !== build || this.announced === build) {
      return;
    }
    if (isTyping(this.document.activeElement)) {
      this.document.addEventListener('focusout', () => setTimeout(() => this.announce(build)), {
        once: true,
      });
      return;
    }
    if (this.noticeId !== null) {
      this.notices.dismiss(this.noticeId);
    }
    this.announced = build;
    this.noticeId = this.notices.info(NEW_VERSION_TEXT, {
      label: 'Reload',
      run: () => void this.reload(),
    });
  }

  /** The build this page runs is served again: the news is taken back. */
  private withdraw(): void {
    if (this.noticeId !== null) {
      this.notices.dismiss(this.noticeId);
    }
    this.noticeId = null;
    this.announced = null;
  }
}
