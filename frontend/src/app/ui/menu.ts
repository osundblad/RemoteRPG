import {
  afterNextRender,
  booleanAttribute,
  Component,
  contentChildren,
  Directive,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { Icon } from './icon';
import { IconName } from './icons';
import { menuItemFor } from './menu-keys';
import { placeInViewport } from './viewport';

/** Tells the elements apart when there is more than one menu on a page. */
let nextMenuId = 0;

/** Room in pixels between the button and its list. */
const GAP = 4;

/** The list: a popover, where the browser has the Popover API (the tests' page has not). */
type PopoverElement = HTMLElement & { showPopover?: () => void; hidePopover?: () => void };

/**
 * A button that opens a list of actions under it, for what is seldom needed and so need not take room of its own
 * (e.g. a page's import and export): {@code <app-menu label="Import / Export"><button appMenuItem (click)="…">…}.
 *
 * The items are the page's own buttons, marked {@link MenuItem}; plain elements with the class {@code menu-heading}
 * name a group of them, {@code <div role="separator"></div>} draws a line between groups, and a {@code menu-note} is a
 * muted line about them. Items that pick one of a few values say which is picked ({@code [menuChecked]}). With
 * {@code iconOnly} the button shows its icon alone, as the board's tool buttons do, its words being its accessible
 * name. Choosing an item closes the menu, as do Escape (which gives the focus back to the button), Tab and a click
 * outside it. Down on the button opens it at the first item; Up and Down go round the items, Home and End to the first
 * and the last.
 *
 * The open list lies above everything (a popover, in the browser's top layer), so a panel that scrolls, as the board's
 * tools do, does not cut it off: under its button, or above it when there is no room below, and inside the window,
 * following the button as the page scrolls or the window resizes. It is hidden rather than taken out of the page when
 * closed, so an item keeps working after it is chosen: a {@code FileButton} item, whose file chooser answers once the
 * menu is closed.
 */
@Component({
  selector: 'app-menu',
  imports: [Icon],
  // The items, headings and separators are the page's elements, projected into the list: its styles must reach them.
  encapsulation: ViewEncapsulation.None,
  host: { '[class.icon-only]': 'iconOnly()' },
  template: `
    <button
      #trigger
      type="button"
      class="menu-trigger"
      [class.small]="!iconOnly()"
      [class.icon]="iconOnly()"
      aria-haspopup="menu"
      [attr.aria-label]="iconOnly() ? (buttonLabel() ?? label()) : null"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="panelId"
      [attr.title]="title()"
      (click)="toggle()"
      (keydown.arrowdown)="$event.preventDefault(); show()"
    >
      @if (iconOnly()) {
        @if (icon(); as name) {
          <app-icon [name]="name" />
        }
      } @else {
        @if (icon(); as name) {
          <app-icon [name]="name" [size]="16" />
        }
        {{ label() }}
        <app-icon class="menu-chevron" name="chevron-down" [size]="14" />
      }
    </button>
    <div
      #panel
      class="menu-panel floating"
      popover="manual"
      role="menu"
      tabindex="-1"
      [id]="panelId"
      [attr.aria-label]="label()"
      [hidden]="!open()"
      [style.top.px]="position().top"
      [style.left.px]="position().left"
      (keydown)="key($event)"
    >
      <ng-content />
    </div>
  `,
  styles: `
    app-menu {
      position: relative;
      display: inline-flex;
    }
    app-menu .menu-trigger {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    app-menu .menu-chevron {
      opacity: 0.8;
    }
    /* A popover, in the top layer above everything (no z-index needed), placed by the code: not the browser's inset
       and margin, nor its colors. */
    app-menu .menu-panel {
      position: fixed;
      inset: auto;
      margin: 0;
      display: flex;
      flex-direction: column;
      min-width: 14rem;
      max-height: 70vh;
      overflow: auto;
      padding: var(--space-xs);
      color: var(--text);
    }
    app-menu .menu-panel[hidden] {
      display: none;
    }
    /* The icon alone, in the middle of all the room it is given, however little. */
    app-menu.icon-only .menu-trigger {
      flex: 1;
      min-width: 0;
      justify-content: center;
      padding-inline: 0;
    }
    app-menu [role='menuitem'],
    app-menu [role='menuitemradio'] {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-xs) var(--space-md);
      border: none;
      border-radius: var(--radius);
      background: none;
      color: inherit;
      font-size: var(--text-sm);
      text-align: left;
      white-space: nowrap;
    }
    app-menu [role='menuitem']:hover:not(:disabled),
    app-menu [role='menuitem']:focus-visible,
    app-menu [role='menuitemradio']:hover:not(:disabled),
    app-menu [role='menuitemradio']:focus-visible {
      background: var(--tint);
    }
    /* The picked value's check mark, and room for it on the others, so their words line up. */
    app-menu [role='menuitemradio']::before {
      content: '';
      flex: 0 0 1rem;
      text-align: center;
    }
    app-menu [role='menuitemradio'][aria-checked='true']::before {
      content: '✓';
      color: var(--accent);
    }
    app-menu .menu-note {
      margin: var(--space-xs) 0 0;
      padding: var(--space-2xs) var(--space-md);
      color: var(--muted);
      font-size: var(--text-xs);
    }
    app-menu [role='group'] {
      display: flex;
      flex-direction: column;
    }
    app-menu .menu-heading {
      margin: var(--space-xs) 0 0;
      padding: var(--space-2xs) var(--space-md);
      color: var(--muted);
      font-size: var(--text-xs);
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    app-menu [role='separator'] {
      height: 1px;
      margin: var(--space-xs) 0;
      background: var(--border);
    }
  `,
})
export class Menu {
  /** The button's words, and the list's accessible name. */
  readonly label = input.required<string>();
  /** An icon before the words. */
  readonly icon = input<IconName | null>(null);
  /** The button's tooltip. */
  readonly title = input<string | null>(null);
  /** Shows the icon alone on the button, the words being its accessible name (and the list's). */
  readonly iconOnly = input(false, { transform: booleanAttribute });
  /** With {@link iconOnly}, the button's accessible name when it says more than the list's, e.g. the value picked. */
  readonly buttonLabel = input<string | null>(null);
  /** Which edge of the button the list lines up with: its right (the default, for a button at a bar's end) or left. */
  readonly align = input<'start' | 'end'>('end');

  /** Whether the list is shown. */
  readonly open = signal(false);
  protected readonly panelId = `menu-${nextMenuId++}`;
  /** Where the open list lies in the window, in pixels. */
  protected readonly position = signal({ top: 0, left: 0 });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild.required<ElementRef<PopoverElement>>('panel');
  private readonly items = contentChildren(MenuItem, { descendants: true, read: ElementRef });
  /** Whether the list is in the top layer now. */
  private popped = false;

  constructor() {
    // Only an open menu listens to the page: for a click outside it, and to follow its button. Closed, it leaves the
    // top layer.
    effect((onCleanup) => {
      if (!this.open()) {
        return;
      }
      const onClick = (event: MouseEvent) => {
        if (!this.host.contains(event.target as Node)) {
          this.open.set(false);
        }
      };
      const follow = () => this.place();
      document.addEventListener('click', onClick);
      window.addEventListener('resize', follow);
      window.addEventListener('scroll', follow, true);
      onCleanup(() => {
        document.removeEventListener('click', onClick);
        window.removeEventListener('resize', follow);
        window.removeEventListener('scroll', follow, true);
        this.unpop();
      });
    });
  }

  protected toggle(): void {
    if (this.open()) {
      this.open.set(false);
    } else {
      this.show();
    }
  }

  /** Opens the list with its first item in focus, so the arrow keys go on from there. */
  show(): void {
    this.open.set(true);
    // The list is shown at the next render, where it goes to the top layer and under its button; an element hidden
    // cannot take the focus.
    afterNextRender(() => this.pop(), { injector: this.injector });
    setTimeout(() => this.enabledItems()[0]?.focus());
  }

  /** Closes the list; with {@code focusButton}, the focus goes back to the button that opened it. */
  close(focusButton = false): void {
    this.open.set(false);
    if (focusButton) {
      this.trigger().nativeElement.focus();
    }
  }

  protected key(event: KeyboardEvent): void {
    const to = menuItemFor(event.key, this.enabledItems());
    if (to) {
      event.preventDefault();
      to.focus();
    } else if (event.key === 'Escape') {
      // The menu's Escape: not the page's too (which may, e.g., forget a choice).
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    } else if (event.key === 'Tab') {
      this.close();
    }
  }

  /** Puts the open list in the top layer, and under its button. */
  private pop(): void {
    if (!this.open()) {
      return;
    }
    if (!this.popped) {
      this.panel().nativeElement.showPopover?.();
      this.popped = true;
    }
    this.place();
  }

  private unpop(): void {
    if (this.popped) {
      this.panel().nativeElement.hidePopover?.();
      this.popped = false;
    }
  }

  /**
   * Under the button, lined up with its right edge or, with {@code align} start, its left; above it when there is no
   * room below, and always inside the window.
   */
  private place(): void {
    const panel = this.panel().nativeElement;
    const button = this.trigger().nativeElement.getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    this.position.set(
      placeInViewport(
        { width, height },
        {
          left: this.align() === 'start' ? button.left : button.right - width,
          top: { after: button.bottom + GAP, before: button.top - height - GAP },
        },
      ),
    );
  }

  private enabledItems(): HTMLElement[] {
    return this.items()
      .map((item) => item.nativeElement as HTMLButtonElement)
      .filter((item) => !item.disabled);
  }
}

/**
 * One action of a {@link Menu}: {@code <button appMenuItem (click)="…">}. Reached by the arrow keys rather than Tab,
 * and choosing it closes the menu. One of a few values to pick from says whether it is the one picked
 * ({@code [menuChecked]}): a check mark before it, and a radio item for screen readers.
 */
@Directive({
  selector: 'button[appMenuItem]',
  host: {
    '[attr.role]': "menuChecked() === null ? 'menuitem' : 'menuitemradio'",
    '[attr.aria-checked]': 'menuChecked()',
    type: 'button',
    tabindex: '-1',
    '(click)': 'menu.close()',
  },
})
export class MenuItem {
  /** Whether this value is the one picked; null for an action rather than a value. */
  readonly menuChecked = input<boolean | null>(null);
  protected readonly menu = inject(Menu);
}
