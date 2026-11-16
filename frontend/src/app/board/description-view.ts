import { Component, input } from '@angular/core';
import { MarkdownPipe } from '../core/markdown.pipe';

/** A token's or object's Markdown description, formatted and read-only. */
@Component({
  selector: 'app-description-view',
  imports: [MarkdownPipe],
  template: `
    @if (text()?.trim()) {
      <div class="md" [innerHTML]="text() | markdown"></div>
    } @else if (placeholder()) {
      <p class="empty">{{ placeholder() }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      overflow-wrap: anywhere;
      font-size: var(--text-sm);
    }
    .empty {
      margin: 0;
      color: var(--muted);
      font-style: italic;
    }
    /* The Markdown is inserted as HTML, which component styles do not reach unless they pierce into it. */
    .md ::ng-deep > :first-child {
      margin-top: 0;
    }
    .md ::ng-deep > :last-child {
      margin-bottom: 0;
    }
    .md ::ng-deep img {
      max-width: 100%;
    }
  `,
})
export class DescriptionView {
  readonly text = input<string | null>(null);
  /** Shown instead of an empty description; null shows nothing. */
  readonly placeholder = input<string | null>('No description.');
}
