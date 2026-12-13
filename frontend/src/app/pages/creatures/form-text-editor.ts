import { Component, computed, input, output } from '@angular/core';

/**
 * A creature's form as text: a text area with the lines numbered beside it, so a problem that names its line can be
 * found. Lines are not wrapped (YAML's indentation would be hard to read), tabs pasted in become two spaces (YAML takes
 * no tabs), Tab still moves to the next field, and Ctrl or Cmd+Enter asks for a sample ({@link roll}).
 */
@Component({
  selector: 'app-form-text-editor',
  template: `
    <div class="editor">
      <pre class="gutter" aria-hidden="true" #gutter>{{ numbers() }}</pre>
      <textarea
        #area
        spellcheck="false"
        wrap="off"
        autocapitalize="off"
        [attr.aria-label]="label()"
        [attr.aria-describedby]="describedBy()"
        [rows]="rows()"
        [maxLength]="maxLength()"
        [value]="value()"
        (input)="valueChange.emit(area.value)"
        (scroll)="gutter.scrollTop = area.scrollTop"
        (paste)="pasted($event, area)"
        (keydown)="key($event)"
      ></textarea>
    </div>
  `,
  styles: `
    .editor {
      display: flex;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--panel);
      overflow: hidden;
    }
    .gutter,
    textarea {
      margin: 0;
      padding: var(--space-xs);
      font-family: var(--font-mono, ui-monospace, monospace);
      font-size: var(--text-sm);
      line-height: 1.5;
    }
    .gutter {
      flex: none;
      overflow: hidden;
      min-width: 2.5em;
      color: var(--muted);
      text-align: right;
      user-select: none;
      background: var(--panel-sunken);
    }
    textarea {
      flex: 1;
      min-width: 0;
      border: none;
      border-radius: 0;
      resize: vertical;
      white-space: pre;
      overflow: auto;
    }
  `,
})
export class FormTextEditor {
  readonly value = input.required<string>();
  readonly label = input('Form');
  /** The ids of the text that describes the field (its hint), or null. */
  readonly describedBy = input<string | null>(null);
  readonly maxLength = input(20_000);
  readonly valueChange = output<string>();
  /** Ctrl or Cmd+Enter: roll a sample of the form. */
  readonly roll = output<void>();

  private readonly lineCount = computed(() => this.value().split('\n').length);
  /** As many rows as the text has lines, from 8 to 24 (it scrolls beyond). */
  protected readonly rows = computed(() => Math.min(24, Math.max(8, this.lineCount() + 1)));
  protected readonly numbers = computed(() =>
    Array.from({ length: this.lineCount() + 1 }, (_, i) => i + 1).join('\n'),
  );

  /** Text pasted with tabs gets two spaces for each, as YAML takes no tabs for indenting. */
  protected pasted(event: ClipboardEvent, area: HTMLTextAreaElement): void {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (!text.includes('\t')) {
      return;
    }
    event.preventDefault();
    area.setRangeText(text.replace(/\t/g, '  '), area.selectionStart, area.selectionEnd, 'end');
    this.valueChange.emit(area.value);
  }

  protected key(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.roll.emit();
    }
  }
}
