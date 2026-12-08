import { Component, computed, Directive, input, output } from '@angular/core';
import { nextTab } from './tab-keys';

/** One tab of {@link Tabs}. */
export interface TabItem<T extends string = string> {
  readonly id: T;
  readonly label: string;
  /** The tooltip, if any. */
  readonly title?: string;
  /** Not to be chosen now (clicked or reached with the keys); {@link title} can say why. */
  readonly disabled?: boolean;
  /** Has changes not saved: marked with a dot, and said so to screen readers. */
  readonly changed?: boolean;
}

/**
 * A tab list over the part of a page it switches, which is marked with {@link TabPanel}. Only the selected tab is in
 * the Tab order; the arrow keys move to the next or previous tab (round from the last to the first), Home and End to
 * the first and the last, choosing it as a click does. The page keeps which tab is selected: a tab clicked or reached
 * is {@link chosen}, and the page selects it (or not).
 *
 * It looks as the tabs over a page do ({@code boxed}, see styles.css), smaller to fit many ({@code compact}), or as a
 * row of words with the selected one underlined ({@code underline}).
 */
@Component({
  selector: 'app-tabs',
  template: `
    <div
      class="tabs"
      [class.compact]="look() === 'compact'"
      [class.underline]="look() === 'underline'"
      role="tablist"
      [attr.aria-label]="label()"
    >
      @for (t of tabs(); track t.id; let i = $index) {
        <button
          type="button"
          role="tab"
          [id]="tabId(t.id)"
          [attr.aria-selected]="t.id === selected()"
          [attr.aria-controls]="panelId()"
          [tabindex]="t.id === selected() ? 0 : -1"
          [class.active]="t.id === selected()"
          [disabled]="!!t.disabled"
          [title]="t.title ?? ''"
          (click)="chosen.emit(t.id)"
          (keydown)="onKey($event, i)"
        >
          {{ t.label }}
          @if (t.changed) {
            <span class="changed" aria-hidden="true" title="Not saved"></span>
            <span class="sr-only">(not saved)</span>
          }
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    /* A dot after the label of a tab with changes not saved. */
    .changed {
      display: inline-block;
      width: 0.45em;
      height: 0.45em;
      margin-left: 0.3em;
      vertical-align: middle;
      border-radius: 50%;
      background: var(--accent);
    }
  `,
})
export class Tabs<T extends string = string> {
  readonly tabs = input.required<readonly TabItem<T>[]>();
  readonly selected = input.required<T>();
  /** Names the tab list for screen readers. */
  readonly label = input.required<string>();
  /** Starts the ids of the tabs ({@code <prefix>-tab-<id>}) and of the panel ({@code <prefix>-panel}). */
  readonly idPrefix = input.required<string>();
  readonly look = input<'boxed' | 'compact' | 'underline'>('boxed');

  /** A tab clicked, or reached with the keys. */
  readonly chosen = output<T>();

  protected readonly panelId = computed(() => panelId(this.idPrefix()));

  protected tabId(id: string): string {
    return tabId(this.idPrefix(), id);
  }

  protected onKey(event: KeyboardEvent, index: number): void {
    const tabs = this.tabs();
    const next = nextTab(event.key, index, tabs.length);
    if (next === null) {
      return;
    }
    event.preventDefault();
    const tab = tabs[next];
    if (tab.disabled) {
      return;
    }
    const list = (event.target as HTMLElement).parentElement;
    (list?.children[next] as HTMLElement | undefined)?.focus();
    this.chosen.emit(tab.id);
  }
}

/**
 * The part of a page that {@link Tabs} switch: {@code <div appTabPanel="settings" [tab]="tab()">}, with the tabs'
 * {@code idPrefix} and the tab selected, so it is named by that tab.
 */
@Directive({
  selector: '[appTabPanel]',
  host: {
    role: 'tabpanel',
    '[id]': 'panelId(appTabPanel())',
    '[attr.aria-labelledby]': 'tabId(appTabPanel(), tab())',
  },
})
export class TabPanel {
  /** The {@link Tabs.idPrefix} of the tabs over it. */
  readonly appTabPanel = input.required<string>();
  /** The tab selected, which it shows. */
  readonly tab = input.required<string>();

  protected readonly panelId = panelId;
  protected readonly tabId = tabId;
}

function panelId(prefix: string): string {
  return `${prefix}-panel`;
}

function tabId(prefix: string, id: string): string {
  return `${prefix}-tab-${id}`;
}
