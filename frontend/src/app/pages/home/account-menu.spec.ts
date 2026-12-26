import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountMenu } from './account-menu';

@Component({
  imports: [AccountMenu],
  template: `
    <app-account-menu [label]="label()">
      <a href="#/terms">Terms</a>
      <form><input name="displayName" /></form>
    </app-account-menu>
    <p class="outside">Elsewhere</p>
  `,
})
class Host {
  readonly label = signal('Sign in');
}

@Component({
  imports: [AccountMenu],
  template: `
    <app-account-menu label="Olle" [menu]="true">
      <button type="button" role="menuitem" (click)="chose.set('settings')">Settings</button>
      <button type="button" role="menuitem" disabled>Busy</button>
      <a role="menuitem" href="#/x" (click)="$event.preventDefault()">Also sign in</a>
      <div role="separator"></div>
      <button type="button" role="menuitem" (click)="chose.set('sign out')">Sign out</button>
      @if (refuses()) {
        <button type="button" role="menuitem" aria-disabled="true"><span>Not now</span></button>
      }
      <p class="version" role="none">v1</p>
    </app-account-menu>
  `,
})
class MenuHost {
  readonly chose = signal<string | null>(null);
  readonly refuses = signal(false);
}

describe('AccountMenu', () => {
  function create() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector<HTMLButtonElement>('button.trigger')!;
    const panel = root.querySelector<HTMLElement>('#account-menu-panel')!;
    return { fixture, root, trigger, panel };
  }

  it('says Sign in for a guest and the name once signed in', () => {
    const { fixture, trigger } = create();
    expect(trigger.textContent?.trim()).toBe('Sign in');

    fixture.componentInstance.label.set('Olle');
    fixture.detectChanges();
    expect(trigger.textContent?.trim()).toBe('Olle');
  });

  it('opens and closes its panel from its button, saying which it is', () => {
    const { fixture, trigger, panel } = create();
    expect(panel.hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBe('account-menu-panel');

    trigger.click();
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(panel.querySelector('a')?.textContent).toBe('Terms');

    trigger.click();
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);
  });

  it('closes on a press outside it, not on one inside', () => {
    const { fixture, root, trigger, panel } = create();
    trigger.click();
    fixture.detectChanges();

    panel.querySelector('a')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);

    root
      .querySelector('.outside')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);
  });

  it('closes on Escape, giving the focus back to its button, but not on an Escape in one of its forms', () => {
    const { fixture, trigger, panel } = create();
    trigger.click();
    fixture.detectChanges();

    panel
      .querySelector('input')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);

    panel
      .querySelector('a')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });
});

describe('AccountMenu as a menu', () => {
  async function opened(refuses = false) {
    const fixture = TestBed.createComponent(MenuHost);
    fixture.componentInstance.refuses.set(refuses);
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector<HTMLButtonElement>('button.trigger')!;
    const panel = root.querySelector<HTMLElement>('#account-menu-panel')!;
    const items = [...root.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')];
    trigger.click();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    const key = (name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      (document.activeElement ?? panel).dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };
    return { fixture, root, trigger, panel, items, key };
  }

  afterEach(() => document.body.replaceChildren());

  it('is a menu named by its button, its first item in focus when it opens', async () => {
    const { trigger, panel, items } = await opened();
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(panel.getAttribute('role')).toBe('menu');
    expect(panel.getAttribute('aria-label')).toBe('Olle');
    expect(panel.hidden).toBe(false);
    expect(document.activeElement).toBe(items[0]);
  });

  it('goes round its items with Up and Down, to the ends with Home and End, past one that is disabled', async () => {
    const { items, key } = await opened();
    expect(key('ArrowDown').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[1]); // the link: Busy is disabled
    key('ArrowDown');
    expect(document.activeElement?.textContent).toBe('Sign out');
    key('ArrowDown');
    expect(document.activeElement).toBe(items[0]);
    key('ArrowUp');
    expect(document.activeElement?.textContent).toBe('Sign out');
    key('Home');
    expect(document.activeElement).toBe(items[0]);
    key('End');
    expect(document.activeElement?.textContent).toBe('Sign out');
    expect(key('x').defaultPrevented).toBe(false);
  });

  it('closes when an item is chosen, the focus back on its button; not on a click beside the items', async () => {
    const { fixture, root, trigger, panel, items } = await opened();
    root.querySelector<HTMLElement>('.version')!.click();
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);

    items[0].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.chose()).toBe('settings');
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it('goes to an item that says why it cannot be chosen, and stays open when it is', async () => {
    const { fixture, panel, key } = await opened(true);
    key('End');
    const refused = document.activeElement as HTMLElement;
    expect(refused.textContent).toBe('Not now');

    refused.querySelector('span')!.click();
    fixture.detectChanges();

    expect(panel.hidden).toBe(false);
    expect(document.activeElement).toBe(refused);
  });

  it('closes when Tab leaves it, and on Escape with the focus back on its button', async () => {
    const first = await opened();
    first.key('Tab');
    expect(first.panel.hidden).toBe(true);
    document.body.replaceChildren();

    const second = await opened();
    second.key('ArrowDown');
    second.key('Escape');
    expect(second.panel.hidden).toBe(true);
    expect(document.activeElement).toBe(second.trigger);
  });
});
