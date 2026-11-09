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
      font-size: 0.85rem;
    }
    .empty {
      margin: 0;
      color: var(--muted);
      font-style: italic;
    }
    .md :first-child {
      margin-top: 0;
    }
    .md :last-child {
      margin-bottom: 0;
    }
    .md img {
      max-width: 100%;
    }
  `,
})
export class DescriptionView {
  readonly text = input<string | null>(null);
  /** Shown instead of an empty description; null shows nothing. */
  readonly placeholder = input<string | null>('No description.');
}
