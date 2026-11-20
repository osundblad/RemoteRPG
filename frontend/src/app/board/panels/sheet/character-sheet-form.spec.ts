import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignStat, Gear, HitPoints } from '../../../core/models';
import { CharacterSheetForm } from './character-sheet-form';
import { SheetDraft } from './sheet-draft';

const stats: CampaignStat[] = [{ id: 's1', name: 'Strength', abbreviation: 'STR' }];

const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: false,
  tables: [],
  locationsReduceTotal: false,
};

const draft: SheetDraft = {
  stats: { s1: '14' },
  skills: [{ name: 'Broadsword', value: '55', experience: '', held: '' }],
  total: '12',
  locations: {},
  totalAp: '',
  locationAp: {},
  gear: [],
  weapons: [],
  tableId: null,
  description: '',
};

const ring: Gear = { id: 'lib1', name: 'Ring', active: null, armor: [], stats: [], skills: [] };

describe('CharacterSheetForm', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup() {
    const fixture = TestBed.createComponent(CharacterSheetForm);
    fixture.componentRef.setInput('draft', draft);
    fixture.componentRef.setInput('stats', stats);
    fixture.componentRef.setInput('hitPoints', hitPoints);
    fixture.componentRef.setInput('library', [ring]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const drafts: SheetDraft[] = [];
    const notices: string[] = [];
    fixture.componentInstance.draft.subscribe((d) => drafts.push(d));
    fixture.componentInstance.notice.subscribe((text) => notices.push(text));
    const type = (label: string, value: string) => {
      const input = el.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, el, drafts, notices, type };
  }

  it('reports each change as a new draft, leaving the one it was given as it was', () => {
    const { el, drafts, type, fixture } = setup();
    type('Strength', '15');
    type('Max HP of Total HP', '20');
    (
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Add skill',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    expect(drafts.at(-1)).toEqual({
      ...draft,
      stats: { s1: '15' },
      total: '20',
      skills: [...draft.skills, { name: '', value: '', experience: '', held: '' }],
    });
    expect(draft.stats).toEqual({ s1: '14' });
  });

  it('edits the gear and the weapons alike, each with the library pieces of its kind', () => {
    const { el } = setup();
    const sections = [...el.querySelectorAll('app-sheet-section.gear-edit')];
    expect(sections.map((s) => s.getAttribute('aria-label'))).toEqual([
      'Edit gear',
      'Edit weapons',
    ]);
    expect(sections.map((s) => s.querySelector('.upload')?.getAttribute('aria-label'))).toEqual([
      'Upload gear',
      'Upload weapons',
    ]);
    expect(sections.map((s) => !!s.querySelector('app-gear-picker'))).toEqual([true, false]);
  });

  it('drops gear files still being read when the form closes', async () => {
    const warn = vi.spyOn(console, 'warn');
    const { fixture, el, drafts, notices } = setup();
    const input = el.querySelector('[aria-label="Edit gear"] input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['gear:\n  Ring: {}\n'], 'loot.yaml')],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    fixture.destroy();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(drafts).toEqual([]);
    expect(notices).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});
