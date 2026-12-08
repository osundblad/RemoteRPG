import {
  Component,
  contentChildren,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { Icon } from './icon';
import { IconName } from './icons';

/** Tells the elements apart when there is more than one menu on a page. */
let nextMenuId = 0;

/**
 * A button that opens a list of actions under it, for what is seldom needed and so need not take room of its own
 * (e.g. a page's import and export): {@code <app-menu label="Import / Export"><button appMenuItem (click)="…">…}.
 *
 * The items are the page's own buttons, marked {@link MenuItem}; plain elements with the class {@code menu-heading}
 * name a group of them, and {@code <div role="separator"></div>} draws a line between groups. Choosing an item closes
 * the menu, as do Escape (which gives the focus back to the button), Tab and a click outside it. Down on the button
 * opens it at the first item; Up and Down go round the items, Home and End to the first and the last.
 *
 * The list is hidden rather than taken out of the page when closed, so an item keeps working after it is chosen: a
 * {@code FileButton} item, whose file chooser answers once the menu is closed.
 */
@Component({
  selector: 'app-menu',
  imports: [Icon],
  // The items, headings and separators are the page's elements, projected into the list: its styles must reach them.
  encapsulation: ViewEncapsulation.None,
  template: `
    <button
      #trigger
      type="button"
      class="small menu-trigger"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="panelId"
      [attr.title]="title()"
      (click)="toggle()"
      (keydown.arrowdown)="$event.preventDefault(); show()"
    >
      @if (icon(); as name) {
        <app-icon [name]="name" [size]="16" />
      }
      {{ label() }}
      <app-icon class="menu-chevron" name="chevron-down" [size]="14" />
    </button>
    <div
      class="menu-panel floating"
      role="menu"
      tabindex="-1"
      [id]="panelId"
      [class.start]="align() === 'start'"
      [attr.aria-label]="label()"
      [hidden]="!open()"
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
    app-menu .menu-panel {
      position: absolute;
      top: calc(100% + var(--space-xs));
      right: 0;
      z-index: var(--z-menu);
      display: flex;
      flex-direction: column;
      min-width: 14rem;
      max-height: 70vh;
      overflow: auto;
      padding: var(--space-xs);
    }
    app-menu .menu-panel.start {
      right: auto;
      left: 0;
    }
    app-menu .menu-panel[hidden] {
      display: none;
    }
    app-menu [role='menuitem'] {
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
    app-menu [role='menuitem']:focus-visible {
      background: var(--tint);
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
  /** Which edge of the button the list lines up with: its right (the default, for a button at a bar's end) or left. */
  readonly align = input<'start' | 'end'>('end');

  /** Whether the list is shown. */
  readonly open = signal(false);
  protected readonly panelId = `menu-${nextMenuId++}`;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly items = contentChildren(MenuItem, { descendants: true, read: ElementRef });

  constructor() {
    // Only an open menu listens to the page, for a click outside it.
    effect((onCleanup) => {
      if (!this.open()) {
        return;
      }
      const onClick = (event: MouseEvent) => {
        if (!this.host.contains(event.target as Node)) {
          this.open.set(false);
        }
      };
      document.addEventListener('click', onClick);
      onCleanup(() => document.removeEventListener('click', onClick));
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
    // The list is shown at the next render; an element hidden cannot take the focus.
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
    const items = this.enabledItems();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to =
      event.key === 'ArrowDown'
        ? (at + 1) % items.length
        : event.key === 'ArrowUp'
          ? (at - 1 + items.length) % items.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? items.length - 1
              : null;
    if (to !== null && items.length) {
      event.preventDefault();
      items[to].focus();
    } else if (event.key === 'Escape') {
      // The menu's Escape: not the page's too (which may, e.g., forget a choice).
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    } else if (event.key === 'Tab') {
      this.close();
    }
  }

  private enabledItems(): HTMLElement[] {
    return this.items()
      .map((item) => item.nativeElement as HTMLButtonElement)
      .filter((item) => !item.disabled);
  }
}

/**
 * One action of a {@link Menu}: {@code <button appMenuItem (click)="…">}. Reached by the arrow keys rather than Tab,
 * and choosing it closes the menu.
 */
@Directive({
  selector: 'button[appMenuItem]',
  host: { role: 'menuitem', type: 'button', tabindex: '-1', '(click)': 'menu.close()' },
})
export class MenuItem {
  protected readonly menu = inject(Menu);
}
