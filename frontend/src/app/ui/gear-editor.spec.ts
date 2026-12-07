import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { CampaignStat, Gear } from '../core/models';
import { cleanGear, GearEditor } from './gear-editor';

const STR: CampaignStat = { id: 'str', name: 'Strength', abbreviation: 'STR' };

const SHIELD: Gear = {
  id: null,
  name: 'Shield',
  active: null,
  armor: [{ location: null, ap: 2 }],
  stats: [{ statId: 'str', change: -1 }],
  skills: [{ name: 'Dodge', change: -5 }],
};

describe('GearEditor', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('removes a piece and its changes with the trashcan used everywhere, each with a tooltip', () => {
    const fixture = TestBed.createComponent(GearEditor);
    fixture.componentRef.setInput('gear', [SHIELD]);
    fixture.componentRef.setInput('stats', [STR]);
    fixture.componentRef.setInput('armor', true);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    const trashes = [...el.querySelectorAll<HTMLButtonElement>('button.trash')];
    expect(trashes.map((b) => [b.getAttribute('aria-label'), b.title])).toEqual([
      ['Remove Shield', 'Delete'],
      ['Remove the armor points', 'Remove the armor points'],
      ['Remove the stat modifier', 'Remove the stat modifier'],
      ['Remove the skill modifier', 'Remove the skill modifier'],
    ]);
    for (const trash of trashes) {
      expect(trash.querySelector('app-icon')).not.toBeNull();
    }

    trashes[2].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.gear()[0].stats).toEqual([]);
  });
  it('deletes only the selected pieces the filter shows, keeping one ticked and then hidden', () => {
    const rope: Gear = { ...SHIELD, name: 'Rope', armor: [], stats: [], skills: [] };
    const sword: Gear = { ...SHIELD, name: 'Sword', armor: [], stats: [], skills: [] };
    const fixture = TestBed.createComponent(GearEditor);
    fixture.componentRef.setInput('gear', [rope, sword]);
    fixture.componentRef.setInput('stats', [STR]);
    fixture.componentRef.setInput('compact', true);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const tick = (name: string) => {
      const box = el.querySelector<HTMLInputElement>(`input[aria-label="Select ${name}"]`)!;
      box.checked = true;
      box.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const remove = () =>
      [...el.querySelectorAll<HTMLButtonElement>('.selection button')].find(
        (b) => b.textContent?.trim() === 'Delete',
      )!;

    tick('Rope');
    fixture.componentRef.setInput('filter', 'sword');
    fixture.detectChanges();
    tick('Sword');
    expect(remove().title).toBe('Delete the 1 selected');
    remove().click();
    fixture.detectChanges();

    expect(fixture.componentInstance.gear().map((g) => g.name)).toEqual(['Rope']);
  });

  describe("a weapon's fields", () => {
    const SWORD: Gear = {
      ...SHIELD,
      name: 'Sword',
      weapon: true,
      damage: '1D8',
      skill: 'Blades',
      durability: null,
      durabilityMax: 12,
    };

    function create(piece: Gear, weapons: boolean) {
      const fixture = TestBed.createComponent(GearEditor);
      fixture.componentRef.setInput('gear', [piece]);
      fixture.componentRef.setInput('stats', [STR]);
      fixture.componentRef.setInput('weapons', weapons);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      return { fixture, labels: [...el.querySelectorAll<HTMLLabelElement>('.weapon label')] };
    }

    it("offer each editor's own skill names, with two editors on the page", () => {
      const editors = [create(SWORD, true), create(SWORD, true)].map(({ fixture }) => {
        fixture.componentRef.setInput('skillNames', ['Blades', 'Dodge']);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
      });

      const lists = editors.map((el) => el.querySelector('datalist'));
      expect(lists[0]!.id).not.toBe(lists[1]!.id);
      editors.forEach((el, i) => {
        const skill = el.querySelector<HTMLInputElement>('input[aria-label="Skill of Sword"]')!;
        expect(skill.list).toBe(lists[i]);
      });
    });

    it('have a caption each, over the field it labels', () => {
      const { labels } = create(SWORD, true);

      expect(
        labels.map((l) => [
          l.querySelector('.caption')?.textContent,
          (l.control as HTMLInputElement).value,
          l.control?.getAttribute('aria-label'),
        ]),
      ).toEqual([
        ['Damage', '1D8', 'Damage of Sword'],
        ['Skill', 'Blades', 'Skill of Sword'],
        ['Durability', '12', 'Durability of Sword'],
        ['Type', '', 'Type of Sword'],
      ]);
      expect(labels.every((l) => l.firstElementChild?.classList.contains('caption'))).toBe(true);
      expect(labels[2].title).toBe('Max durability');
    });

    it('have no placeholders repeating the captions when empty', () => {
      const { labels } = create({ ...SWORD, damage: null, skill: null, durabilityMax: null }, true);

      expect(labels.map((l) => (l.control as HTMLInputElement).placeholder)).toEqual([
        '',
        '',
        '',
        undefined,
      ]);
    });

    it('choose the type, none, melee, thrown or ranged, shown in the line of a closed weapon', () => {
      const { fixture, labels } = create({ ...SWORD, weaponType: 'thrown' }, true);
      const select = labels[3].control as HTMLSelectElement;

      expect([...select.options].map((o) => [o.value, o.textContent?.trim()])).toEqual([
        ['', 'None'],
        ['melee', 'Melee'],
        ['thrown', 'Thrown'],
        ['ranged', 'Ranged'],
      ]);
      expect(select.value).toBe('thrown');
      select.value = 'ranged';
      select.dispatchEvent(new Event('change'));
      expect(fixture.componentInstance.gear()[0].weaponType).toBe('ranged');
      select.value = '';
      select.dispatchEvent(new Event('change'));
      expect(fixture.componentInstance.gear()[0].weaponType).toBeNull();

      fixture.componentRef.setInput('gear', [{ ...SWORD, weaponType: 'melee' }]);
      fixture.componentRef.setInput('compact', true);
      fixture.detectChanges();
      const summary = (fixture.nativeElement as HTMLElement).querySelector('.summary');
      expect(summary?.textContent).toBe('1D8 · STR -1 · Dodge -5 · 12 · Blades · Melee');
    });

    it('change the weapon', () => {
      const { fixture, labels } = create(SWORD, true);
      const type = (label: HTMLLabelElement, value: string) => {
        const field = label.control as HTMLInputElement;
        field.value = value;
        field.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };

      type(labels[0], '2D6');
      type(labels[1], 'Swords');
      type(labels[2], '9');

      expect(fixture.componentInstance.gear()[0]).toMatchObject({
        damage: '2D6',
        skill: 'Swords',
        durabilityMax: 9,
      });
    });

    it('are not shown for gear', () => {
      expect(create(SHIELD, false).labels).toEqual([]);
    });
  });

  describe('the modifiers', () => {
    function create(piece: Gear) {
      const fixture = TestBed.createComponent(GearEditor);
      fixture.componentRef.setInput('gear', [piece]);
      fixture.componentRef.setInput('stats', [STR]);
      fixture.componentRef.setInput('armor', true);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      return {
        fixture,
        el,
        headers: () => [...el.querySelectorAll('.changes .caption')],
        field: (label: string) =>
          el.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!,
      };
    }
    const signed = (field: HTMLElement) => !!field.closest('.modifier.plus');

    it('of skills have one header over them all, hidden from screen readers', () => {
      const { el, headers } = create({
        ...SHIELD,
        skills: [
          { name: 'Dodge', change: -5 },
          { name: 'Sneak', change: 10 },
        ],
      });

      expect(headers()).toHaveLength(1);
      expect(headers()[0].textContent).toBe('Skill modifiers');
      expect(headers()[0].getAttribute('aria-hidden')).toBe('true');
      const rows = [...el.querySelectorAll('.changes li')];
      expect(rows.indexOf(headers()[0]) + 1, 'the header is right above the first skill').toBe(
        rows.findIndex((row) => row.querySelector('input.skill')),
      );
      expect(
        [...el.querySelectorAll<HTMLInputElement>('input.skill')].map((f) => f.placeholder),
      ).toEqual(['', '']);
    });

    it('of skills have no header without any, from the first added to the last removed', () => {
      const { fixture, el, headers } = create({ ...SHIELD, skills: [] });
      expect(headers()).toEqual([]);

      [...el.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Add skill modifier')!
        .click();
      fixture.detectChanges();
      expect(headers()).toHaveLength(1);

      el.querySelector<HTMLButtonElement>('[aria-label="Remove the skill modifier"]')!.click();
      fixture.detectChanges();
      expect(headers()).toEqual([]);
    });

    it.each([
      [5, true],
      [0, false],
      [-5, false],
    ])('of %i have a plus drawn in front: %s', (change, plus) => {
      const { field } = create({
        ...SHIELD,
        stats: [{ statId: 'str', change }],
        skills: [{ name: 'Dodge', change }],
      });

      for (const label of ['Modifier of the stat by Shield', 'Modifier of Dodge by Shield']) {
        expect(field(label).value).toBe(String(change));
        expect(signed(field(label))).toBe(plus);
      }
    });

    it('get and lose the plus as they are typed, armor points never having one', () => {
      const { fixture, field } = create(SHIELD);
      const type = (label: string, value: string) => {
        field(label).value = value;
        field(label).dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };
      const label = 'Modifier of Dodge by Shield';

      type(label, '15');
      expect(fixture.componentInstance.gear()[0].skills[0].change).toBe(15);
      expect(signed(field(label))).toBe(true);

      type(label, '-15');
      expect(fixture.componentInstance.gear()[0].skills[0].change).toBe(-15);
      expect(signed(field(label))).toBe(false);

      expect(signed(field('AP of Shield at Total HP'))).toBe(false);
    });

    describe('are never 0', () => {
      const label = 'Modifier of Dodge by Shield';

      function createWith(change: number) {
        const { fixture, el, field } = create({
          ...SHIELD,
          stats: [{ statId: 'str', change }],
          skills: [{ name: 'Dodge', change }],
        });
        const gear = () => fixture.componentInstance.gear()[0];
        const enter = (name: string, value: string, inputType?: string) => {
          field(name).value = value;
          field(name).dispatchEvent(
            inputType ? new InputEvent('input', { inputType }) : new Event('input'),
          );
          fixture.detectChanges();
        };
        return { fixture, el, field, gear, enter };
      }

      it('but 1 when added', () => {
        const { fixture, el, gear } = createWith(3);
        for (const name of ['Add stat modifier', 'Add skill modifier']) {
          [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!.click();
          fixture.detectChanges();
        }

        expect(gear().stats.at(-1)?.change).toBe(1);
        expect(gear().skills.at(-1)).toEqual({ name: '', change: 1 });
      });

      it.each([
        [1, -1, undefined],
        [-1, 1, undefined],
        [1, -1, 'insertReplacementText'],
      ])('but go from %i to %i when stepped over 0 (event type %s)', (from, to, type) => {
        const { field, gear, enter } = createWith(from);

        enter(label, '0', type);
        enter('Modifier of the stat by Shield', '0', type);

        expect(gear().skills[0].change).toBe(to);
        expect(gear().stats[0].change).toBe(to);
        expect(field(label).value).toBe(String(to));
      });

      it('but keep their value while 0 is typed or the field is empty, and show it when left', () => {
        const { field, gear, enter } = createWith(5);

        for (const [value, type] of [
          ['0', 'insertText'],
          ['', 'deleteContentBackward'],
          ['', 'insertText'], // what a browser says of a lone minus
        ]) {
          enter(label, value, type);
          expect(gear().skills[0].change).toBe(5);
          expect(field(label).value).toBe(value);
        }
        field(label).dispatchEvent(new Event('blur'));
        expect(field(label).value).toBe('5');

        enter(label, '-7', 'insertText');
        expect(gear().skills[0].change).toBe(-7);
      });

      it('and are left out when saved, if they are from before', () => {
        const [piece] = cleanGear(
          [
            {
              ...SHIELD,
              stats: [
                { statId: 'str', change: 0 },
                { statId: 'str', change: 2 },
              ],
              skills: [
                { name: 'Dodge', change: 0 },
                { name: 'Sneak', change: -3 },
              ],
            },
          ],
          [STR],
        );

        expect(piece.stats).toEqual([{ statId: 'str', change: 2 }]);
        expect(piece.skills).toEqual([{ name: 'Sneak', change: -3 }]);
      });
    });

    it('leave armor points as they are while a minus is typed over them, 0 when emptied', () => {
      const { fixture, field } = create(SHIELD);
      const input = field('AP of Shield at Total HP');
      const ap = () => fixture.componentInstance.gear()[0].armor[0].ap;
      const type = (value: string, badInput: boolean) => {
        input.value = value;
        Object.defineProperty(input, 'validity', { configurable: true, value: { badInput } });
        input.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
        fixture.detectChanges();
      };

      type('', true);
      expect(ap()).toBe(2);
      type('-7', false);
      expect(ap()).toBe(-7);
      type('', false);
      expect(ap()).toBe(0);
    });
  });
});
