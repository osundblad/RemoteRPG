import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { TabItem, TabPanel, Tabs } from './tabs';

type Fruit = 'apple' | 'pear' | 'plum';

@Component({
  imports: [Tabs, TabPanel],
  template: `
    <app-tabs
      label="Fruit"
      idPrefix="fruit"
      [look]="look()"
      [tabs]="tabs()"
      [selected]="selected()"
      (chosen)="chosen.push($event); selected.set($event)"
    />
    <div appTabPanel="fruit" [tab]="selected()">{{ selected() }}</div>
  `,
})
class Host {
  readonly selected = signal<Fruit>('apple');
  readonly pearOff = signal(false);
  readonly plumChanged = signal(false);
  readonly look = signal<'boxed' | 'compact' | 'underline'>('boxed');
  readonly tabs = computed<TabItem<Fruit>[]>(() => [
    { id: 'apple', label: 'Apple' },
    { id: 'pear', label: 'Pear', disabled: this.pearOff(), title: 'Not in season' },
    { id: 'plum', label: 'Plum', changed: this.plumChanged() },
  ]);
  readonly chosen: Fruit[] = [];
}

describe('Tabs', () => {
  afterEach(() => document.body.replaceChildren());

  function create() {
    const fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const tabs = () => [...root.querySelectorAll<HTMLButtonElement>('[role=tab]')];
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      (document.activeElement as HTMLElement).dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };
    return { fixture, root, host: fixture.componentInstance, tabs, press };
  }

  it('are a named tab list of its tabs only, the selected one alone in the Tab order, over the panel they name', () => {
    const { root, tabs } = create();
    const list = root.querySelector('[role=tablist]')!;
    expect(list.getAttribute('aria-label')).toBe('Fruit');
    expect([...list.children].map((c) => c.textContent?.trim())).toEqual(['Apple', 'Pear', 'Plum']);
    expect(tabs().map((t) => t.id)).toEqual([
      'fruit-tab-apple',
      'fruit-tab-pear',
      'fruit-tab-plum',
    ]);
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    expect(tabs()[1].title).toBe('Not in season');

    const panel = root.querySelector('[role=tabpanel]')!;
    expect(panel.id).toBe('fruit-panel');
    expect(tabs().every((t) => t.getAttribute('aria-controls') === panel.id)).toBe(true);
    expect(panel.getAttribute('aria-labelledby')).toBe('fruit-tab-apple');
  });

  it('mark a tab with changes not saved with a dot, said to screen readers', () => {
    const { fixture, host, tabs } = create();
    expect(tabs()[2].querySelector('.changed')).toBeNull();

    host.plumChanged.set(true);
    fixture.detectChanges();
    expect(tabs()[2].querySelector('.changed')?.getAttribute('aria-hidden')).toBe('true');
    expect(tabs()[2].querySelector('.sr-only')?.textContent).toBe('(not saved)');
    expect(tabs()[0].querySelector('.changed')).toBeNull();
  });

  it('tell the page of a tab clicked, which shows once the page selects it', () => {
    const { fixture, root, host, tabs } = create();
    tabs()[2].click();
    fixture.detectChanges();
    expect(host.chosen).toEqual(['plum']);
    expect(tabs()[2].classList.contains('active')).toBe(true);
    expect(root.querySelector('[role=tabpanel]')?.getAttribute('aria-labelledby')).toBe(
      'fruit-tab-plum',
    );
  });

  it('move with the arrow keys, round the ends, and to the first and last with Home and End', () => {
    const { host, tabs, press } = create();
    tabs()[0].focus();

    expect(press('ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tabs()[1]);
    press('ArrowRight');
    press('ArrowRight');
    expect(document.activeElement).toBe(tabs()[0]);
    press('ArrowLeft');
    expect(document.activeElement).toBe(tabs()[2]);
    press('Home');
    press('End');
    expect(host.chosen).toEqual(['pear', 'plum', 'apple', 'plum', 'apple', 'plum']);
    expect(press('Enter').defaultPrevented).toBe(false);
  });

  it('do not choose or reach a tab that is off, with a click or the keys', () => {
    const { fixture, host, tabs, press } = create();
    host.pearOff.set(true);
    fixture.detectChanges();
    expect(tabs()[1].disabled).toBe(true);

    tabs()[0].focus();
    press('ArrowRight');
    expect(document.activeElement).toBe(tabs()[0]);
    expect(host.chosen).toEqual([]);
  });

  it('look as the tabs over a page do, smaller, or underlined', () => {
    const { fixture, root, host } = create();
    const list = () => root.querySelector('[role=tablist]')!;
    expect(list().className).toBe('tabs');
    host.look.set('compact');
    fixture.detectChanges();
    expect(list().className).toBe('tabs compact');
    host.look.set('underline');
    fixture.detectChanges();
    expect(list().className).toBe('tabs underline');
  });
});
