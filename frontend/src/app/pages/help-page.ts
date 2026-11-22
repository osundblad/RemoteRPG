import { Component, inject } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { MARKDOWN_SANITIZE } from '../core/markdown.pipe';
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
 * The guide as HTML: sanitised as any Markdown is, its headings given ids for the links between sections, links to
 * other files of the source (which the app does not serve) left as plain text, and links to other sites opened in a
 * new tab.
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
    } else if (!href.startsWith('#')) {
      link.replaceWith(...Array.from(link.childNodes));
    }
  });
  return doc.innerHTML;
}

/**
 * The user guide (USAGE.md), for everybody: the top bar's Help opens it in a new tab, so the game stays open. Links
 * between its sections scroll to them here, as the app's own routes use the part of the address after the #.
 */
@Component({
  selector: 'app-help-page',
  template: `
    <main class="page">
      <p class="about">
        <a href="#/about">About RemoteRPG</a>: who made it, and the open source it is made with.
      </p>
      <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- it handles clicks on the links in the guide, which are focusable -->
      <article class="guide" [innerHTML]="html" (click)="onClick($event)"></article>
    </main>
  `,
  styles: `
    main {
      --page-width: 56rem;
      line-height: 1.5;
    }
    .about {
      float: right;
      margin: 0 0 var(--space-sm) var(--space-md);
      font-size: var(--text-sm);
    }
    .guide ::ng-deep h2 {
      margin-top: 2.5rem;
      padding-bottom: var(--space-xs);
      border-bottom: 1px solid var(--border);
    }
    .guide ::ng-deep h3 {
      margin-top: 1.75rem;
    }
    .guide ::ng-deep code {
      padding: 0 0.25em;
      border-radius: var(--radius-sm);
      background: var(--field);
    }
    .guide ::ng-deep pre {
      overflow-x: auto;
      padding: var(--space-md);
      border-radius: var(--radius);
      background: var(--field);
    }
    .guide ::ng-deep pre code {
      padding: 0;
    }
    .guide ::ng-deep table {
      border-collapse: collapse;
    }
    .guide ::ng-deep th,
    .guide ::ng-deep td {
      padding: var(--space-xs) var(--space-sm);
      border: 1px solid var(--border);
      vertical-align: top;
      text-align: left;
    }
  `,
})
export class HelpPage {
  /** Sanitised by {@link usageHtml}, which only adds ids, targets and plain text to what DOMPurify kept. */
  protected readonly html = inject(DomSanitizer).bypassSecurityTrustHtml(usageHtml(usage));

  /** A link to a section scrolls to it instead of changing the app's route. */
  protected onClick(event: MouseEvent): void {
    const link = (event.target as Element | null)?.closest('a');
    const href = link?.getAttribute('href');
    if (!href?.startsWith('#') || href.startsWith('#/')) {
      return;
    }
    event.preventDefault();
    document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
  }
}
