import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Weapon, Wound } from '../core/models';
import { ICONS } from '../ui/icons';
import { StatesTip, TipAnchor } from './states-tip';
import { ShownState } from './token-states';

const weapon = (
  name: string,
  damage: string | null,
  durability: number | null,
  durabilityMax: number | null,
): Weapon => ({
  name,
  damage,
  durability,
  durabilityMax,
});
const wound = (name: string, fields: Partial<Wound>): Wound => ({
  name,
  down: false,
  currentHp: null,
  maxHp: null,
  ...fields,
});

describe('StatesTip', () => {
  // The tip is 100 by 50 pixels in a window of 1024 by 768.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(50);
  });
  afterEach(() => vi.restoreAllMocks());

  function create(
    inputs: Record<string, unknown>,
    anchor: TipAnchor = { left: 100, top: 200, right: 140, bottom: 240 },
  ) {
    const fixture = TestBed.createComponent(StatesTip);
    fixture.componentRef.setInput('states', []);
    fixture.componentRef.setInput('anchor', anchor);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const rows = (list: string) =>
      [...root.querySelectorAll(`ul.${list} li`)].map((li) =>
        [...li.querySelectorAll('span')].map((s) => s.textContent?.trim()),
      );
    return { root, rows, panel: root.querySelector<HTMLElement>('[role=tooltip]')! };
  }

  it('heads the tip with the name, who controls it and the description', () => {
    const { root } = create({ label: 'Orc', owner: 'Alice', description: 'A *big* orc.' });

    expect(root.querySelector('.label')?.textContent).toBe('Orc');
    expect(root.querySelector('.owner')?.textContent).toBe('Controlled by Alice');
    expect(root.querySelector('.description em')?.textContent).toBe('big');
  });

  it('lists the resources everyone sees, marking one over its maximum, apart from what is above', () => {
    const { rows, root } = create({
      wounds: [wound('Total HP', { currentHp: 3, maxHp: 10 })],
      resources: [
        { id: 'b', name: 'Bennies', current: 2, max: 3 },
        { id: 'f', name: 'Fate', current: 5, max: 3 },
        { id: 'l', name: 'Luck', current: 7, max: null },
      ],
    });
    expect(rows('resources')).toEqual([
      ['Bennies', '2/3'],
      ['Fate', '5/3'],
      ['Luck', '7'],
    ]);
    expect(root.querySelector('ul.resources.after')).not.toBeNull();
    expect(
      [...root.querySelectorAll('ul.resources li.over')].map((li) => li.textContent?.trim()),
    ).toEqual(['Fate5/3']);
  });

  it('leaves out what is not given', () => {
    const { root } = create({ description: '  ' });

    expect(root.querySelector('.label, .owner, .description, ul')).toBeNull();
  });

  it('lists the weapons with what the viewer is told of their damage and durability', () => {
    const { root, rows } = create({
      weapons: [
        weapon('Sword', '1D8', 9, 12),
        weapon('Dagger', '1D4', null, null),
        weapon('Shield', null, 0, 10),
        weapon('Club', null, null, null),
      ],
    });

    expect(rows('weapons')).toEqual([
      ['Sword', '1D8 (9/12)'],
      ['Dagger', '1D4'],
      ['Shield', '0/10'],
      ['Club'],
    ]);
    expect(
      [...root.querySelectorAll('.weapons li.broken .name')].map((n) => n.textContent),
    ).toEqual(['Shield']);
  });

  it("marks each weapon with its type's icon, a sword without one, damage told or not", () => {
    const { root } = create({
      weapons: [
        { ...weapon('Sword', '1D8', null, null), type: 'melee' },
        { ...weapon('Spear', null, null, null), type: 'thrown' },
        { ...weapon('Bow', null, null, null), type: 'ranged' },
        weapon('Club', null, null, null),
      ],
    });
    const first = (name: 'weapon' | 'weapon-thrown' | 'weapon-ranged') => ICONS[name].paths[0];

    expect(
      [...root.querySelectorAll('.weapons li app-icon path:first-child')].map((p) =>
        p.getAttribute('d'),
      ),
    ).toEqual([first('weapon'), first('weapon-thrown'), first('weapon-ranged'), first('weapon')]);
  });

  it('lists the states with the turns they have left, apart from the weapons', () => {
    const states: ShownState[] = [
      { id: 's1', name: 'Bleeding', icon: 'state-bleeding', turnsLeft: 1 },
      { id: 's2', name: 'Prone', icon: 'state-prone', turnsLeft: null },
    ];
    const { root, rows } = create({ states, weapons: [weapon('Sword', '1D8', null, null)] });

    expect(rows('state-list')).toEqual([['Bleeding', '1 turn left'], ['Prone']]);
    expect(root.querySelector('.state-list')?.classList).toContain('after');
  });

  it('says how badly each hit location is hurt', () => {
    const { root, rows } = create({
      wounds: [
        wound('Head', { down: true, currentHp: 0, maxHp: 5 }),
        wound('Chest', { level: 'HEAVY' }),
        wound('Left arm', { level: 'WOUNDED', currentHp: 2, maxHp: 4 }),
        wound('Right leg', {}),
      ],
    });

    expect(rows('wounds')).toEqual([
      ['Head', 'Disabled (0/5 HP)'],
      ['Chest', 'Heavily wounded'],
      ['Left arm', '2/4 HP'],
      ['Right leg', 'Wounded'],
    ]);
    expect(root.querySelector('.wounds li.down .name')?.textContent).toBe('Head');
    expect(root.querySelector('.wounds')?.classList).not.toContain('after');
  });

  it('sits beside its anchor, level with its middle, or to its left without room on the right', () => {
    expect(create({}).panel.style).toMatchObject({ left: '148px', top: '195px' });
    expect(create({}, { left: 950, top: 200, right: 990, bottom: 240 }).panel.style.left).toBe(
      '842px',
    );
  });

  it('sits below its anchor, lined up with its right edge, or above it without room below', () => {
    expect(create({ placement: 'below' }).panel.style).toMatchObject({
      left: '40px',
      top: '244px',
    });
    expect(
      create({ placement: 'below' }, { left: 100, top: 740, right: 140, bottom: 760 }).panel.style
        .top,
    ).toBe('686px');
  });
});
