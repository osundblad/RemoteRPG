import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ContextMenu } from './context-menu';

@Component({
  imports: [ContextMenu],
  template: `
    <app-context-menu
      label="Table"
      [x]="100"
      [y]="80"
      [height]="120"
      (closed)="closes = closes + 1"
    >
      <button type="button" role="menuitem" disabled>Front</button>
      <button type="button" role="menuitem">Back</button>
      <button type="button" role="menuitem">Duplicate</button>
      <button type="button" role="menuitem">Lock</button>
    </app-context-menu>
  `,
})
class Host {
  closes = 0;
}

describe('ContextMenu', () => {
  async function setup() {
    const fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const menu = root.querySelector<HTMLElement>('[role=menu]')!;
    const press = (key: string) =>
      menu.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    const focused = () => document.activeElement?.textContent?.trim();
    return { fixture, root, menu, press, focused };
  }

  it('is named, and puts the first item that can be pressed in focus', async () => {
    const { fixture, menu, focused } = await setup();
    expect(menu.getAttribute('aria-label')).toBe('Table');
    expect(focused()).toBe('Back');
    fixture.nativeElement.remove();
  });

  it('goes round the items that can be pressed with Up and Down, and to the ends with Home and End', async () => {
    const { fixture, press, focused } = await setup();
    press('ArrowDown');
    expect(focused()).toBe('Duplicate');
    press('End');
    expect(focused()).toBe('Lock');
    press('ArrowDown');
    expect(focused()).toBe('Back');
    press('ArrowUp');
    expect(focused()).toBe('Lock');
    press('Home');
    expect(focused()).toBe('Back');
    fixture.nativeElement.remove();
  });

  it('closes on Escape, a press beside it and the wheel', async () => {
    const { fixture, root, press } = await setup();
    press('Escape');
    root.querySelector('.menu-backdrop')!.dispatchEvent(new PointerEvent('pointerdown'));
    root.querySelector('.menu-backdrop')!.dispatchEvent(new WheelEvent('wheel'));
    expect(fixture.componentInstance.closes).toBe(3);
    fixture.nativeElement.remove();
  });
});
