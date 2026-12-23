import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { NoticeLevel, SiteNotice } from './models';
import { readJson, write } from './storage';

/** How often an open home page or board asks for the notices, while it is in sight. */
export const NOTICES_CHECK_EVERY_MS = 60_000;
/** How long nothing must have been pressed for a change to be shown, so that nothing moves under a click. */
export const QUIET_MS = 1000;
/** The longest a change waits for such a moment. */
export const LONGEST_WAIT_MS = 10_000;
/** How often a waiting change looks whether the moment has come. */
const LOOK_AGAIN_MS = 250;

/** Where the browser keeps the notices closed on the board. */
export const CLOSED_NOTICES_KEY = 'rrpg.closedNotices';
/** How many of those it remembers, the last ones closed. */
const CLOSED_KEPT = 20;

/** The levels from the most severe. */
const LEVELS: readonly NoticeLevel[] = ['CRITICAL', 'WARNING', 'INFO'];

function isNotice(value: unknown): value is SiteNotice {
  const notice = value as Partial<SiteNotice> | null;
  return (
    typeof notice === 'object' &&
    typeof notice?.id === 'string' &&
    typeof notice.text === 'string' &&
    LEVELS.includes(notice.level as NoticeLevel)
  );
}

function areNotices(value: unknown): value is SiteNotice[] {
  return Array.isArray(value) && value.every(isNotice);
}

/** Whether the notice was closed as it reads now: not when its text changed or its level was raised since. */
function isClosed(notice: SiteNotice, closed: readonly SiteNotice[]): boolean {
  return closed.some(
    (c) =>
      c.id === notice.id &&
      c.text === notice.text &&
      LEVELS.indexOf(c.level) <= LEVELS.indexOf(notice.level),
  );
}

/**
 * The notices the admins put up for everybody (see SiteNotices on the server). A page that shows them calls
 * {@link watch}: they are then asked for at once, every {@link NOTICES_CHECK_EVERY_MS} while the tab is in sight, and
 * when it comes back in sight. A server that does not answer changes nothing, so what is said of a restart stays
 * during it. What changes while the page is in use is shown once nothing has been pressed for a moment, so that what
 * moves for it does not move under a click.
 *
 * They are asked for without the browser's cookies: the same for everybody, and a tab left open does not keep its
 * sign-in alive by asking.
 */
@Injectable({ providedIn: 'root' })
export class SiteNotices {
  private readonly document = inject(DOCUMENT);

  private readonly shown = signal<readonly SiteNotice[]>([]);
  /** The notices up, in the order they are shown: the most severe first. */
  readonly notices = this.shown.asReadonly();
  private readonly closed = signal<readonly SiteNotice[]>(
    readJson(CLOSED_NOTICES_KEY, areNotices, []),
  );
  /** Those for the board: what may stop or disturb a game, not the news, but for those closed there. */
  readonly onBoard = computed(() =>
    this.shown().filter((n) => n.level !== 'INFO' && !isClosed(n, this.closed())),
  );

  /** How many pages watch (while one replaces another, both may). */
  private watchers = 0;
  private stopWatching: (() => void) | null = null;
  private checking = false;
  /** What was last answered, waiting for a quiet moment; null when nothing waits. */
  private waiting: { notices: readonly SiteNotice[]; since: number } | null = null;
  private lookAgain: ReturnType<typeof setTimeout> | null = null;
  private pressed = false;
  private lastPress = -Infinity;

  /** Keeps the notices up to date until the component or service whose injection context this is called in goes. */
  watch(): void {
    inject(DestroyRef).onDestroy(() => {
      if (--this.watchers === 0) {
        this.stopWatching?.();
        this.stopWatching = null;
      }
    });
    if (++this.watchers === 1) {
      this.stopWatching = this.start();
    }
    void this.check(true);
  }

  /** Asks for the notices; {@code atOnce} shows them without waiting for a quiet moment. */
  async check(atOnce = false): Promise<void> {
    if (this.checking) {
      return;
    }
    this.checking = true;
    try {
      const notices = await this.ask();
      if (notices) {
        this.waiting = { notices, since: atOnce ? -Infinity : Date.now() };
        this.showWhenQuiet();
      }
    } finally {
      this.checking = false;
    }
  }

  /** Closes a notice on the board, for this browser, until its text changes or its level is raised. */
  close(notice: SiteNotice): void {
    const others = this.closed().filter((c) => c.id !== notice.id);
    this.closed.set([...others, notice].slice(-CLOSED_KEPT));
    write(CLOSED_NOTICES_KEY, JSON.stringify(this.closed()));
  }

  private async ask(): Promise<SiteNotice[] | null> {
    try {
      const response = await fetch('/api/notices', { cache: 'no-store', credentials: 'omit' });
      const notices: unknown = response.ok ? await response.json() : null;
      return areNotices(notices) ? notices : null;
    } catch {
      return null;
    }
  }

  private start(): () => void {
    const press = () => {
      this.pressed = true;
      this.lastPress = Date.now();
    };
    const release = () => {
      this.pressed = false;
      this.lastPress = Date.now();
    };
    const key = () => (this.lastPress = Date.now());
    const visibility = () => {
      if (this.document.visibilityState === 'visible') {
        void this.check(true);
      }
    };
    const every = setInterval(() => {
      if (this.document.visibilityState === 'visible') {
        void this.check();
      }
    }, NOTICES_CHECK_EVERY_MS);
    const listeners: [string, () => void][] = [
      ['pointerdown', press],
      ['pointerup', release],
      ['pointercancel', release],
      ['keydown', key],
      ['visibilitychange', visibility],
    ];
    listeners.forEach(([event, run]) => this.document.addEventListener(event, run, true));
    return () => {
      clearInterval(every);
      this.stopLooking();
      this.pressed = false;
      listeners.forEach(([event, run]) => this.document.removeEventListener(event, run, true));
    };
  }

  /** Shows what waits, if anything, now or once nothing is being pressed, and at the latest when it waited long. */
  private showWhenQuiet(): void {
    this.stopLooking();
    const waiting = this.waiting;
    if (!waiting) {
      return;
    }
    if (JSON.stringify(waiting.notices) === JSON.stringify(this.shown())) {
      this.waiting = null;
      return;
    }
    const now = Date.now();
    const quiet = !this.pressed && now - this.lastPress >= QUIET_MS;
    if (quiet || now - waiting.since >= LONGEST_WAIT_MS) {
      this.waiting = null;
      this.shown.set(waiting.notices);
      return;
    }
    this.lookAgain = setTimeout(() => this.showWhenQuiet(), LOOK_AGAIN_MS);
  }

  private stopLooking(): void {
    if (this.lookAgain !== null) {
      clearTimeout(this.lookAgain);
      this.lookAgain = null;
    }
  }
}
