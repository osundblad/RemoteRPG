import { Component, input, output } from '@angular/core';
import { SheetLayoutNode } from '../../core/models';
import {
  hasColumns,
  isNamedValue,
  isSkillsPart,
  MAX_BLOCK_COLUMNS,
  MAX_FIXED_HEIGHT,
  MAX_FIXED_WIDTH,
  MAX_BOX_NAME,
  MAX_LAYOUT_TEXT,
  MAX_PART_LABEL,
  MAX_WEIGHT,
  MIN_FIXED_HEIGHT,
  MIN_FIXED_WIDTH,
  MIN_SHARE_WIDTH,
  SHEET_SECTIONS,
} from '../../core/sheet-layout';
import { checkedOf, valueOf } from '../../ui/dom-events';
import { moveItem, ReorderHandle, ReorderRow, RowReorder } from '../../ui/row-reorder';

/** A number typed in, rounded and kept within the bounds; null when nothing usable was typed. */
function bounded(typed: string, min: number, max: number): number | null {
  const n = Math.round(Number(typed));
  return typed.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}

/**
 * The sheet designer's properties of the chosen component, as in Android Studio: its layout (width, weight, minimum
 * width, height), a box's own (orientation, name, title, frame, gap, alignment, wrapping), a part's (item columns, its
 * title, the stats' order; a derived value's or attribute's display name and alignment) and a text's. Only what applies is shown, with a word where a value does nothing where the
 * component is. Each change goes to the page as the attributes to set (null: back to the default).
 */
@Component({
  selector: 'app-designer-inspector',
  imports: [ReorderRow, ReorderHandle],
  template: `
    @if (count() > 1) {
      <p class="hint">{{ count() }} components chosen.</p>
      <button type="button" class="small" [disabled]="!canGroup()" (click)="group.emit()">
        Group in box
      </button>
      @if (!canGroup()) {
        <p class="hint">Only components in the same box can be grouped.</p>
      }
    } @else if (node(); as n) {
      @if (!isSheet()) {
        <fieldset>
          <legend>Layout</legend>
          <label>
            Width
            <select [value]="n.width?.mode ?? 'fill'" (change)="setWidthMode(valueOf($event))">
              <option value="fill">Fill</option>
              <option value="content">As its content</option>
              <option value="fixed">Fixed</option>
            </select>
          </label>
          @if (n.width?.mode === 'fixed') {
            <label>
              Pixels
              <input
                type="number"
                [min]="minWidth"
                [max]="maxWidth"
                step="10"
                [value]="n.width.value ?? 240"
                (change)="setPixels('width', valueOf($event), minWidth, maxWidth)"
              />
            </label>
          }
          @if (parent() === 'row') {
            <label>
              Weight
              <input
                type="number"
                min="1"
                [max]="maxWeight"
                [disabled]="(n.width?.mode ?? 'fill') !== 'fill'"
                [value]="n.weight ?? 1"
                (change)="setWeight(valueOf($event))"
              />
            </label>
            @if ((n.width?.mode ?? 'fill') !== 'fill') {
              <p class="hint">A weight shares out a row's room among the parts that fill it.</p>
            } @else if (share(); as s) {
              <p class="hint share">
                {{ s.weight }} of the row's {{ s.total }}
                {{ s.total === 1 ? 'share' : 'shares' }} ({{ percent(s) }}%).
                @if (parentWraps()) {
                  A share narrower than <strong>Wraps below</strong> goes onto a line of its own, as
                  in the narrow Sheet panel.
                } @else {
                  The row does not wrap, so its parts share its width however narrow it is.
                }
              </p>
            }
            <label>
              Wraps below
              <input
                type="number"
                min="0"
                [max]="maxWidth"
                step="10"
                [disabled]="!parentWraps()"
                [title]="parentWraps() ? '' : 'The row does not wrap'"
                [placeholder]="defaultMinWidth"
                [value]="n.minWidth ?? ''"
                (change)="setMinWidth(valueOf($event))"
              />
              px
            </label>
          } @else {
            <p class="hint">
              In a column every part is as wide as the column; weights work in rows.
            </p>
          }
          <label>
            Height
            <select [value]="n.height?.mode ?? 'content'" (change)="setHeightMode(valueOf($event))">
              <option value="content">As its content</option>
              <option value="fill">Fill the row</option>
              <option value="fixed">Fixed (scrolls)</option>
            </select>
          </label>
          @if (n.height?.mode === 'fixed') {
            <label>
              Pixels
              <input
                type="number"
                [min]="minHeight"
                [max]="maxHeight"
                step="10"
                [value]="n.height.value ?? 200"
                (change)="setPixels('height', valueOf($event), minHeight, maxHeight)"
              />
            </label>
          }
        </fieldset>
      }
      @if (n.kind === 'box') {
        <fieldset>
          <legend>Box</legend>
          <label>
            Components
            <select
              [value]="n.orientation"
              (change)="attributesChange.emit({ orientation: valueOf($event) })"
            >
              <option value="column">In a Column</option>
              <option value="row">In a Row</option>
            </select>
          </label>
          <p class="hint">
            @if (n.orientation === 'row') {
              Side by side, sharing the width by their weights; they wrap onto the next line when
              there is no room, as in the narrow Sheet panel.
            } @else {
              One below the other, each as wide as the box unless it says otherwise.
            }
          </p>
          <label>
            Name
            <input
              type="text"
              [maxLength]="maxName"
              placeholder="As the outline calls it"
              [value]="n.name ?? ''"
              (change)="attributesChange.emit({ name: valueOf($event).trim() || null })"
            />
          </label>
          <p class="hint">
            Only in the outline, to tell the boxes apart; the sheet does not show it.
          </p>
          <label>
            Title
            <input
              type="text"
              [maxLength]="maxText"
              [value]="n.title ?? ''"
              (change)="attributesChange.emit({ title: valueOf($event).trim() || null })"
            />
          </label>
          <label>
            Frame
            <select
              [value]="n.frame ?? 'none'"
              (change)="setChoice('frame', valueOf($event), 'none')"
            >
              <option value="none">None</option>
              <option value="line">Line</option>
              <option value="filled">Filled</option>
            </select>
          </label>
          <label>
            Gap
            <select
              [value]="n.gap ?? 'normal'"
              (change)="setChoice('gap', valueOf($event), 'normal')"
            >
              <option value="none">None</option>
              <option value="small">Small</option>
              <option value="normal">Normal</option>
              <option value="large">Large</option>
            </select>
          </label>
          <label>
            Align
            <select
              [value]="n.align ?? 'start'"
              (change)="setChoice('align', valueOf($event), 'start')"
            >
              <option value="start">{{ n.orientation === 'row' ? 'Top' : 'Left' }}</option>
              <option value="center">Center</option>
              <option value="end">{{ n.orientation === 'row' ? 'Bottom' : 'Right' }}</option>
              <option value="stretch">Stretch</option>
            </select>
          </label>
          @if (n.orientation === 'row') {
            <label class="check">
              <input
                type="checkbox"
                [checked]="n.wrap !== false"
                (change)="attributesChange.emit({ wrap: checkedOf($event) ? null : false })"
              />
              Wrap when there is no room
            </label>
          }
          @if (!isSheet()) {
            <button type="button" class="small" (click)="ungroup.emit()">Ungroup</button>
          }
        </fieldset>
      } @else if (n.kind === 'part') {
        <fieldset>
          <legend>Part</legend>
          @if (hasColumns(n.part)) {
            <label>
              Columns
              <select [value]="'' + (n.columns ?? 0)" (change)="setColumns(valueOf($event))">
                <option value="0">As many as fit</option>
                @for (c of columnChoices; track c) {
                  <option [value]="'' + c">{{ c }}</option>
                }
              </select>
            </label>
          }
          @if (isSection(n.part)) {
            <label class="check">
              <input
                type="checkbox"
                [checked]="!!n.hideTitle"
                (change)="attributesChange.emit({ hideTitle: checkedOf($event) || null })"
              />
              Leave the title out
            </label>
          }
          @if (isNamedValue(n.part)) {
            <label>
              Display name
              <input
                type="text"
                [maxLength]="maxLabel"
                [placeholder]="defaultName()"
                [value]="n.label ?? ''"
                (change)="attributesChange.emit({ label: valueOf($event).trim() || null })"
              />
            </label>
            <label>
              Value
              <select
                [value]="n.valueAlign ?? 'right'"
                (change)="setChoice('valueAlign', valueOf($event), 'right')"
              >
                <option value="right">Right</option>
                <option value="left">Left</option>
                <option value="below">Below</option>
              </select>
            </label>
          }
          @if (n.part === 'stats' && stats().length > 1) {
            <p class="hint">The order of the stats (those placed on their own leave the list):</p>
            <ul class="order" aria-label="Order of the stats">
              @for (stat of stats(); track stat; let i = $index) {
                <li
                  [appReorderRow]="statsReorder"
                  [reorderIndex]="i"
                  [reorderCount]="stats().length"
                >
                  <app-reorder-handle [label]="'Move ' + stat" />
                  {{ stat }}
                </li>
              }
            </ul>
          }
        </fieldset>
      } @else if (n.kind === 'text') {
        <fieldset>
          <legend>Text</legend>
          <label>
            Style
            <select
              [value]="n.style ?? 'label'"
              (change)="attributesChange.emit({ style: valueOf($event) })"
            >
              <option value="heading">Heading</option>
              <option value="label">Label</option>
              <option value="note">Note</option>
            </select>
          </label>
          <label class="stacked">
            Text
            <textarea
              rows="3"
              [maxLength]="maxText"
              [value]="n.text"
              (change)="setText(valueOf($event))"
            ></textarea>
          </label>
        </fieldset>
      }
    } @else {
      <p class="hint">Choose a component on the sheet or in the outline to see its properties.</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      font-size: var(--text-sm);
    }
    fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin: 0;
      padding: var(--space-xs) var(--space-sm) var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    legend {
      color: var(--muted);
      font-size: var(--text-xs);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-xs);
    }
    label.check {
      justify-content: flex-start;
    }
    label.stacked {
      flex-direction: column;
      align-items: stretch;
    }
    input[type='number'] {
      width: 5rem;
    }
    /* Kept within the panel: a field shrinks rather than pushing past its edge. */
    select,
    input[type='text'] {
      min-width: 0;
      max-width: min(11rem, 60%);
    }
    .hint {
      margin: 0;
    }
    .order {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
    }
    .order li {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
  `,
})
export class DesignerInspector {
  /** The chosen component, when one is chosen. */
  readonly node = input<SheetLayoutNode | null>(null);
  /** Which way the box it is in goes; null for the sheet itself. */
  readonly parent = input<'row' | 'column' | null>(null);
  /** Whether the row it is in wraps; one that does not shares its width out with no wrapping point. */
  readonly parentWraps = input(true);
  /** The component's weight and the weights of all that fill its row; null when it does not fill a row. */
  readonly share = input<{ weight: number; total: number } | null>(null);
  readonly isSheet = input(false);
  /** What the sheet calls the chosen derived value or attribute without a display name. */
  readonly defaultName = input('');
  /** How many components are chosen. */
  readonly count = input(0);
  /** Whether the chosen components are in one box, so they can be grouped. */
  readonly canGroup = input(false);
  /** The stats the Stats part lists, in its order (abbreviations). */
  readonly stats = input<readonly string[]>([]);
  /** The attributes to set on the chosen component (null: back to the default). */
  readonly attributesChange = output<Record<string, unknown>>();
  /** The stats moved in the list: the Stats part's new order. */
  readonly statOrder = output<string[]>();
  readonly group = output<void>();
  readonly ungroup = output<void>();

  protected readonly valueOf = valueOf;
  protected readonly checkedOf = checkedOf;
  protected readonly hasColumns = hasColumns;
  protected readonly isNamedValue = isNamedValue;
  protected readonly minWidth = MIN_FIXED_WIDTH;
  protected readonly maxWidth = MAX_FIXED_WIDTH;
  protected readonly minHeight = MIN_FIXED_HEIGHT;
  protected readonly maxHeight = MAX_FIXED_HEIGHT;
  protected readonly maxWeight = MAX_WEIGHT;
  protected readonly maxText = MAX_LAYOUT_TEXT;
  protected readonly maxName = MAX_BOX_NAME;
  protected readonly maxLabel = MAX_PART_LABEL;
  protected readonly defaultMinWidth = String(MIN_SHARE_WIDTH);
  protected readonly columnChoices = Array.from({ length: MAX_BLOCK_COLUMNS }, (_, i) => i + 1);

  protected readonly statsReorder = new RowReorder('application/x-rrpg-sheet-stat', (from, to) =>
    this.statOrder.emit(moveItem([...this.stats()], from, to)),
  );

  /** A section of the sheet (or a skill group), which has a title; single stats, values and HP rows do not. */
  protected isSection(part: string): boolean {
    return (SHEET_SECTIONS as readonly string[]).includes(part) || isSkillsPart(part);
  }

  protected setWidthMode(mode: string): void {
    const node = this.node();
    this.attributesChange.emit({
      width:
        mode === 'content'
          ? { mode: 'content' }
          : mode === 'fixed'
            ? { mode: 'fixed', value: node?.width?.value ?? 240 }
            : null,
      ...(mode !== 'fill' ? { weight: null } : {}),
    });
  }

  protected setHeightMode(mode: string): void {
    const node = this.node();
    this.attributesChange.emit({
      height:
        mode === 'fill'
          ? { mode: 'fill' }
          : mode === 'fixed'
            ? { mode: 'fixed', value: node?.height?.value ?? 200 }
            : null,
    });
  }

  protected setPixels(what: 'width' | 'height', typed: string, min: number, max: number): void {
    const value = bounded(typed, min, max);
    if (value !== null) {
      this.attributesChange.emit({ [what]: { mode: 'fixed', value } });
    }
  }

  /** A share of a row as a whole percent. */
  protected percent(share: { weight: number; total: number }): number {
    return Math.round((100 * share.weight) / share.total);
  }

  protected setWeight(typed: string): void {
    const weight = bounded(typed, 1, MAX_WEIGHT);
    this.attributesChange.emit({ weight: weight === 1 ? null : weight });
  }

  protected setMinWidth(typed: string): void {
    this.attributesChange.emit({ minWidth: bounded(typed, 0, MAX_FIXED_WIDTH) });
  }

  protected setColumns(typed: string): void {
    const columns = Number(typed) || 0;
    this.attributesChange.emit({ columns: columns > 0 ? columns : null });
  }

  protected setChoice(what: string, value: string, standard: string): void {
    this.attributesChange.emit({ [what]: value === standard ? null : value });
  }

  protected setText(typed: string): void {
    const words = typed.trim();
    if (words) {
      this.attributesChange.emit({ text: words.slice(0, MAX_LAYOUT_TEXT) });
    }
  }
}
