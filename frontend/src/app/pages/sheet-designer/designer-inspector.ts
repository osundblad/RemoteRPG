import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';
import { SheetLayoutNode, StatModifierStyle } from '../../core/models';
import {
  hasChangedValues,
  hasColumns,
  isNamedValue,
  isSkillsPart,
  looksOf,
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
import { ModifierStylePicker } from '../../board/panels/sheet/modifier-style-picker';
import { InfoTip } from '../../ui/info-tip';
import { moveItem, ReorderHandle, ReorderRow, RowReorder } from '../../ui/row-reorder';
import { SegmentedControl, SegmentOption } from '../../ui/segmented-control';
import { DesignerLayout } from './designer-layout';

/** A number typed in, rounded and kept within the bounds; null when nothing usable was typed. */
function bounded(typed: string, min: number, max: number): number | null {
  const n = Math.round(Number(typed));
  return typed.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}

/** One group of the properties: what it is called, the key its open state is remembered by, and whether it starts open. */
interface PropertyGroup {
  readonly name: string;
  readonly key: string;
  readonly open: boolean;
}

/** The groups, from what is changed most to what is changed least; Advanced starts folded. */
const GROUPS = {
  layout: { name: 'Layout', key: 'properties:layout', open: true },
  arrangement: { name: 'Arrangement', key: 'properties:arrangement', open: true },
  appearance: { name: 'Appearance', key: 'properties:appearance', open: true },
  advanced: { name: 'Advanced', key: 'properties:advanced', open: false },
} as const satisfies Record<string, PropertyGroup>;

/** The choices of a box's direction. */
const ORIENTATIONS: readonly SegmentOption<'column' | 'row'>[] = [
  {
    value: 'column',
    label: 'In a column',
    title: 'In a column: one below the other, each as wide as the box unless it says otherwise',
    icon: 'column-box',
  },
  {
    value: 'row',
    label: 'In a row',
    title:
      'In a row: side by side, sharing the width by their weights; they wrap onto the next line when there is no room',
    icon: 'row-box',
  },
];
const FRAMES: readonly SegmentOption<string>[] = [
  { value: 'none', label: 'None', text: 'None', title: 'No frame' },
  { value: 'line', label: 'Line', text: 'Line', title: 'A line round the box' },
  { value: 'filled', label: 'Filled', text: 'Filled', title: 'The box filled, as a card' },
];
const GAPS: readonly SegmentOption<string>[] = [
  { value: 'none', label: 'None', text: '0', title: 'No room between the components' },
  { value: 'small', label: 'Small', text: 'S', title: 'A small gap between the components' },
  { value: 'normal', label: 'Normal', text: 'M', title: 'A normal gap between the components' },
  { value: 'large', label: 'Large', text: 'L', title: 'A large gap between the components' },
];
const VALUE_SIDES: readonly SegmentOption<string>[] = [
  {
    value: 'right',
    label: 'Right',
    text: 'Right',
    title: 'The value at the right end of the line',
  },
  { value: 'left', label: 'Left', text: 'Left', title: 'The value right after the name' },
  { value: 'below', label: 'Below', text: 'Below', title: 'The value under the name' },
];
const STATS_LOOKS: readonly SegmentOption<string>[] = [
  {
    value: 'boxes',
    label: 'Boxes',
    text: 'Boxes',
    title: 'Each stat in a box, its abbreviation over its value',
  },
  {
    value: 'rows',
    label: 'Rows',
    text: 'Rows',
    title: 'A stat a line, its name and its value, as the skills',
  },
  {
    value: 'compact',
    label: 'Compact',
    text: 'Compact',
    title: 'The abbreviations and values inline, as many on a line as fit',
  },
];
const HP_LOOKS: readonly SegmentOption<string>[] = [
  {
    value: 'table',
    label: 'Table',
    text: 'Table',
    title: 'A line each, with the AP and hit roll columns',
  },
  {
    value: 'bars',
    label: 'Bars',
    text: 'Bars',
    title: 'A bar each, filled as far as the current HP',
  },
  {
    value: 'compact',
    label: 'Compact',
    text: 'Compact',
    title: 'The HP inline, without the AP and hit roll columns',
  },
  { value: 'boxes', label: 'Boxes', text: 'Boxes', title: 'Each in a box, its name over its HP' },
];
const FIELDS_LOOKS: readonly SegmentOption<string>[] = [
  { value: 'flow', label: 'Side by side', text: 'Side by side', title: 'As many on a line as fit' },
  { value: 'list', label: 'List', text: 'List', title: 'One a line, the value at the right' },
  {
    value: 'boxes',
    label: 'Boxes',
    text: 'Boxes',
    title: 'Each in a box, its name over its value',
  },
];
const GEAR_LOOKS: readonly SegmentOption<string>[] = [
  { value: 'list', label: 'List', text: 'List', title: 'A line each, with what it does' },
  {
    value: 'names',
    label: 'Names',
    text: 'Names',
    title: 'Only the names; what each does shows on hover',
  },
  {
    value: 'chips',
    label: 'Chips',
    text: 'Chips',
    title: 'Side by side, a click turns one on or off',
  },
];
const RESOURCE_LOOKS: readonly SegmentOption<string>[] = [
  {
    value: 'rows',
    label: 'Rows',
    text: 'Rows',
    title: 'A line each: pips up to 10, else how much of the max, with − and +',
  },
  {
    value: 'bars',
    label: 'Bars',
    text: 'Bars',
    title: 'A bar each, filled as far as what is left',
  },
  {
    value: 'compact',
    label: 'Compact',
    text: 'Compact',
    title: 'The names and amounts inline, as many on a line as fit',
  },
];
/** The choices of each kind of part with looks, by the first (usual) look of the kind. */
const LOOK_OPTIONS: Record<string, readonly SegmentOption<string>[]> = {
  boxes: STATS_LOOKS,
  table: HP_LOOKS,
  flow: FIELDS_LOOKS,
  list: GEAR_LOOKS,
  rows: RESOURCE_LOOKS,
};
const TEXT_STYLES: readonly SegmentOption<string>[] = [
  { value: 'heading', label: 'Heading', text: 'Heading', title: 'Large and bold, as a title' },
  { value: 'label', label: 'Label', text: 'Label', title: 'As the names on the sheet' },
  { value: 'note', label: 'Note', text: 'Note', title: 'Small and muted, as a remark' },
];

/** How a box aligns its components across its direction; the ends are named by the direction. */
function alignments(orientation: 'row' | 'column'): readonly SegmentOption<string>[] {
  const [start, end] = orientation === 'row' ? ['Top', 'Bottom'] : ['Left', 'Right'];
  return [
    { value: 'start', label: start, text: start, title: `Lined up at the ${start.toLowerCase()}` },
    { value: 'center', label: 'Center', text: 'Center', title: 'Lined up in the middle' },
    { value: 'end', label: end, text: end, title: `Lined up at the ${end.toLowerCase()}` },
    { value: 'stretch', label: 'Stretch', text: 'Stretch', title: 'Each as large as the largest' },
  ];
}

/**
 * The sheet designer's properties of the chosen component, as in Android Studio, in groups that fold: Layout (width
 * and height, and a filling part's share of its row), Arrangement (a box's direction, gap, alignment and wrapping),
 * Appearance (a box's title and frame; a part's item columns, title, display name and where its value is, the stats'
 * order; a text's style and words) and Advanced, folded at first (the weight and wrapping point in a row, a box's name
 * in the outline). Only what applies is shown; the why of a setting is in its tip. Each change goes to the page as
 * the attributes to set (null: back to the default). Which groups are open is remembered ({@link DesignerLayout}).
 */
@Component({
  selector: 'app-designer-inspector',
  imports: [
    InfoTip,
    ModifierStylePicker,
    NgTemplateOutlet,
    ReorderRow,
    ReorderHandle,
    SegmentedControl,
  ],
  template: `
    <ng-template #fold let-group let-body="body">
      <details
        class="group"
        [open]="layout.isOpen(group.key, group.open)"
        (toggle)="toggled(group, $event)"
      >
        <summary>{{ group.name }}</summary>
        <div class="body"><ng-container *ngTemplateOutlet="body" /></div>
      </details>
    </ng-template>

    @if (count() > 1) {
      @if (!canGroup()) {
        <p class="hint">Only components in the same box can be grouped.</p>
      }
      <p class="hint">Choose one component to see its properties.</p>
    } @else if (node(); as n) {
      @if (!isSheet()) {
        <ng-container
          *ngTemplateOutlet="fold; context: { $implicit: groups.layout, body: layoutGroup }"
        />
      }
      @if (n.kind === 'box') {
        <ng-container
          *ngTemplateOutlet="
            fold;
            context: { $implicit: groups.arrangement, body: arrangementGroup }
          "
        />
      }
      @if (hasAppearance(n)) {
        <ng-container
          *ngTemplateOutlet="fold; context: { $implicit: groups.appearance, body: appearanceGroup }"
        />
      }
      @if (hasAdvanced(n)) {
        <ng-container
          *ngTemplateOutlet="fold; context: { $implicit: groups.advanced, body: advancedGroup }"
        />
      }

      <ng-template #layoutGroup>
        <label>
          <span class="name">
            Width
            <app-info-tip tipId="inspector-width" label="About the width" [text]="widthTip()" />
          </span>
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
        @if (parent() === 'row' && (n.width?.mode ?? 'fill') === 'fill') {
          @if (share(); as s) {
            <p class="hint share">
              {{ s.weight }} of the row's {{ s.total }} {{ s.total === 1 ? 'share' : 'shares' }} ({{
                percent(s)
              }}%)
              <app-info-tip tipId="inspector-share" label="About the share" [text]="shareTip()" />
            </p>
          }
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
      </ng-template>

      <ng-template #arrangementGroup>
        @if (n.kind === 'box') {
          <div class="setting">
            <span class="name">Components</span>
            <app-segmented-control
              label="Components"
              [options]="orientations"
              [value]="n.orientation"
              (picked)="attributesChange.emit({ orientation: $event })"
            />
          </div>
          <div class="setting">
            <span class="name">Gap</span>
            <app-segmented-control
              label="Gap"
              [options]="gaps"
              [value]="n.gap ?? 'normal'"
              (picked)="setChoice('gap', $event, 'normal')"
            />
          </div>
          <div class="setting stacked">
            <span class="name">Align</span>
            <app-segmented-control
              label="Align"
              [options]="alignments(n.orientation)"
              [value]="n.align ?? 'start'"
              (picked)="setChoice('align', $event, 'start')"
            />
          </div>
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
        }
      </ng-template>

      <ng-template #appearanceGroup>
        @if (n.kind === 'box') {
          <label>
            Title
            <input
              type="text"
              [maxLength]="maxText"
              [value]="n.title ?? ''"
              (change)="attributesChange.emit({ title: valueOf($event).trim() || null })"
            />
          </label>
          <div class="setting">
            <span class="name">Frame</span>
            <app-segmented-control
              label="Frame"
              [options]="frames"
              [value]="n.frame ?? 'none'"
              (picked)="setChoice('frame', $event, 'none')"
            />
          </div>
        } @else if (n.kind === 'part') {
          <!-- Compact stats and gear chips flow inline, as many on a line as fit, so they have no columns. -->
          @if (hasColumns(n.part) && n.look !== 'compact' && n.look !== 'chips') {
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
          @if (looksOf(n.part); as looks) {
            @if (looks.length) {
              <div class="setting stacked">
                <span class="name">Look</span>
                <app-segmented-control
                  label="Look"
                  [options]="lookOptions[looks[0]]"
                  [value]="n.look ?? looks[0]"
                  (picked)="setChoice('look', $event, looks[0])"
                />
              </div>
            }
          }
          @if (hasChangedValues(n.part)) {
            <app-modifier-style-picker
              label="Changed values"
              [value]="n.modifierStyle ?? campaignStyle()"
              (valueChange)="attributesChange.emit({ modifierStyle: $event })"
            >
              <app-info-tip
                tipId="inspector-changed-values"
                label="About changed values"
                text="How this component shows a value changed by gear or for a while, as 16 lowered to 12 is shown here. Until you choose, the campaign's way."
              />
            </app-modifier-style-picker>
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
            <div class="setting">
              <span class="name">Value</span>
              <app-segmented-control
                label="Value"
                [options]="valueSides"
                [value]="n.valueAlign ?? 'right'"
                (picked)="setChoice('valueAlign', $event, 'right')"
              />
            </div>
          }
          @if (n.part === 'stats' && stats().length > 1) {
            <p class="hint">
              The order of the stats
              <app-info-tip
                tipId="inspector-stats-order"
                label="About the order"
                text="Drag a stat, or move it with Alt and the arrow keys; those placed on their own leave the list."
              />
            </p>
            <ul class="plain-list order" aria-label="Order of the stats">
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
        } @else if (n.kind === 'text') {
          <div class="setting">
            <span class="name">Style</span>
            <app-segmented-control
              label="Style"
              [options]="textStyles"
              [value]="n.style ?? 'label'"
              (picked)="attributesChange.emit({ style: $event })"
            />
          </div>
          <label class="stacked">
            Text
            <textarea
              rows="3"
              [maxLength]="maxText"
              [value]="n.text"
              (change)="setText(valueOf($event))"
            ></textarea>
          </label>
        }
      </ng-template>

      <ng-template #advancedGroup>
        @if (parent() === 'row' && !isSheet()) {
          <label>
            Weight
            <input
              type="number"
              min="1"
              [max]="maxWeight"
              [disabled]="(n.width?.mode ?? 'fill') !== 'fill'"
              [title]="weightTitle()"
              [value]="n.weight ?? 1"
              (change)="setWeight(valueOf($event))"
            />
          </label>
          <label>
            Wraps below
            <span class="unit">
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
            </span>
          </label>
        }
        @if (n.kind === 'box' && !isSheet()) {
          <label>
            <span class="name">
              Name
              <app-info-tip
                tipId="inspector-name"
                label="About the name"
                text="Only in the outline, to tell the boxes apart; the sheet does not show it."
              />
            </span>
            <input
              type="text"
              [maxLength]="maxName"
              placeholder="As the outline calls it"
              [value]="n.name ?? ''"
              (change)="attributesChange.emit({ name: valueOf($event).trim() || null })"
            />
          </label>
        }
      </ng-template>
    } @else {
      <p class="hint">Choose a component on the sheet or in the outline to see its properties.</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    details.group {
      border-top: 1px solid var(--border);
    }
    details.group:first-of-type {
      border-top: none;
    }
    summary {
      padding: var(--space-xs) 0;
      color: var(--muted);
      font-size: var(--text-xs);
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      cursor: pointer;
    }
    summary:hover {
      color: var(--text);
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding-bottom: var(--space-sm);
    }
    label,
    .setting {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-xs);
    }
    .setting app-segmented-control {
      flex: 0 1 min(11rem, 65%);
    }
    .setting.stacked,
    label.stacked {
      flex-direction: column;
      align-items: stretch;
    }
    .setting.stacked app-segmented-control {
      flex: none;
    }
    .name {
      display: inline-flex;
      align-items: center;
    }
    label.check {
      justify-content: flex-start;
    }
    input[type='number'] {
      width: 5rem;
    }
    .unit {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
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
  /** How the campaign shows changed values: what a component shows them as until it has a way of its own. */
  readonly campaignStyle = input<StatModifierStyle>('CHEVRON');
  /** The attributes to set on the chosen component (null: back to the default). */
  readonly attributesChange = output<Record<string, unknown>>();
  /** The stats moved in the list: the Stats part's new order. */
  readonly statOrder = output<string[]>();

  /** Which groups are open, shared with the page and remembered in this browser. */
  protected readonly layout = inject(DesignerLayout);
  protected readonly groups = GROUPS;
  protected readonly orientations = ORIENTATIONS;
  protected readonly frames = FRAMES;
  protected readonly gaps = GAPS;
  protected readonly valueSides = VALUE_SIDES;
  protected readonly lookOptions = LOOK_OPTIONS;
  protected readonly looksOf = looksOf;
  protected readonly hasChangedValues = hasChangedValues;
  protected readonly textStyles = TEXT_STYLES;
  protected readonly alignments = alignments;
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

  /** What the width's settings mean where the component is. */
  protected readonly widthTip = computed(() =>
    this.parent() === 'row'
      ? "Fill shares the row's room by weight (in Advanced); As its content is as wide as it needs; Fixed is so many pixels."
      : 'In a column every part is as wide as the column; weights work in rows.',
  );
  /** What happens to a filling part's share when the row is narrow. */
  protected readonly shareTip = computed(() =>
    this.parentWraps()
      ? 'A share narrower than Wraps below (in Advanced) goes onto a line of its own, as in the narrow Sheet panel.'
      : 'The row does not wrap, so its parts share its width however narrow it is.',
  );
  /** What the weight does, or why it does nothing. */
  protected readonly weightTitle = computed(() =>
    (this.node()?.width?.mode ?? 'fill') === 'fill'
      ? "Its share of the row's room, against the others that fill it"
      : "A weight shares out a row's room among the parts that fill it; this one does not fill",
  );

  /** A group folded or opened by the GM, remembered for the next component and the next visit. */
  protected toggled(group: PropertyGroup, event: Event): void {
    this.layout.setOpen(group.key, (event.target as HTMLDetailsElement).open, group.open);
  }

  /** Whether the component has anything to show in Appearance: a box, a text, or a part with a setting of its own. */
  protected hasAppearance(node: SheetLayoutNode): boolean {
    return node.kind === 'box' || node.kind === 'text'
      ? !this.isSheet() || node.kind === 'box'
      : node.kind === 'part' &&
          (hasColumns(node.part) ||
            this.isSection(node.part) ||
            isNamedValue(node.part) ||
            hasChangedValues(node.part) ||
            looksOf(node.part).length > 0 ||
            (node.part === 'stats' && this.stats().length > 1));
  }

  /** Whether the component has anything to show in Advanced: a weight in a row, or a box's name. */
  protected hasAdvanced(node: SheetLayoutNode): boolean {
    return !this.isSheet() && (this.parent() === 'row' || node.kind === 'box');
  }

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
