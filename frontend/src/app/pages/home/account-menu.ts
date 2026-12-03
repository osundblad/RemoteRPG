import { Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { Icon } from '../../ui/icon';

/**
 * The home page's menu in the upper right corner: "Help" for a guest, the user's name once signed in. It opens a panel
 * with what the page puts in it (the help, and the account: the name, signing out, deleting it, other ways to sign
 * in). A disclosure rather than a menu of commands, as its panel holds a form; Escape, a press outside it or opening
 * it again closes it.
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
      (click)="open.set(!open())"
    >
      <app-icon [name]="signedIn() ? 'player' : 'help'" [size]="20" />
      <span class="label">{{ label() }}</span>
      <app-icon [name]="open() ? 'chevron-up' : 'chevron-down'" [size]="16" />
    </button>
    <div
      id="account-menu-panel"
      class="panel floating"
      role="region"
      [attr.aria-label]="label()"
      [hidden]="!open()"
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
      background: var(--overlay);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-popover);
    }
    .panel[hidden] {
      display: none;
    }
  `,
})
export class AccountMenu {
  /** What the button says: "Help", or the signed-in user's name. */
  readonly label = input.required<string>();
  /** Whether someone is signed in, which the button's icon shows. */
  readonly signedIn = input(false);
  /** Whether the panel is open. */
  readonly open = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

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
