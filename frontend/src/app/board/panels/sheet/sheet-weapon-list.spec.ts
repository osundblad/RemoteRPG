import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { clicksWhileHeld } from '../../../../testing/held-enter';
import { Gear } from '../../../core/models';
import { SheetWeaponList, WeaponRow } from './sheet-weapon-list';

@Component({
  imports: [SheetWeaponList],
  template: `
    <app-sheet-weapon-list
      [rows]="rows()"
      [readOnly]="readOnly()"
      [rolls]="rolls()"
      [describe]="describe"
      [skillValue]="value"
      (activeChange)="events.push(['active', $event])"
      (durabilityChange)="events.push(['durability', $event.weapon.id, $event.durability])"
      (rolled)="events.push(['rolled', $event.kind, $event.name])"
    />
    <ng-template #value let-skill
      ><b>{{ skill.name }} {{ skill.value }}%</b></ng-template
    >
  `,
})
class Host {
  readonly rows = input.required<WeaponRow<{ value: number }>[]>();
  readonly readOnly = input(false);
  readonly rolls = input(false);
  readonly events: unknown[] = [];
  readonly describe = (g: Gear) => g.damage ?? '';
}

function weapon(id: string, fields: Partial<Gear>): Gear {
  return {
    id,
    name: id,
    active: true,
    armor: [],
    stats: [],
    skills: [],
    weapon: true,
    damage: '1D8',
    ...fields,
  };
}

const rows: WeaponRow<{ value: number }>[] = [
  {
    gear: weapon('Sword', { skill: 'Sword', durability: 3, durabilityMax: 12 }),
    skill: { name: 'Sword', value: 55 },
  },
  { gear: weapon('Bow', { skill: 'Bow', active: false }), skill: null },
  { gear: weapon('Rock', { damage: '1D3', durabilityMax: 4, durability: 0 }), skill: null },
];

function create(readOnly = false, rolls = false) {
  const fixture = TestBed.createComponent(Host);
  fixture.componentRef.setInput('rows', rows);
  fixture.componentRef.setInput('rolls', rolls);
  fixture.componentRef.setInput('readOnly', readOnly);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const unfold = (name: string) => {
    root.querySelector<HTMLButtonElement>(`[aria-label="Show more of ${name}"]`)!.click();
    fixture.detectChanges();
  };
  return {
    fixture,
    root,
    events: fixture.componentInstance.events,
    unfold,
    items: () => [...root.querySelectorAll('li')],
  };
}

describe('SheetWeaponList', () => {
  it('lists each weapon, equipped or not, with its skill and what it does', () => {
    const { items } = create();

    expect(items().map((li) => li.querySelector('label')?.textContent?.trim())).toEqual([
      'Sword',
      'Bow',
      'Rock',
    ]);
    expect(items().map((li) => li.classList.contains('off'))).toEqual([false, true, false]);
    expect(items()[0].querySelector('.weapon-skill b')?.textContent).toBe('Sword 55%');
    expect(items()[1].querySelector('.missing')?.getAttribute('aria-label')).toBe('No skill Bow');
    expect(items()[2].querySelector('.weapon-skill')).toBeNull();
    expect(items().map((li) => li.querySelector('.effects')?.textContent)).toEqual([
      '1D8',
      '1D8',
      '1D3',
    ]);
  });

  it('equips and puts away a weapon with its checkbox', () => {
    const { items, events } = create();
    const box = items()[1].querySelector<HTMLInputElement>('input[type=checkbox]')!;

    box.checked = true;
    box.dispatchEvent(new Event('change'));

    expect(events).toEqual([['active', { id: 'Bow', active: true }]]);
  });

  it('folds the durability away, to unfold for a weapon that has one', () => {
    const { root, unfold, fixture } = create();
    expect(root.querySelector('.more')).toBeNull();
    expect(root.querySelector('[aria-label="Show more of Bow"]')).toBeNull();

    unfold('Sword');
    expect(root.querySelector('.more .value')?.textContent).toBe('3/12');
    expect(
      root.querySelector('[aria-label="Show less of Sword"]')?.getAttribute('aria-expanded'),
    ).toBe('true');

    root.querySelector<HTMLButtonElement>('[aria-label="Show less of Sword"]')!.click();
    fixture.detectChanges();
    expect(root.querySelector('.more')).toBeNull();
  });

  it('steps the durability down and up, from 0 to its max, a broken weapon marked', () => {
    const { root, unfold, events } = create();
    unfold('Sword');
    unfold('Rock');

    root.querySelector<HTMLButtonElement>('[aria-label="Lower the durability of Sword"]')!.click();
    root.querySelector<HTMLButtonElement>('[aria-label="Raise the durability of Sword"]')!.click();

    expect(events).toEqual([
      ['durability', 'Sword', 2],
      ['durability', 'Sword', 4],
    ]);
    expect(
      root.querySelector<HTMLButtonElement>('[aria-label="Lower the durability of Rock"]')!
        .disabled,
    ).toBe(true);
    expect(root.querySelector('.value.broken')?.textContent).toBe('0/4');
  });

  it("shows each weapon's type as an icon before its name, leaving room where a weapon has none", () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentRef.setInput('rows', [
      { gear: weapon('Sword', { weaponType: 'melee' }), skill: null },
      { gear: weapon('Spear', { weaponType: 'thrown' }), skill: null },
      { gear: weapon('Bow', { weaponType: 'ranged' }), skill: null },
      { gear: weapon('Club', {}), skill: null },
    ]);
    fixture.detectChanges();
    const types = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li .weapon-type')];

    expect(types.map((t) => [t.getAttribute('aria-label'), t.getAttribute('title')])).toEqual([
      ['Melee weapon', 'Melee weapon'],
      ['Thrown weapon', 'Thrown weapon'],
      ['Ranged weapon', 'Ranged weapon'],
      [null, null],
    ]);
    expect(types.map((t) => t.querySelector('app-icon') !== null)).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(create().root.querySelector('.weapon-type')).toBeNull();
  });

  it('only shows the weapons and their durability when read only', () => {
    const { root, unfold, items } = create(true);
    unfold('Sword');

    expect(items().every((li) => li.querySelector<HTMLInputElement>('input')!.disabled)).toBe(true);
    expect(root.querySelector('app-stepper')).toBeNull();
    expect(root.querySelector('.durability .value')?.textContent).toBe('3/12');
  });

  it('rolls the attack and the damage of a weapon that is on, where the sheet rolls', () => {
    const { items, events } = create(false, true);
    const rollsOf = (li: Element) =>
      [...li.querySelectorAll<HTMLButtonElement>('button.roll')].map((b) => b.title);

    // The sword has its skill; the bow is off; the rock has no skill, so only its damage rolls.
    expect(items().map(rollsOf)).toEqual([
      ['Attack with Sword: roll Sword', 'Roll the damage of Sword: 1D8'],
      [],
      ['Roll the damage of Rock: 1D3'],
    ]);
    items()[0]
      .querySelectorAll<HTMLButtonElement>('button.roll')
      .forEach((b) => {
        b.click();
        expect(clicksWhileHeld(b)).toBe(false);
      });

    expect(events).toEqual([
      ['rolled', 'SKILL', 'Sword'],
      ['rolled', 'DAMAGE', 'Sword'],
    ]);
    // A click on the name rolls; it does not put the weapon away.
    expect(items()[0].querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(true);
  });
});
