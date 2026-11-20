import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-error-banner',
  template: `
    {{ message() }}
    <button type="button" class="small" (click)="dismissed.emit()">Dismiss</button>
  `,
  styles: `
    :host {
      display: flex;
      gap: var(--space-lg);
      align-items: center;
      padding: var(--space-sm) var(--space-lg);
      background: var(--error-bg);
    }
  `,
  host: { role: 'alert' },
})
export class ErrorBanner {
  readonly message = input.required<string>();
  readonly dismissed = output<void>();
}
