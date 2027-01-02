import { Component, inject } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
// The terms at the root of the source, built into this page's own chunk, which loads when the page opens.
import terms from '../../../../TERMS.md' with { loader: 'text' };
import { usageHtml } from './markdown-guide';
import { GUIDE_STYLES } from './page-styles';
import { SupportNav } from './support-nav';

/**
 * The terms of use of the server at eris.se (TERMS.md), for everybody: linked from the home page (also where it asks
 * people to sign in), the about page and the help. A server of one's own changes TERMS.md (see docs/configuration.md).
 */
@Component({
  selector: 'app-terms-page',
  imports: [SupportNav],
  template: `
    <main class="page">
      <app-support-nav current="terms" />
      <article class="guide" [innerHTML]="html"></article>
      <app-support-nav end />
    </main>
  `,
  styles: [
    GUIDE_STYLES,
    `
      main {
        --page-width: 56rem;
        line-height: 1.5;
      }
    `,
  ],
})
export class TermsPage {
  /** Sanitized by {@link usageHtml}, which only adds ids, targets and plain text to what DOMPurify kept. */
  protected readonly html = inject(DomSanitizer).bypassSecurityTrustHtml(usageHtml(terms));
}
