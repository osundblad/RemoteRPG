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
      gap: 1rem;
      align-items: center;
      padding: 0.5rem 1rem;
      background: #5a1d1d;
    }
  `,
  host: { role: 'alert' },
})
export class ErrorBanner {
  readonly message = input.required<string>();
  readonly dismissed = output<void>();
}
