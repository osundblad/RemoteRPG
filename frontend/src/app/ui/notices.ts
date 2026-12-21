import { Component, computed, DestroyRef, inject, Injectable, input, signal } from '@angular/core';
import {
  NOTICE_ACTION_MS,
  NOTICE_ERROR_MS,
  NOTICE_FADE_MS,
  NOTICE_SHOWN_MS,
} from '../core/notice-time';
import { Icon } from './icon';
import { IconName } from './icons';

/** What a notice tells: that something worked, other news, that it went only partly as asked, or that it failed. */
export type NoticeKind = 'success' | 'info' | 'warning' | 'error';

/** The one button a notice may have, which answers it (Undo, Show). Pressing it also takes the notice away. */
export interface NoticeAction {
  readonly label: string;
  readonly run: () => void;
}

/** A notice being shown. */
export interface Notice {
  readonly id: number;
  readonly kind: NoticeKind;
  readonly text: string;
  readonly action: NoticeAction | null;
  /** In the last part of its time: fading away. */
  readonly fading: boolean;
}

/**
 * The part of the window the notices are centered in, in pixels from the window's edges: set by a page whose sides are
 * covered, as the board's are by its panels. Without one they are centered near the top of the window.
 */
export interface NoticeArea {
  readonly top: number;
  readonly left: number;
  readonly right: number;
}

/** At most this many notices at once: one more pushes out the oldest. */
export const MAX_NOTICES = 3;

/** How long a notice stays: one with a button longest, then an error or a warning, then the rest. */
function timeOf(notice: Notice): number {
  if (notice.action) {
    return NOTICE_ACTION_MS;
  }
  return notice.kind === 'error' || notice.kind === 'warning' ? NOTICE_ERROR_MS : NOTICE_SHOWN_MS;
}

/**
 * The app's one way of telling what was just done ("Deleted 5 pictures.", "Could not upload the map."), wherever it is
 * done: a card at the top of the view for a few seconds ({@link NoticeHost} shows them). A message about a field stays
 * by the field, and a state (Saved, a table's warnings) where it is; something that must be dealt with stays on the page
 * it is about until it is. The newest notice goes below the others, so nothing moves when one comes; the same notice
 * again restarts its time rather than showing twice. While the pointer or the focus is on one, none goes; their time
 * starts anew when it leaves. Notices outlive the page they were raised on, so one raised just before leaving it is
 * still seen.
 */
@Injectable({ providedIn: 'root' })
export class NoticeService {
  private readonly shown = signal<readonly Notice[]>([]);
  /** The notices shown, oldest first. */
  readonly notices = this.shown.asReadonly();
  private readonly placed = signal<NoticeArea | null>(null);
  /** Where the notices are centered, or null for near the top of the window. */
  readonly area = this.placed.asReadonly();

  private readonly timers = new Map<number, ReturnType<typeof setTimeout>[]>();
  /** How many cards have the pointer or the focus; none times out while any has. */
  private holders = 0;
  private lastId = 0;

  /** Tells that something worked. Returns the notice's id, for {@link dismiss}. */
  success(text: string): number {
    return this.show('success', text);
  }

  /** Tells other news, with a button that answers it if given (Undo, Show). */
  info(text: string, action?: NoticeAction): number {
    return this.show('info', text, action);
  }

  /** Tells that something went only partly as asked ("2 were kept"). */
  warning(text: string): number {
    return this.show('warning', text);
  }

  /** Tells that something failed or was refused. */
  error(text: string): number {
    return this.show('error', text);
  }

  /** Shows a notice of the kind; the same one again (kind and text) gets its full time anew, and the button given. */
  show(kind: NoticeKind, text: string, action: NoticeAction | null = null): number {
    const same = this.shown().find((n) => n.kind === kind && n.text === text);
    if (same) {
      this.replace({ ...same, action, fading: false });
      this.start(same.id);
      return same.id;
    }
    const notice: Notice = { id: ++this.lastId, kind, text, action, fading: false };
    const all = [...this.shown(), notice];
    const pushedOut = all.slice(0, Math.max(0, all.length - MAX_NOTICES));
    pushedOut.forEach((old) => this.stop(old.id));
    this.shown.set(all.slice(pushedOut.length));
    this.start(notice.id);
    return notice.id;
  }

  /** Takes the notice away, if it is still shown. */
  dismiss(id: number): void {
    this.stop(id);
    this.shown.update((all) => all.filter((n) => n.id !== id));
  }

  /** Takes every notice away. */
  clear(): void {
    this.shown().forEach((n) => this.stop(n.id));
    this.shown.set([]);
  }

  /** Presses the notice's button: the notice goes, and its action runs. */
  act(id: number): void {
    const notice = this.shown().find((n) => n.id === id);
    this.dismiss(id);
    notice?.action?.run();
  }

  /** The pointer or the focus came onto a notice: none goes, and none fades, until each such {@link release}s. */
  hold(): void {
    this.holders++;
    this.shown().forEach((n) => {
      this.stop(n.id);
      if (n.fading) {
        this.replace({ ...n, fading: false });
      }
    });
  }

  /** The pointer or the focus left a notice: once none holds them, each gets its full time anew. */
  release(): void {
    this.holders = Math.max(0, this.holders - 1);
    if (this.holders === 0) {
      this.shown().forEach((n) => this.start(n.id));
    }
  }

  /** Centers the notices in this part of the window, or near the top of it again (null). */
  setArea(area: NoticeArea | null): void {
    this.placed.set(area);
  }

  private start(id: number): void {
    this.stop(id);
    const notice = this.shown().find((n) => n.id === id);
    if (!notice || this.holders > 0) {
      return;
    }
    const time = timeOf(notice);
    this.timers.set(id, [
      setTimeout(() => {
        const now = this.shown().find((n) => n.id === id);
        if (now) {
          this.replace({ ...now, fading: true });
        }
      }, time - NOTICE_FADE_MS),
      setTimeout(() => this.dismiss(id), time),
    ]);
  }

  private stop(id: number): void {
    this.timers.get(id)?.forEach((timer) => clearTimeout(timer));
    this.timers.delete(id);
  }

  private replace(notice: Notice): void {
    this.shown.update((all) => all.map((n) => (n.id === notice.id ? notice : n)));
  }
}

const ICON_OF: Record<NoticeKind, IconName> = {
  success: 'check',
  info: 'info',
  warning: 'warning',
  error: 'failed',
};

/**
 * One notice: its kind's icon (so the kind is not told by color alone), its words, its button, and × for an error, a
 * warning or one with a button. It takes the pointer and the focus (the space around it does not) and holds every
 * notice while it has either, letting go when it goes, which tells no mouseleave (its button or × pressed, pushed out
 * by a newer notice, dropped by the page that showed it).
 */
@Component({
  selector: 'app-notice-card',
  imports: [Icon],
  template: `
    @let shown = notice();
    <app-icon class="kind" [name]="icon()" [size]="16" />
    <span class="text">{{ shown.text }}</span>
    @if (shown.action; as action) {
      <button type="button" class="small" (click)="act()">{{ action.label }}</button>
    }
    @if (closable()) {
      <button
        type="button"
        class="small close"
        aria-label="Dismiss"
        title="Dismiss"
        (click)="dismiss()"
      >
        <app-icon name="close" [size]="14" />
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      max-width: min(40rem, calc(100% - 2 * var(--space-md)));
      padding: var(--space-sm) var(--space-md);
      font-size: var(--text-sm);
      background: var(--panel);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      box-shadow: var(--shadow-dialog);
      pointer-events: auto;
      animation: notice-in 150ms ease-out;
    }
    :host(.success) {
      background: var(--success-bg);
    }
    :host(.warning) {
      background: var(--warning-bg);
      border-color: var(--warning);
    }
    :host(.error) {
      background: var(--error-bg);
      border-color: var(--error);
    }
    .kind {
      flex: none;
      color: var(--accent-text);
    }
    :host(.success) .kind {
      color: var(--success);
    }
    :host(.warning) .kind {
      color: var(--warning);
    }
    :host(.error) .kind {
      color: var(--error);
    }
    .text {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .close {
      display: inline-flex;
      padding: var(--space-2xs);
    }
    @keyframes notice-in {
      from {
        opacity: 0;
      }
    }
  `,
  host: {
    '[class]': 'notice().kind',
    '[class.fading-away]': 'notice().fading',
    '(mouseenter)': 'pointer(true)',
    '(mouseleave)': 'pointer(false)',
    '(focusin)': 'focus(true)',
    '(focusout)': 'focus(false)',
  },
})
export class NoticeCard {
  protected readonly notices = inject(NoticeService);
  readonly notice = input.required<Notice>();
  protected readonly icon = computed(() => ICON_OF[this.notice().kind]);
  protected readonly closable = computed(
    () =>
      this.notice().kind === 'error' || this.notice().kind === 'warning' || !!this.notice().action,
  );

  private pointerOn = false;
  private focusOn = false;
  private holding = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.holdWhile(false));
  }

  /** The pointer came onto the card or left it. */
  protected pointer(on: boolean): void {
    this.pointerOn = on;
    this.holdWhile(this.pointerOn || this.focusOn);
  }

  /** The focus came into the card or left it. */
  protected focus(on: boolean): void {
    this.focusOn = on;
    this.holdWhile(this.pointerOn || this.focusOn);
  }

  protected act(): void {
    this.notices.act(this.notice().id);
  }

  protected dismiss(): void {
    this.notices.dismiss(this.notice().id);
  }

  private holdWhile(on: boolean): void {
    if (on === this.holding) {
      return;
    }
    this.holding = on;
    if (on) {
      this.notices.hold();
    } else {
      this.notices.release();
    }
  }
}

/**
 * Shows the {@link NoticeService}'s notices; placed once, in the app's root. The cards stand in one column in the order
 * they came, the newest at the bottom, whatever their kind, so that nothing moves when one comes. A screen reader is
 * told their words through two live regions that are always there, empty when nothing is told: one for the news
 * (status), one for what failed (alert); it finds the cards themselves, with their buttons, in the column. The column
 * lets clicks through but on the cards. What the root puts inside it (the safety cards) stands at the top of the
 * column.
 */
@Component({
  selector: 'app-notice-host',
  imports: [NoticeCard],
  template: `
    <div class="stack">
      <ng-content />
      @for (notice of notices.notices(); track notice.id) {
        <app-notice-card [notice]="notice" />
      }
    </div>
    <div class="sr-only" role="status">
      @for (notice of news(); track notice.id) {
        <p>{{ notice.text }}</p>
      }
    </div>
    <div class="sr-only" role="alert">
      @for (notice of failures(); track notice.id) {
        <p>{{ notice.text }}</p>
      }
    </div>
  `,
  styles: `
    :host {
      position: fixed;
      top: 4rem;
      left: 0;
      right: 0;
      z-index: var(--z-window);
      pointer-events: none;
    }
    .stack {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-sm);
    }
  `,
  host: {
    '[style.top.px]': 'notices.area()?.top',
    '[style.left.px]': 'notices.area()?.left',
    '[style.right.px]': 'notices.area()?.right',
  },
})
export class NoticeHost {
  protected readonly notices = inject(NoticeService);
  protected readonly news = computed(() =>
    this.notices.notices().filter((n) => n.kind !== 'error'),
  );
  protected readonly failures = computed(() =>
    this.notices.notices().filter((n) => n.kind === 'error'),
  );
}
