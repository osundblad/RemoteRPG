import { Component, computed, input } from '@angular/core';
import { NoticeMarkdownPipe } from '../core/markdown.pipe';
import { NoticeLevel } from '../core/models';
import { Icon } from '../ui/icon';
import { noticeLevel } from './notice-levels';

/**
 * A notice of the admins as everybody sees it, on the home page and in the preview while it is written: its level by
 * color, by icon and, for a screen reader, by name, and its text, formatted.
 */
@Component({
  selector: 'app-site-notice-card',
  imports: [Icon, NoticeMarkdownPipe],
  template: `
    <app-icon [name]="info().icon" [size]="18" />
    <div class="words">
      <span class="sr-only">{{ info().label }}:</span>
      <div class="md" [innerHTML]="text() | noticeMarkdown"></div>
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: flex;
      align-items: flex-start;
      gap: var(--space-sm);
      padding: var(--space-md) var(--space-lg);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      background: var(--panel);
      font-size: var(--text-sm);
    }
    app-icon {
      flex: none;
      color: var(--accent-text);
    }
    :host(.warning) {
      background: var(--warning-bg);
      border-color: var(--warning);
    }
    :host(.warning) app-icon {
      color: var(--warning);
    }
    :host(.critical) {
      background: var(--error-bg);
      border-color: var(--error);
    }
    :host(.critical) app-icon {
      color: var(--error);
    }
    .words {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    /* The Markdown is inserted as HTML, which component styles do not reach unless they pierce into it. */
    .md ::ng-deep :is(p, ul, ol) {
      margin: 0 0 var(--space-xs);
    }
    .md ::ng-deep > :last-child {
      margin-bottom: 0;
    }
    .md ::ng-deep a {
      color: var(--accent-text);
    }
  `,
  host: { '[class]': 'level().toLowerCase()' },
})
export class SiteNoticeCard {
  readonly level = input.required<NoticeLevel>();
  /** As it was written, in Markdown. */
  readonly text = input.required<string>();
  protected readonly info = computed(() => noticeLevel(this.level()));
}
