import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { CampaignStat, Gear } from '../core/models';
import { GearEditor } from './gear-editor';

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
      ['Remove the stat change', 'Remove the stat change'],
      ['Remove the skill change', 'Remove the skill change'],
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
      ]);
      expect(labels.every((l) => l.firstElementChild?.classList.contains('caption'))).toBe(true);
      expect(labels[2].title).toBe('Max durability');
    });

    it('have no placeholders repeating the captions when empty', () => {
      const { labels } = create({ ...SWORD, damage: null, skill: null, durabilityMax: null }, true);

      expect(labels.map((l) => (l.control as HTMLInputElement).placeholder)).toEqual(['', '', '']);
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
});
