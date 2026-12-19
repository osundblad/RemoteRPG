import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { BoardStore } from '../../core/board.store';
import { ALL_TOOLS, BoardTool, TOOL_INFO, ToolSide } from '../../core/board-tools';
import { ToolSwitch } from '../../core/tool-switch';
import { readString, write } from '../../core/storage';
import { Icon } from '../../ui/icon';
import { placeInViewport } from '../../ui/viewport';

/** The space between the "+" and its menu. */
const GAP = 6;

/** Where this browser keeps whether "Also in my new campaigns" is ticked: "false" once unticked. */
export const ALSO_NEW_KEY = 'rrpg.toolsAlsoInNewCampaigns';

/**
 * The "+" at the end of a strip of section icons, the GM's (not in Player view), while the campaign has a tool of that
 * side off: a menu of those tools, each with its icon, name and what it is for, turned on for the campaign with a click.
 * "Also in my new campaigns", ticked to start with and remembered in this browser, adds a tool turned on here to those
 * the GM's new campaigns start with. Tools are turned off on the Campaign page, which never takes them from those.
 */
@Component({
  selector: 'app-tools-menu',
  imports: [Icon],
  host: {
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
    '(keydown.escape)': 'close(true)',
  },
  template: `
    @if (store.seesAsGm() && offTools().length) {
      <button
        #plus
        type="button"
        class="plus"
        aria-label="Turn on a tool"
        aria-haspopup="dialog"
        title="Turn on a tool: more sections for this campaign"
        [attr.aria-expanded]="open()"
        (click)="toggle()"
      >
        <app-icon name="plus" [size]="20" />
      </button>
      @if (open()) {
        <div
          #menu
          class="menu floating"
          role="dialog"
          aria-label="Turn on a tool"
          [style.left.px]="position().left"
          [style.top.px]="position().top"
        >
          <h3>Turn on a tool</h3>
          <p class="hint">For everybody in this campaign. Turn tools off on the Campaign page.</p>
          <ul>
            @for (tool of offTools(); track tool) {
              <li>
                <button type="button" class="tool" (click)="turnOn(tool)">
                  <app-icon [name]="info[tool].icon" [size]="16" />
                  <span class="words">
                    <span class="name">{{ info[tool].label }}</span>
                    <span class="hint">{{ info[tool].purpose }}</span>
                  </span>
                </button>
              </li>
            }
          </ul>
          <label class="field check also">
            <input type="checkbox" [checked]="alsoNew()" (change)="setAlsoNew($event)" />
            Also in my new campaigns
          </label>
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .plus {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: var(--space-sm);
      border-color: transparent;
      background: none;
      color: var(--muted);
    }
    .plus:hover,
    .plus[aria-expanded='true'] {
      color: var(--text);
    }
    .menu {
      position: fixed;
      z-index: var(--z-header);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      width: 22rem;
      max-height: calc(100vh - 2 * var(--space-md));
      overflow-y: auto;
      padding: var(--space-md);
    }
    h3,
    p {
      margin: 0;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    button.tool {
      display: flex;
      align-items: flex-start;
      gap: var(--space-sm);
      width: 100%;
      border-color: transparent;
      background: none;
      text-align: left;
    }
    button.tool:hover {
      background: var(--tint);
    }
    button.tool app-icon {
      flex-shrink: 0;
      margin-top: 2px;
      color: var(--muted);
    }
    .words {
      display: flex;
      flex-direction: column;
    }
    .name {
      font-weight: 600;
    }
    .also {
      padding-top: var(--space-sm);
      border-top: 1px solid var(--tint);
    }
  `,
})
export class ToolsMenu {
  /** Which strip the "+" is at the end of; the menu opens towards the board. */
  readonly side = input.required<ToolSide>();

  protected readonly store = inject(BoardStore);
  protected readonly switcher = inject(ToolSwitch);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly plus = viewChild<ElementRef<HTMLButtonElement>>('plus');
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');

  /** The tools of this side the campaign has off, which the menu offers. */
  protected readonly offTools = computed(() =>
    ALL_TOOLS.filter((tool) => TOOL_INFO[tool].side === this.side() && !this.switcher.has(tool)),
  );
  protected readonly info = TOOL_INFO;
  protected readonly open = signal(false);
  /**
   * Whether a tool turned on here is added to the GM's new campaigns too: ticked to start with, and as the GM left it
   * in this browser after.
   */
  protected readonly alsoNew = signal(readString(ALSO_NEW_KEY) !== 'false');
  protected readonly position = signal({ left: 0, top: 0 });

  protected toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    this.open.set(true);
    afterNextRender(() => this.place(), { injector: this.injector });
  }

  /** Closes the menu; with {@code focus}, the focus goes back to the "+" (Escape). */
  close(focus = false): void {
    if (!this.open()) {
      return;
    }
    this.open.set(false);
    if (focus) {
      this.plus()?.nativeElement.focus();
    }
  }

  /** Turns the tool on; the menu closes once this side has none left to offer. */
  protected turnOn(tool: BoardTool): void {
    this.switcher.turnOn(tool, this.alsoNew());
    if (!this.offTools().some((t) => t !== tool)) {
      this.close();
    }
  }

  protected setAlsoNew(event: Event): void {
    const on = (event.target as HTMLInputElement).checked;
    this.alsoNew.set(on);
    write(ALSO_NEW_KEY, String(on));
  }

  protected onDocumentPointerDown(event: PointerEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }

  /** Beside the "+", towards the board: to its right on the left strip, to its left on the right one. */
  private place(): void {
    const plus = this.plus()?.nativeElement;
    const menu = this.menu()?.nativeElement;
    if (!plus || !menu) {
      return;
    }
    const rect = plus.getBoundingClientRect();
    const width = menu.offsetWidth;
    const left = this.side() === 'left' ? rect.right + GAP : rect.left - width - GAP;
    this.position.set(
      placeInViewport({ width, height: menu.offsetHeight }, { left, top: rect.top }),
    );
  }
}
