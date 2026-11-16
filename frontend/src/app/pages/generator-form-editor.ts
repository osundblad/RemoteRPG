import { Component, input, output } from '@angular/core';

/** A form's text, edited as plain text, with how its roll tags are written. */
@Component({
  selector: 'app-generator-form-editor',
  template: `
    <p class="hint">
      <code>$[table]</code> rolls a table, <code>$[table.attribute]</code> gives the roll's
      attribute, <code>$[table race:elf, magic]</code> sets parameters, <code>$[table#2]</code> is
      another roll of it, <code>$[table value=$sto+$sty]</code> gives the roll a variable. Tables
      read the form's variables. <code>{{ expression }}</code> is an expression, which can choose:
      <code>{{ conditional }}</code
      >. <code>$$[</code> and <code>{{ escapedExpression }}</code> are written as they are.
    </p>
    <textarea
      aria-label="Form text"
      spellcheck="false"
      [readOnly]="readOnly()"
      [value]="text()"
      (input)="changed.emit(valueOf($event))"
    ></textarea>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-height: 0;
    }
    .hint {
      margin: 0;
      color: var(--muted);
      font-size: var(--text-sm);
      line-height: 1.5;
    }
    textarea {
      min-height: 24rem;
      resize: vertical;
      padding: var(--space-sm) var(--space-md);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: var(--text-sm);
      line-height: 1.45;
      tab-size: 2;
    }
  `,
})
export class GeneratorFormEditor {
  readonly text = input.required<string>();
  readonly readOnly = input(false);
  readonly changed = output<string>();

  protected readonly expression = '${nd(3, 6)}';
  protected readonly conditional = "${$sty > 15 ? 'stark' : 'svag'}";
  protected readonly escapedExpression = '$${';

  protected valueOf(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }
}
