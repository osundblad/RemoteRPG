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
});
