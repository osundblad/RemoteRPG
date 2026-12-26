import { Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { Icon } from '../../ui/icon';
import { menuItemFor } from '../../ui/menu-keys';

/**
 * The home page's menu in the upper right corner, beside Help: "Sign in" for a guest, the user's name once signed
 * in. It opens what the page puts in it. For a guest, a panel (a disclosure) with the ways to sign in, as it explains
 * them and links the terms. Signed in, with {@link menu}, a menu of commands built like the board's name menu: its
 * items take the focus, Up and Down go round them, Home and End to the first and the last, Tab leaves it, and choosing
 * one closes it. Escape, a press outside it or opening it again closes either.
 */
@Component({
  selector: 'app-account-menu',
  imports: [Icon],
  host: {
    '(document:pointerdown)': 'pressedSomewhere($event)',
    '(keydown.escape)': 'closeFromKey($event)',
  },
  template: `
    <button
      #trigger
      type="button"
      class="trigger"
      aria-controls="account-menu-panel"
      [attr.aria-expanded]="open()"
      [attr.aria-haspopup]="menu() ? 'menu' : null"
      (click)="toggle()"
    >
      <app-icon name="player" [size]="20" />
      <span class="label">{{ label() }}</span>
      <app-icon [name]="open() ? 'chevron-up' : 'chevron-down'" [size]="16" />
    </button>
    <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- the keys come from its items, which take the focus -->
    <div
      #panel
      id="account-menu-panel"
      class="panel floating"
      [class.menu]="menu()"
      [attr.role]="menu() ? 'menu' : 'region'"
      [attr.aria-label]="label()"
      [hidden]="!open()"
      (keydown)="menuKey($event)"
      (click)="chosen($event)"
    >
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
    }
    .trigger {
      display: inline-flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm) var(--space-md);
      border-radius: var(--radius-lg);
      background: color-mix(in srgb, var(--panel) 80%, transparent);
      border: 1px solid var(--border-strong);
      font-size: var(--text-md);
    }
    .label {
      max-width: 14rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .panel {
      position: absolute;
      right: 0;
      top: calc(100% + var(--space-xs));
      z-index: var(--z-dropdown);
      width: min(22rem, 90vw);
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
      padding: var(--space-lg);
      background: var(--panel); /* solid: the page's text would show through its small print */
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-popover);
    }
    .panel[hidden] {
      display: none;
    }
    /* A menu: as narrow as its items, which fill its width; a rule between groups, a note under them. */
    .panel.menu {
      width: auto;
      min-width: 14rem;
      gap: 0;
      padding: var(--space-xs);
    }
    .menu ::ng-deep [role='menuitem'] {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm) var(--space-md);
      border: none;
      border-radius: var(--radius);
      background: none;
      color: inherit;
      font-size: var(--text-sm);
      text-align: left;
      text-decoration: none;
      white-space: nowrap;
    }
    .menu ::ng-deep [role='menuitem']:is(:hover, :focus-visible) {
      background: var(--tint);
    }
    /* One that cannot be chosen says why: only its name is gray. */
    .menu ::ng-deep [role='menuitem'][aria-disabled='true'] {
      cursor: not-allowed;
    }
    .menu ::ng-deep [role='menuitem'][aria-disabled='true']:hover:not(:focus-visible) {
      background: none;
    }
    .menu ::ng-deep [role='separator'] {
      margin: var(--space-xs) 0;
      border-top: 1px solid var(--border);
    }
  `,
})
export class AccountMenu {
  /** What the button says: "Sign in", or the signed-in user's name. */
  readonly label = input.required<string>();
  /** Whether it is a menu of commands ({@code role="menuitem"} items) rather than a panel. */
  readonly menu = input(false);
  /** Whether the panel is open. */
  readonly open = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

  /** Opens it, a menu with its first item in focus so that the arrow keys go on from there; or closes it. */
  protected toggle(): void {
    this.open.set(!this.open());
    if (this.open() && this.menu()) {
      // The items can only take the focus once the panel shows, after the next render.
      setTimeout(() => this.items()[0]?.focus());
    }
  }

  /** The menu's items to go to, in order: those that can be chosen now, or that say why not (aria-disabled). */
  private items(): HTMLElement[] {
    return [
      ...this.panel().nativeElement.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      ),
    ];
  }

  /** In a menu: Up, Down, Home and End move between the items; Tab leaves the menu, closing it. */
  protected menuKey(event: KeyboardEvent): void {
    if (!this.menu()) {
      return;
    }
    if (event.key === 'Tab') {
      this.open.set(false);
      return;
    }
    const to = menuItemFor(event.key, this.items());
    if (to) {
      event.preventDefault();
      to.focus();
    }
  }

  /**
   * Choosing an item closes the menu, giving the focus back to its button first: a dialog the item opens gives the
   * focus back there when it closes. One that cannot be chosen (aria-disabled) leaves it open, to read why.
   */
  protected chosen(event: Event): void {
    const item = (event.target as Element | null)?.closest?.('[role="menuitem"]');
    if (this.menu() && item && item.getAttribute('aria-disabled') !== 'true') {
      this.open.set(false);
      this.trigger().nativeElement.focus();
    }
  }

  /** A press outside the menu (on the page, or a dialog the panel opened) closes it. */
  protected pressedSomewhere(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }

  /**
   * Escape closes it, and puts the focus back on its button; not an Escape in one of its forms, which closes that
   * form (changing the name) and leaves the menu open.
   */
  protected closeFromKey(event: Event): void {
    const inForm = (event.target as Element | null)?.closest?.('form');
    if (this.open() && !inForm) {
      event.preventDefault();
      this.open.set(false);
      this.trigger().nativeElement.focus();
    }
  }
}
