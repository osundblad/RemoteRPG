import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { helpGuide, sectionHref } from './markdown-guide';
import { GUIDE_STYLES, PICTURE_STYLES } from './page-styles';
import { SupportNav } from './support-nav';
// The user guide at the root of the source, built into this page's own chunk, which loads when the page opens.
import usage from '../../../../USAGE.md' with { loader: 'text' };

/** Wide enough for the contents beside the guide; narrower, they fold up above it. */
export const WIDE_HELP = '(min-width: 1000px)';

/** The guide as the page shows it: made once, as the page loads, however often it is opened. */
const GUIDE = helpGuide(usage);

/**
 * The user guide (USAGE.md), for everybody: the top bar's Help opens it in a new tab, so the game stays open. Its
 * contents are a sidebar beside it on a wide window (the section being read marked) and a list to unfold above it on
 * a narrow one. A link to a section scrolls to it and puts it in the address (`#/help#maps`), and such an address
 * opens the page at that section, or scrolls there when the address changes while the page is open.
 */
@Component({
  selector: 'app-help-page',
  imports: [SupportNav],
  template: `
    <div class="layout">
      <nav #nav id="contents" class="contents" aria-label="Contents">
        <p class="unclear">
          Something unclear or missing?
          <a href="#/feedback" aria-label="Tell me what is unclear or missing">Tell me</a>
        </p>
        <details [open]="wide() || contentsOpen()" (toggle)="toggled($event)">
          <summary>Contents</summary>
          <ul class="plain-list">
            @for (entry of guide.outline; track entry.id) {
              <li [class.sub]="entry.level === 3">
                <a
                  [href]="href(entry.id)"
                  [attr.aria-current]="entry.id === current() ? 'location' : null"
                  (click)="follow($event, entry.id)"
                  >{{ entry.label }}</a
                >
                @if (entry.tag) {
                  <span class="tag" [class.admin]="entry.tag === 'admin'">{{ entry.tag }}</span>
                }
              </li>
            }
          </ul>
        </details>
      </nav>
      <main class="page">
        <app-support-nav current="help" />
        <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- it handles clicks on the links in the guide, which are focusable -->
        <article #article class="guide" [innerHTML]="html" (click)="onClick($event)"></article>
        <app-support-nav end />
      </main>
    </div>
  `,
  styles: [
    GUIDE_STYLES,
    PICTURE_STYLES,
    `
      main {
        --page-width: 56rem;
        line-height: 1.5;
        min-width: 0;
      }
      .unclear {
        margin: 0 0 var(--space-md);
        font-size: var(--text-sm);
        color: var(--muted);
      }
      .contents .unclear a {
        text-decoration: underline;
        white-space: nowrap;
      }
      .contents ul {
        margin: var(--space-sm) 0 0;
      }
      .contents li {
        padding: 0.15rem 0;
      }
      .contents li.sub {
        padding-left: var(--space-md);
        font-size: var(--text-sm);
      }
      .contents a {
        color: var(--text);
        text-decoration: none;
      }
      .contents a:hover,
      .contents a[aria-current] {
        color: var(--accent);
      }
      .contents a[aria-current] {
        font-weight: 600;
      }
      .tag {
        margin-left: 0.3em;
        padding: 0 0.35em;
        border: 1px solid currentColor;
        border-radius: var(--radius-sm);
        font-size: 0.7rem;
        font-weight: 600;
        vertical-align: middle;
        color: var(--gold);
      }
      .tag.admin {
        color: var(--accent);
      }
      /* Wide: the contents beside the guide, staying in view and scrolling on their own. */
      @media ${WIDE_HELP} {
        .layout {
          display: grid;
          grid-template-columns: 15rem minmax(0, 56rem);
          justify-content: center;
          gap: var(--space-xl);
        }
        .contents {
          position: sticky;
          top: 0;
          align-self: start;
          max-height: 100vh;
          overflow-y: auto;
          padding: var(--space-2xl) var(--space-sm) var(--space-lg) 0;
        }
        .contents summary {
          display: none;
        }
      }
      /* Narrow: a list to unfold above the guide. */
      @media not ${WIDE_HELP} {
        .contents {
          max-width: 56rem;
          margin: 0 auto;
          padding: var(--space-lg) var(--space-lg) 0;
        }
        .contents details {
          padding: var(--space-sm) var(--space-md);
          border: 1px solid var(--border);
          border-radius: var(--radius);
          background: var(--panel);
        }
        .contents summary {
          cursor: pointer;
          font-weight: 600;
        }
        main {
          padding-top: var(--space-lg);
        }
      }
    `,
  ],
})
export class HelpPage {
  protected readonly guide = GUIDE;
  /** Sanitized by {@link usageHtml}; {@link helpGuide} only adds tags, addresses, boxes and attributes to it. */
  protected readonly html = inject(DomSanitizer).bypassSecurityTrustHtml(this.guide.html);

  private readonly media = typeof matchMedia === 'function' ? matchMedia(WIDE_HELP) : null;
  /** Whether the window is wide enough for the contents beside the guide, where they are always open. */
  protected readonly wide = signal(this.media?.matches ?? true);
  /** Whether the contents are unfolded on a narrow window. */
  protected readonly contentsOpen = signal(false);
  /** The section being read: the last heading to come up to the top of the window. */
  protected readonly current = signal<string | null>(null);

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly nav = viewChild<ElementRef<HTMLElement>>('nav');
  private readonly article = viewChild.required<ElementRef<HTMLElement>>('article');

  protected readonly href = sectionHref;

  constructor() {
    const destroyRef = inject(DestroyRef);
    const changed = (event: MediaQueryListEvent) => this.wide.set(event.matches);
    this.media?.addEventListener('change', changed);
    destroyRef.onDestroy(() => this.media?.removeEventListener('change', changed));

    afterNextRender(() => {
      // An address naming a section (#/help#maps) opens the page there, also one changed while it is open (a link
      // to a section pasted into this tab), which loads nothing anew. One the page made itself is where it is.
      this.route?.fragment.pipe(takeUntilDestroyed(destroyRef)).subscribe((fragment) => {
        if (fragment && fragment !== this.current()) {
          this.scrollTo(fragment);
        }
      });
      this.watchSections(destroyRef);
    });

    // The sidebar keeps the section being read in its middle half, so the sections around it are in sight too,
    // scrolling only itself: one at its very edge would leave those after it (or before it) hidden.
    effect(() => {
      const id = this.current();
      const nav = this.nav()?.nativeElement;
      const entry = id ? nav?.querySelector<HTMLElement>(`a[href="${sectionHref(id)}"]`) : null;
      if (!nav || !entry || !this.wide()) {
        return;
      }
      // Where the entry is in the scrolled list, from where both are on screen: offsetTop would count from the
      // sticky sidebar, and the sidebar's own from the top of the page, as far down as the page is scrolled.
      const top =
        entry.getBoundingClientRect().top - nav.getBoundingClientRect().top + nav.scrollTop;
      const margin = nav.clientHeight / 4;
      if (
        top < nav.scrollTop + margin ||
        top + entry.offsetHeight > nav.scrollTop + nav.clientHeight - margin
      ) {
        nav.scrollTop = top - nav.clientHeight / 2;
      }
    });
  }

  /** The contents were folded or unfolded (by the reader on a narrow window; on a wide one they stay open). */
  protected toggled(event: Event): void {
    if (!this.wide()) {
      this.contentsOpen.set((event.target as HTMLDetailsElement).open);
    }
  }

  /** A section of the contents was picked. */
  protected follow(event: MouseEvent, id: string): void {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) {
      return; // to open it in another tab
    }
    event.preventDefault();
    this.go(id);
  }

  /** A link to a section in the guide scrolls to it instead of changing the app's route. */
  protected onClick(event: MouseEvent): void {
    const href = (event.target as Element | null)?.closest('a')?.getAttribute('href');
    const prefix = sectionHref('');
    if (!href?.startsWith(prefix) || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    event.preventDefault();
    this.go(decodeURIComponent(href.slice(prefix.length)));
  }

  /** Scrolls to the section, puts it in the address and, on a narrow window, folds the contents up again. */
  private go(id: string): void {
    this.scrollTo(id);
    this.contentsOpen.set(false);
    if (this.route) {
      void this.router.navigate([], { relativeTo: this.route, fragment: id, replaceUrl: true });
    }
  }

  /** Scrolls to the section of the guide with the id (an address's fragment, so any text), when there is one. */
  private scrollTo(id: string): void {
    const section = [...this.article().nativeElement.querySelectorAll('[id]')].find(
      (e) => e.id === id,
    );
    if (section) {
      section.scrollIntoView();
      this.current.set(id);
    }
  }

  /**
   * Marks the section whose heading came up to the top fifth of the window as the one being read: the topmost of
   * several at once, as after a jump to a section with a section of its own right under its heading.
   */
  private watchSections(destroyRef: DestroyRef): void {
    if (typeof IntersectionObserver !== 'function') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const reached = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (reached.length) {
          this.current.set(reached[0].target.id);
        }
      },
      { rootMargin: '0px 0px -80% 0px' },
    );
    this.article()
      .nativeElement.querySelectorAll('h2[id], h3[id]')
      .forEach((heading) => observer.observe(heading));
    destroyRef.onDestroy(() => observer.disconnect());
  }
}
