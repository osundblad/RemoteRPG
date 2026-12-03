import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AccountMenu } from './account-menu';

@Component({
  imports: [AccountMenu],
  template: `
    <app-account-menu [label]="label()" [signedIn]="signedIn()">
      <a href="#/help">Help</a>
      <form><input name="displayName" /></form>
    </app-account-menu>
    <p class="outside">Elsewhere</p>
  `,
})
class Host {
  readonly label = signal('Help');
  readonly signedIn = signal(false);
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

  it('says Help for a guest and the name once signed in', () => {
    const { fixture, trigger } = create();
    expect(trigger.textContent?.trim()).toBe('Help');

    fixture.componentInstance.label.set('Olle');
    fixture.componentInstance.signedIn.set(true);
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
    expect(panel.querySelector('a')?.textContent).toBe('Help');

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
