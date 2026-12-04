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
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { MARKDOWN_SANITIZE } from '../core/markdown.pipe';
import { GUIDE_STYLES } from './page-styles';
// The user guide at the root of the source, built into this page's own chunk, which loads when the page opens.
import usage from '../../../../USAGE.md' with { loader: 'text' };

/**
 * The id a heading gets, as GitHub makes them, so the guide's own links (`#random-tables-gm`) find their sections:
 * lower case, without punctuation, with a hyphen for each space.
 */
export function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/**
 * The guide (or the terms of use) as HTML: sanitised as any Markdown is, its headings given ids for the links between
 * sections, links to other files of the source (which the app does not serve) left as plain text, links to other
 * sites opened in a new tab, and email links kept as they are.
 */
export function usageHtml(markdown: string): string {
  const html = marked.parse(markdown, { async: false, gfm: true }) as string;
  const clean = DOMPurify.sanitize(html, { ...MARKDOWN_SANITIZE, RETURN_TRUSTED_TYPE: false });
  const doc = document.createElement('template');
  doc.innerHTML = clean as string;
  const used = new Map<string, number>();
  doc.content.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((heading) => {
    const slug = headingSlug(heading.textContent ?? '');
    const count = used.get(slug) ?? 0;
    used.set(slug, count + 1);
    heading.id = count ? `${slug}-${count}` : slug;
  });
  doc.content.querySelectorAll('a[href]').forEach((link) => {
    const href = link.getAttribute('href')!;
    if (/^https?:\/\//i.test(href)) {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener');
    } else if (!href.startsWith('#') && !/^mailto:/i.test(href)) {
      link.replaceWith(...Array.from(link.childNodes));
    }
  });
  return doc.innerHTML;
}

/** Who a section of the guide is for, when not everybody: its heading ends in "(GM)" or "(admin)". */
export type SectionTag = 'GM' | 'admin';

/** A section of the guide in its contents: a part (h2) or a section of one (h3). */
export interface OutlineEntry {
  id: string;
  /** The heading without its tag. */
  label: string;
  level: 2 | 3;
  tag: SectionTag | null;
}

/** The guide as the help page shows it: its HTML, and its contents. */
export interface HelpGuide {
  html: string;
  outline: OutlineEntry[];
}

/** The address of a section of the guide: the help page's route, the section's id after it. */
export function sectionHref(id: string): string {
  return `#/help#${id}`;
}

/** "(GM)" or "(admin)" at the end of a heading. */
const TAG = /\s*\((GM|admin)\)\s*$/;
/**
 * A picture of the guide, served from the app's own help folder (frontend/public/help). Pictures there are taken at
 * twice the screen's size (a screenshot with a device scale factor of 2), so they show at the app's own size, sharp.
 */
const PICTURE = /^help\/[a-z0-9-]+\.(png|jpe?g|webp)$/;
/**
 * The words of a picture's title that say how it shows: "mock" for one still to come (`![what it shows](help/name.png
 * "mock")`), a box saying what it will show; "small" for one beside the text it belongs to, floating to the right.
 */
const MOCK = 'mock';
const SMALL = 'small';

/**
 * The user guide for the help page, made from {@link usageHtml}'s HTML (so every anchor stays as GitHub makes it):
 * - its h2 and h3 headings make the contents, their "(GM)" or "(admin)" a small tag, in the heading as well;
 * - links between its sections become addresses of the help page's own (`#/help#maps`), which can be shared;
 * - a picture marked "mock" becomes a box saying what it will show and which file it waits for; one of the help
 *   folder's shows lazily; any other picture is left out (nothing is fetched from elsewhere). One marked "small" sits
 *   beside the paragraph or list item it starts.
 */
export function helpGuide(markdown: string): HelpGuide {
  const doc = document.createElement('template');
  doc.innerHTML = usageHtml(markdown);
  const outline: OutlineEntry[] = [];
  doc.content.querySelectorAll('h2, h3').forEach((heading) => {
    const text = heading.textContent?.trim() ?? '';
    const tag = (TAG.exec(text)?.[1] as SectionTag | undefined) ?? null;
    const label = text.replace(TAG, '').replace(/:$/, ''); // "Controls:" is a heading over a table
    if (tag) {
      const badge = document.createElement('span');
      badge.className = `tag ${tag.toLowerCase()}`;
      badge.textContent = tag;
      heading.replaceChildren(`${label} `, badge);
    }
    outline.push({ id: heading.id, label, level: heading.tagName === 'H2' ? 2 : 3, tag });
  });
  doc.content.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.setAttribute('href', sectionHref(link.getAttribute('href')!.slice(1)));
  });
  doc.content.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') ?? '';
    const words = (img.getAttribute('title') ?? '').split(/\s+/);
    const small = words.includes(SMALL);
    // A paragraph of the picture alone gives way to it; one in a text (a small one beside it) stays put.
    const paragraph = img.parentElement?.tagName === 'P' ? img.parentElement : null;
    const alone =
      paragraph?.textContent?.trim() === '' && paragraph.querySelectorAll('img').length === 1;
    const place = alone ? paragraph! : img;
    if (!PICTURE.test(src)) {
      place.remove();
    } else if (words.includes(MOCK)) {
      place.replaceWith(mockPicture(img.getAttribute('alt') ?? '', src, small));
    } else {
      img.classList.toggle(SMALL, small);
      img.removeAttribute('title');
      // Only as twice the size: with src too, a screen of ordinary density would take src as the picture at its size.
      img.setAttribute('srcset', `${src} 2x`);
      img.removeAttribute('src');
      img.setAttribute('loading', 'lazy');
    }
  });
  return { html: doc.innerHTML, outline };
}

/**
 * A picture still to come: what it will show, and the file it waits for. Made of spans, so it may stand in a paragraph
 * (a small picture beside its text) as well as for one.
 */
function mockPicture(shows: string, file: string, small: boolean): HTMLElement {
  const box = document.createElement('span');
  box.className = small ? 'picture-mock small' : 'picture-mock';
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `Picture to come: ${shows}`);
  const parts: [string, string][] = [
    ['mock-label', 'Picture to come'],
    ['mock-shows', shows],
    ['mock-file', file],
  ];
  for (const [className, text] of parts) {
    const part = document.createElement('span');
    part.className = className;
    part.textContent = text;
    box.append(part);
  }
  return box;
}

/** Wide enough for the contents beside the guide; narrower, they fold up above it. */
export const WIDE_HELP = '(min-width: 1000px)';

/**
 * The user guide (USAGE.md), for everybody: the top bar's Help opens it in a new tab, so the game stays open. Its
 * contents are a sidebar beside it on a wide window (the section being read marked) and a list to unfold above it on
 * a narrow one. A link to a section scrolls to it and puts it in the address (`#/help#maps`), and such an address
 * opens the page at that section, or scrolls there when the address changes while the page is open.
 */
@Component({
  selector: 'app-help-page',
  template: `
    <div class="layout">
      <nav #nav id="contents" class="contents" aria-label="Contents">
        <details [open]="wide() || contentsOpen()" (toggle)="toggled($event)">
          <summary>Contents</summary>
          <ul>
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
        <p class="about">
          <a href="#/about">About RemoteRPG</a>: who made it, and the open source it is made with.
          <a href="#/terms">Terms of use</a>.
        </p>
        <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- it handles clicks on the links in the guide, which are focusable -->
        <article #article class="guide" [innerHTML]="html" (click)="onClick($event)"></article>
      </main>
    </div>
  `,
  styles: [
    GUIDE_STYLES,
    `
      main {
        --page-width: 56rem;
        line-height: 1.5;
        min-width: 0;
      }
      .about {
        float: right;
        margin: 0 0 var(--space-sm) var(--space-md);
        font-size: var(--text-sm);
      }
      .contents ul {
        list-style: none;
        margin: var(--space-sm) 0 0;
        padding: 0;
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
      .tag,
      .guide ::ng-deep .tag {
        margin-left: 0.3em;
        padding: 0 0.35em;
        border: 1px solid currentColor;
        border-radius: var(--radius-sm);
        font-size: 0.7rem;
        font-weight: 600;
        vertical-align: middle;
        color: var(--gold);
      }
      .tag.admin,
      .guide ::ng-deep .tag.admin {
        color: var(--accent);
      }
      .guide ::ng-deep :is(h2, h3) {
        scroll-margin-top: var(--space-lg);
        clear: both; /* a small picture stays in its section */
      }
      .guide ::ng-deep img {
        display: block;
        max-width: 100%;
        height: auto;
        margin: var(--space-md) auto;
        border-radius: var(--radius);
      }
      .guide ::ng-deep .picture-mock {
        display: grid;
        gap: var(--space-xs);
        place-content: center;
        min-height: 9rem;
        margin: var(--space-md) 0;
        padding: var(--space-lg);
        border: 2px dashed var(--border-strong);
        border-radius: var(--radius-lg);
        background: var(--panel-sunken);
        color: var(--muted);
        text-align: center;
      }
      .guide ::ng-deep .mock-label {
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        font-size: var(--text-sm);
      }
      .guide ::ng-deep .mock-shows {
        color: var(--text);
      }
      .guide ::ng-deep .mock-file {
        font-family: var(--font-mono);
        font-size: var(--text-sm);
      }
      /* A small picture: to the right of the paragraph or list item it starts, the text going round it. */
      .guide ::ng-deep .small {
        float: right;
        clear: right;
        width: 15rem;
        margin: 0.3rem 0 var(--space-sm) var(--space-lg);
      }
      .guide ::ng-deep .picture-mock.small {
        min-height: 6rem;
        padding: var(--space-sm) var(--space-md);
        font-size: var(--text-sm);
        line-height: 1.35;
      }
      @media (max-width: 640px) {
        .guide ::ng-deep .small {
          float: none;
          width: auto;
          margin: var(--space-sm) 0;
        }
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
  protected readonly guide = helpGuide(usage);
  /** Sanitised by {@link usageHtml}; {@link helpGuide} only adds tags, addresses, boxes and attributes to it. */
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

    // The sidebar keeps the section being read in sight, scrolling only itself.
    effect(() => {
      const id = this.current();
      const nav = this.nav()?.nativeElement;
      const entry = id ? nav?.querySelector<HTMLElement>(`a[href="${sectionHref(id)}"]`) : null;
      if (!nav || !entry || !this.wide()) {
        return;
      }
      const top = entry.offsetTop - nav.offsetTop;
      if (top < nav.scrollTop || top + entry.offsetHeight > nav.scrollTop + nav.clientHeight) {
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
