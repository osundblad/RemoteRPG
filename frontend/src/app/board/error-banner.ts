import { Component, input, output } from '@angular/core';
import { Icon } from '../ui/icon';

/**
 * What went wrong that waits for Dismiss, as it asks the viewer to act (the board cannot be loaded, the viewer is no
 * longer in the campaign): a red card in the row at the top of the board, so nothing on the page moves for it. Other
 * errors come and go as notices (ui/notices), below that row.
 */
@Component({
  selector: 'app-error-banner',
  imports: [Icon],
  template: `
    <app-icon class="kind" name="failed" [size]="16" />
    <span class="message">{{ message() }}</span>
    <button type="button" class="small" (click)="dismissed.emit()">Dismiss</button>
  `,
  styles: `
    :host {
      display: flex;
      gap: var(--space-sm);
      align-items: center;
      max-width: min(36rem, 100%);
      padding: var(--space-sm) var(--space-md);
      background: var(--error-bg);
      border: 1px solid var(--error);
      border-radius: var(--radius);
      box-shadow: var(--shadow-popover);
    }
    .kind {
      flex: none;
      color: var(--error);
    }
    .message {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
  host: { role: 'alert' },
})
export class ErrorBanner {
  readonly message = input.required<string>();
  /** Dismiss was pressed. */
  readonly dismissed = output<void>();
}
