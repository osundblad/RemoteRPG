import { Component, computed, input, output, signal } from '@angular/core';
import { hitLocationFormText, hitLocationTableFromYaml } from '../core/hit-location-yaml';
import { hitTableProblem } from '../core/hit-table-checks';
import { HitLocationTable } from '../core/models';
import { TabItem, TabPanel, Tabs } from '../ui/tabs';
import { valueOf } from '../ui/dom-events';
import { HitLocationTableEditor } from './hit-location-table-editor';

type BodyTab = 'design' | 'text';

/**
 * The hit location table a form of a table project holds ({@code type: Hit locations}), as campaigns copy it: edited
 * in Design as on a campaign's Hit points (see {@link HitLocationTableEditor}), always with Total HP, which a campaign
 * that does not track it leaves out, or as its text. A change in Design writes the text anew over the one before, its
 * labels and comments kept (see {@link hitLocationFormText}); Design waits while the text holds no table.
 */
@Component({
  selector: 'app-hit-location-form-editor',
  imports: [Tabs, TabPanel, HitLocationTableEditor],
  template: `
    <app-tabs
      label="Hit location table view"
      idPrefix="body"
      [tabs]="tabs()"
      [selected]="shownTab()"
      (chosen)="tab.set($event)"
    />
    <div class="tab-panel" appTabPanel="body" [tab]="shownTab()">
      @if (shownTab() === 'design') {
        @if (table(); as shown) {
          <app-hit-location-table-editor
            [table]="shown"
            [totalHpUsed]="true"
            [readOnly]="readOnly()"
            (tableChange)="design($event)"
          />
        }
      } @else {
        <p class="hint">
          <code>type: Hit locations</code> on the first line, then the table by its name: its
          <code>die</code> (or the dice of several rolls by name), the boxes of Total HP and the
          roll button, and its <code>locations</code> by number, each with its name, the rolls that
          hit it and its box in the figure. A table's Download on a campaign's Hit points gives the
          same.
        </p>
        <textarea
          aria-label="Hit location table text"
          spellcheck="false"
          [readOnly]="readOnly()"
          [value]="text()"
          (input)="changed.emit(valueOf($event))"
        ></textarea>
        @if (textProblem(); as problem) {
          <p class="problem" role="status">{{ problem }}</p>
        }
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-height: 0;
    }
    .tab-panel {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .hint {
      line-height: 1.5;
      margin: 0;
    }
    textarea {
      min-height: 24rem;
      font-family: var(--font-mono);
      font-size: var(--text-sm);
      line-height: 1.45;
      tab-size: 2;
    }
    .problem {
      margin: 0;
    }
  `,
})
export class HitLocationFormEditor {
  /** The form's text; empty until it is given, as the page asks for {@link problem} before its inputs are set. */
  readonly text = input('');
  readonly readOnly = input(false);
  /** The form's new text. */
  readonly changed = output<string>();

  protected readonly tab = signal<BodyTab>('design');
  /** The text read as a table, or why it holds none. */
  protected readonly read = computed(() => hitLocationTableFromYaml(this.text()));
  /**
   * The table as Design last made it, with the text it wrote: Design goes on from it while the text is that one, so a
   * range being typed that a file could not hold yet (two locations sharing rolls, say) stays in Design rather than
   * being left out as the text is read again.
   */
  private readonly designed = signal<{ table: HitLocationTable; text: string } | null>(null);
  /** The table Design shows: as Design made it, else as the text holds it; null when the text holds none. */
  protected readonly table = computed(() => {
    const designed = this.designed();
    if (designed && designed.text === this.text()) {
      return designed.table;
    }
    const read = this.read();
    return read.ok ? read.table : null;
  });
  /**
   * Why Design cannot show the text now; null when it can. Not when a part of the table cannot be read either, which
   * Design would leave out of the text at the first change.
   */
  protected readonly textProblem = computed(() => {
    if (this.designed()?.text === this.text()) {
      return null;
    }
    const read = this.read();
    if (!read.ok) {
      return `No hit location table to design: ${read.problems.join(' ')}`;
    }
    return read.ignored.length
      ? `Not a table as it stands, which Design would leave out: ${read.ignored.join(', ')}.`
      : null;
  });
  /** Why the table cannot be saved, as a campaign's would not be; null when it can. */
  readonly problem = computed(() => {
    const table = this.table();
    if (this.textProblem() || !table) {
      return this.read().ok
        ? 'Fix the text first: a campaign would leave out a part of it.'
        : 'Fix the text first: it holds no hit location table.';
    }
    return hitTableProblem(table, [], true);
  });
  protected readonly tabs = computed<TabItem<BodyTab>[]>(() => [
    {
      id: 'design',
      label: 'Design',
      disabled: !!this.textProblem(),
      title: this.textProblem() ? 'Fix the text first' : undefined,
    },
    { id: 'text', label: 'Text' },
  ]);
  /** Design, unless Text was chosen or the text holds no table. */
  protected readonly shownTab = computed<BodyTab>(() => (this.textProblem() ? 'text' : this.tab()));

  protected design(table: HitLocationTable): void {
    const text = hitLocationFormText(table, this.text());
    this.designed.set({ table, text });
    this.changed.emit(text);
  }

  protected readonly valueOf = valueOf;
}
