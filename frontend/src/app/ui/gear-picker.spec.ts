import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Gear } from '../core/models';
import { GearPicker } from './gear-picker';

function weapon(name: string, damage: string): Gear {
  return { id: name, name, active: null, armor: [], stats: [], skills: [], weapon: true, damage };
}

const options = [
  weapon('Dolk', '1T4+1'),
  weapon('Kortsvärd', '1T6+1'),
  weapon('Långsvärd', '1T8+1'),
];

@Component({
  imports: [GearPicker],
  template: `<app-gear-picker
    label="Add a weapon"
    [options]="options"
    [disabled]="disabled()"
    [describe]="damage"
    (picked)="picked.push($event)"
  />`,
})
class Host {
  readonly options = options;
  readonly disabled = signal(false);
  readonly picked: Gear[] = [];
  readonly damage = (g: Gear) => g.damage ?? '';
}

function create() {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const box = root.querySelector('input[role=combobox]') as HTMLInputElement;
  const type = (text: string) => {
    box.dispatchEvent(new Event('focus'));
    box.value = text;
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const key = (k: string) => {
    box.dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true }));
    fixture.detectChanges();
  };
  const shown = () =>
    [...root.querySelectorAll('[role=option]')].map((o) =>
      [...o.querySelectorAll('span')].map((span) => span.textContent?.trim()).join(' '),
    );
  return { fixture, root, box, type, key, shown, host: fixture.componentInstance };
}

describe('GearPicker', () => {
  it('lists the pieces whose name or damage has the text in it, with their damage', () => {
    const { root, box, type, shown } = create();
    expect(box.getAttribute('aria-label')).toBe('Add a weapon');
    expect(root.querySelector('[role=listbox]')).toBeNull();
    type('SVÄRD');
    expect(shown()).toEqual(['Kortsvärd 1T6+1', 'Långsvärd 1T8+1']);
    expect(box.getAttribute('aria-expanded')).toBe('true');
    type('1t4');
    expect(shown()).toEqual(['Dolk 1T4+1']);
    type('yxa');
    expect(shown()).toEqual([]);
    expect(root.querySelector('.none')?.textContent).toBe('No matches.');
  });

  it('picks with the arrow keys and Enter, then clears the box', () => {
    const { box, type, key, host, root } = create();
    type('svärd');
    key('ArrowDown');
    expect(root.querySelector('[role=option].active')?.textContent).toContain('Långsvärd');
    expect(box.getAttribute('aria-activedescendant')).toMatch(/-1$/);
    key('ArrowDown');
    expect(root.querySelector('[role=option].active')?.textContent).toContain('Kortsvärd');
    key('ArrowUp');
    key('Enter');
    expect(host.picked.map((g) => g.name)).toEqual(['Långsvärd']);
    expect(box.value).toBe('');
    expect(root.querySelector('[role=listbox]')).toBeNull();
  });

  it('picks with a click, and closes on Escape', () => {
    const { type, key, host, root } = create();
    type('dolk');
    (root.querySelector('[role=option]') as HTMLElement).click();
    expect(host.picked.map((g) => g.name)).toEqual(['Dolk']);
    type('dolk');
    key('Escape');
    expect(root.querySelector('[role=listbox]')).toBeNull();
    key('Enter');
    expect(host.picked).toHaveLength(1);
  });

  it('can be disabled', () => {
    const { fixture, box, host } = create();
    host.disabled.set(true);
    fixture.detectChanges();
    expect(box.disabled).toBe(true);
  });
});
