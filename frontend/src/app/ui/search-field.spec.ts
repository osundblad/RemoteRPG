import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ItemLabel, countLabels } from '../core/labels';
import { SearchField } from './search-field';

const LABELS: ItemLabel[] = countLabels([
  ['Människor', 'Svartfolk'],
  ['Människor'],
  ['Övriga humanoider'],
]);

@Component({
  imports: [SearchField],
  template: `<app-search-field
    label="Search tables and forms"
    tip="Finds tables and forms."
    [labels]="labels()"
    [(value)]="query"
    (enter)="keys.push('enter')"
    (escape)="keys.push('escape')"
  />`,
})
class Host {
  readonly labels = signal<readonly ItemLabel[]>(LABELS);
  readonly query = signal('');
  readonly keys: string[] = [];
}

function create(labels = LABELS) {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.labels.set(labels);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const box = root.querySelector('input') as HTMLInputElement;
  box.dispatchEvent(new Event('focus'));
  const type = (text: string) => {
    box.value = text;
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const key = (k: string, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key: k, shiftKey, cancelable: true });
    box.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  const shown = () =>
    [...root.querySelectorAll('[role=option]')].map((o) =>
      [...o.querySelectorAll('span')].map((span) => span.textContent?.trim()).join(' '),
    );
  return { fixture, root, box, type, key, shown, host: fixture.componentInstance };
}

describe('SearchField', () => {
  it('completes label: from three of its letters, and then the labels, with how many carry them', () => {
    const { box, type, key, shown, host } = create();
    expect(box.getAttribute('role')).toBe('combobox');
    expect(box.title).toBe(
      'Finds tables and forms. Type label: and a label to show only what carries it (Tab completes).',
    );

    type('la');
    expect(shown()).toEqual([]);
    type('orc lab');
    expect(shown()).toEqual(['label: find by label']);
    expect(box.getAttribute('aria-expanded')).toBe('true');

    const tab = key('Tab');
    expect(tab.defaultPrevented).toBe(true);
    expect(host.query()).toBe('orc label:');
    expect(shown().sort()).toEqual(['Människor 2', 'Svartfolk 1', 'Övriga humanoider 1'].sort());

    type('orc label:män');
    expect(shown()).toEqual(['Människor 2']);
    key('Tab');
    expect(host.query()).toBe('orc label:Människor ');
    expect(shown()).toEqual([]);
  });

  it('puts a completion into the field at once, so what is typed next goes after it', () => {
    const { box, type, fixture } = create();
    box.focus();
    type('orc lab');
    box.setSelectionRange(7, 7);

    // No rendering between the keys, as when they come faster than a frame.
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
    expect(box.value).toBe('orc label:');
    expect([box.selectionStart, box.selectionEnd]).toEqual([10, 10]);
    box.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab' }));
    box.setRangeText('m', 10, 10, 'end');
    box.dispatchEvent(new Event('input'));
    // The render after it leaves the caret where the typing took it.
    fixture.detectChanges();
    expect(box.selectionStart).toBe(11);
    box.setRangeText('ä', 11, 11, 'end');
    box.dispatchEvent(new Event('input'));
    expect(box.value).toBe('orc label:mä');
  });

  it('takes a completion marked with the arrows on Enter; else Enter is the page’s', () => {
    const { box, type, key, host } = create();
    type('label:');
    expect(key('Enter').defaultPrevented).toBe(false);
    expect(host.keys).toEqual(['enter']);

    key('ArrowDown');
    key('ArrowDown');
    expect(box.getAttribute('aria-activedescendant')).toMatch(/-1$/);
    key('ArrowUp');
    expect(box.getAttribute('aria-activedescendant')).toMatch(/-0$/);
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(host.keys).toEqual(['enter']);
    expect(host.query()).toMatch(/^label:\S+ $|^label:".+" $/);
  });

  it('quotes a label with a space, and takes a clicked one', () => {
    const { root, type, fixture, host } = create();
    type('label:hum');

    (root.querySelector('[role=option]') as HTMLElement).click();
    fixture.detectChanges();

    expect(host.query()).toBe('label:"Övriga humanoider" ');
  });

  it('closes the list on Escape, and gives the next Escape to the page', () => {
    const { type, key, shown, host } = create();
    type('label:');

    expect(key('Escape').defaultPrevented).toBe(true);
    expect(shown()).toEqual([]);
    expect(host.keys).toEqual([]);
    key('Escape');
    expect(host.keys).toEqual(['escape']);
    // Typing opens it again; Shift+Tab leaves the field as ever.
    type('label:sv');
    expect(shown()).toEqual(['Svartfolk 1']);
    expect(key('Tab', true).defaultPrevented).toBe(false);
  });

  it('completes nothing without labels, and Tab leaves the field', () => {
    const { box, type, key, shown } = create([]);
    expect(box.title).toBe('Finds tables and forms.');

    type('label:');

    expect(shown()).toEqual([]);
    expect(key('Tab').defaultPrevented).toBe(false);
  });
});
