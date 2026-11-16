import { Component, input, output } from '@angular/core';

/** A table as its JSON, edited as text; {@code error} is what is wrong with the text, if anything. */
@Component({
  selector: 'app-generator-table-raw-editor',
  template: `
    <textarea
      aria-label="Table JSON"
      spellcheck="false"
      [class.invalid]="!!error()"
      [attr.aria-invalid]="error() ? 'true' : null"
      [readOnly]="readOnly()"
      [value]="text()"
      (input)="changed.emit(valueOf($event))"
    ></textarea>
    @if (error(); as message) {
      <p class="error" role="alert">{{ message }}</p>
    } @else {
      <p class="hint">Valid JSON</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-height: 0;
    }
    textarea {
      flex: 1;
      min-height: 8rem;
      resize: none;
      overflow: auto;
      padding: var(--space-sm) var(--space-md);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: var(--text-sm);
      line-height: 1.45;
      tab-size: 2;
    }
    textarea.invalid {
      border-color: var(--error);
    }
    .error,
    .hint {
      margin: 0;
      font-size: var(--text-sm);
    }
    .error {
      color: var(--error);
    }
    .hint {
      color: var(--muted);
    }
  `,
})
export class GeneratorTableRawEditor {
  readonly text = input.required<string>();
  readonly error = input<string | null>(null);
  readonly readOnly = input(false);
  readonly changed = output<string>();

  protected valueOf(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }
}
