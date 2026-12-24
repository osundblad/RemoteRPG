import {
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { BoardSocketService } from '../core/board-socket.service';
import { NoticeMarkdownPipe, noticeWords } from '../core/markdown.pipe';
import { SiteNotice } from '../core/models';
import { SiteNotices } from '../core/site-notices';
import { noticeLevel } from '../site-notices/notice-levels';
import { Icon } from '../ui/icon';

/**
 * What the admins tell everybody that may stop or disturb the game (a restart, say), last in the row at the top of the
 * board, so that nothing above it moves when one comes: two lines of each, the rest behind More, and × to close it,
 * which this browser remembers (see SiteNotices). None takes the focus, or a key of the board's.
 */
@Component({
  selector: 'app-board-site-notices',
  imports: [Icon, NoticeMarkdownPipe],
  template: `
    @for (notice of siteNotices.onBoard(); track notice.id) {
      <div class="board-notice floating site-notice {{ notice.level.toLowerCase() }}">
        <app-icon [name]="level(notice).icon" [size]="18" />
        <span class="sr-only">{{ level(notice).label }}:</span>
        <div
          #words
          class="md"
          [class.short]="!open().has(notice.id)"
          [attr.data-id]="notice.id"
          [innerHTML]="notice.text | noticeMarkdown"
        ></div>
        @if (long().has(notice.id)) {
          <button
            type="button"
            class="link more"
            [attr.aria-expanded]="open().has(notice.id)"
            (click)="toggle(notice)"
          >
            {{ open().has(notice.id) ? 'Less' : 'More' }}
          </button>
        }
        <button
          type="button"
          class="small close"
          aria-label="Close the notice"
          title="Close"
          (click)="close(notice, $event)"
        >
          <app-icon name="close" [size]="14" />
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .site-notice {
      align-items: flex-start;
      box-sizing: border-box;
      max-width: min(36rem, 100%);
      white-space: normal;
      font-size: var(--text-sm);
    }
    .warning {
      background: var(--warning-bg);
      border-color: var(--warning);
    }
    .critical {
      background: var(--error-bg);
      border-color: var(--error);
    }
    .site-notice > app-icon {
      flex: none;
      color: var(--warning);
    }
    .critical > app-icon {
      color: var(--error);
    }
    .md {
      flex: 1;
      min-width: 0;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    .md.short {
      max-height: 2.8em;
      overflow: hidden;
    }
    /* All of a long notice, without covering the board: the rest scrolls. */
    .md:not(.short) {
      max-height: 40vh;
      overflow-y: auto;
    }
    /* The Markdown is inserted as HTML, which component styles do not reach unless they pierce into it. */
    .md ::ng-deep :is(p, ul, ol) {
      margin: 0;
    }
    .md ::ng-deep a {
      color: var(--accent-text);
    }
    .md ::ng-deep a.cut {
      color: inherit;
      text-decoration: none;
      pointer-events: none;
    }
    .more,
    .close {
      flex: none;
    }
    .close {
      display: inline-flex;
      padding: var(--space-2xs);
    }
  `,
})
export class BoardSiteNotices {
  protected readonly siteNotices = inject(SiteNotices);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly words = viewChildren<ElementRef<HTMLElement>>('words');

  /** The notices shown whole, by id. */
  protected readonly open = signal<ReadonlySet<string>>(new Set());
  /** The notices with more than their two lines. */
  protected readonly long = signal<ReadonlySet<string>>(new Set());
  /** Counts the times the words of a notice changed size, which may break their lines elsewhere. */
  private readonly resized = signal(0);

  constructor() {
    // Where the browser can tell (jsdom cannot)
    const sizes =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => this.resized.update((times) => times + 1));
    inject(DestroyRef).onDestroy(() => sizes?.disconnect());
    effect(() => {
      sizes?.disconnect();
      this.words().forEach(({ nativeElement }) => sizes?.observe(nativeElement));
    });
    afterRenderEffect(() => {
      this.siteNotices.onBoard();
      this.resized();
      const open = this.open();
      // Measured again once a More is there, which leaves less room for the words
      const long = new Set(this.long());
      this.words().forEach(({ nativeElement: element }) => {
        const id = element.dataset['id']!;
        if (open.has(id)) {
          setLinks(element, Infinity);
          return;
        }
        const cut = element.scrollHeight > element.clientHeight + 1;
        setLinks(element, cut ? element.getBoundingClientRect().bottom : Infinity);
        if (cut) {
          long.add(id);
        } else {
          long.delete(id);
        }
      });
      if ([...long].join() !== [...untracked(this.long)].join()) {
        this.long.set(long);
      }
    });
  }

  protected toggle(notice: SiteNotice): void {
    this.open.update((open) => {
      const now = new Set(open);
      if (!now.delete(notice.id)) {
        now.add(notice.id);
      }
      return now;
    });
  }

  /** Closes the notice; pressed by the keyboard, the focus goes on to the next one's × rather than nowhere. */
  protected close(notice: SiteNotice, event: MouseEvent): void {
    const closers = [...this.host.nativeElement.querySelectorAll<HTMLElement>('.close')];
    const at = closers.indexOf(event.currentTarget as HTMLElement);
    if (event.detail === 0) {
      (closers[at + 1] ?? closers[at - 1])?.focus();
    }
    this.siteNotices.close(notice);
  }

  protected readonly level = (notice: SiteNotice) => noticeLevel(notice.level);
}

/**
 * Makes plain words of the links cut at {@code bottom}, out of the Tab order too: those that start below it, and those
 * whose host (see noticeHtml) ends below it, since where a link leads is seen before it can be opened.
 */
function setLinks(element: HTMLElement, bottom: number): void {
  element.querySelectorAll('a').forEach((link) => {
    const next = link.nextElementSibling;
    const cut =
      link.getBoundingClientRect().top >= bottom ||
      (next?.tagName === 'BDI' && next.getBoundingClientRect().bottom > bottom + 1);
    link.classList.toggle('cut', cut);
    if (cut) {
      link.tabIndex = -1;
    } else {
      link.removeAttribute('tabindex');
    }
  });
}

/**
 * Keeps the notices up to date while the board is open, also as soon as its connection comes back (after the restart a
 * notice told of, say), and reads out those for the board politely, in a place that is always there: the row itself
 * comes and goes.
 */
@Component({
  selector: 'app-board-site-notice-announcer',
  template: `
    @for (notice of siteNotices.onBoard(); track notice.id) {
      <p>{{ words(notice) }}</p>
    }
  `,
  host: { class: 'sr-only', role: 'status', 'aria-atomic': 'false' },
})
export class BoardSiteNoticeAnnouncer {
  protected readonly siteNotices = inject(SiteNotices);
  private readonly socket = inject(BoardSocketService);
  private readonly connected = computed(() => this.socket.state() === 'connected');

  constructor() {
    this.siteNotices.watch();
    effect(() => {
      if (this.connected()) {
        untracked(() => void this.siteNotices.check());
      }
    });
  }

  protected words(notice: SiteNotice): string {
    return `${noticeLevel(notice.level).label}: ${noticeWords(notice.text)}`;
  }
}
