import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ImportableToken } from '../../core/models';
import { FromMapForm } from './from-map-form';

function setup(people: ImportableToken[], inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(FromMapForm);
  Object.entries({ people, ...inputs }).forEach(([name, value]) =>
    fixture.componentRef.setInput(name, value),
  );
  const picked: string[][] = [];
  fixture.componentInstance.picked.subscribe((ids) => picked.push(ids));
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const box = (name: string) =>
    [...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].find((b) =>
      (b.getAttribute('aria-label') ?? b.closest('label')!.textContent!).includes(name),
    )!;
  const tick = (name: string) => {
    box(name).click();
    fixture.detectChanges();
  };
  return { fixture, host, box, tick, picked, button: () => host.querySelector('button')! };
}

const person = (id: string, mapName: string, more: Partial<ImportableToken> = {}) =>
  ({ id, label: id, type: 'NPC', mapName, ...more }) as ImportableToken;

describe('FromMapForm', () => {
  const people = [
    person('Orc', 'Old mill'),
    person('Rat', 'Old mill', { note: 'already here', here: true }),
    person('Bat', 'Old mill'),
    person('Ogre', 'The cave', { note: 'in The party, moves here' }),
  ];

  it('takes a whole map but who is here already, and counts', () => {
    const { box, tick, picked, button, host } = setup(people, { action: 'Add', counts: true });
    expect(button().disabled).toBe(true);
    expect(box('Rat').disabled).toBe(true);
    expect(host.textContent).toContain('moves here');
    tick('Everybody on Old mill');
    expect(box('Orc').checked && box('Bat').checked).toBe(true);
    expect(box('Rat').checked).toBe(false);
    expect(button().textContent!.trim()).toBe('Add 2');
    tick('Bat');
    expect(box('Everybody on Old mill').indeterminate).toBe(true);
    button().click();
    expect(picked).toEqual([['Orc']]);
  });

  it('leaves out who was ticked and has come here meanwhile', () => {
    const { fixture, tick, picked, button } = setup(people);
    tick('Orc');
    tick('Ogre');
    const now = people.map((p) => (p.id === 'Orc' ? { ...p, here: true } : p));
    fixture.componentRef.setInput('people', now);
    fixture.detectChanges();
    button().click();
    expect(picked).toEqual([['Ogre']]);
  });

  it('finds by name among many', () => {
    const many = Array.from({ length: 11 }, (_, i) => person(`Orc ${i}`, 'Old mill'));
    const { fixture, host } = setup([...many, person('Ogre', 'The cave')]);
    const field = host.querySelector<HTMLInputElement>('input[type=search]')!;
    const find = (text: string) => {
      field.value = text;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    find('ogr');
    expect([...host.querySelectorAll('.place')].map((p) => p.getAttribute('aria-label'))).toEqual([
      'The cave',
    ]);
    find('wolf');
    expect(host.textContent).toContain('Nobody matches that.');
  });
});
