import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { Gear, HitPoints } from '../core/models';
import { CampaignGearEditor } from './campaign-gear-editor';

const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [
    {
      id: 'humanoid',
      name: 'Humanoid',
      die: 20,
      locations: [
        { id: 'l1', number: 3, name: 'Left arm', rollFrom: 1, rollTo: 10, box: null },
        { id: 'l2', number: 5, name: 'Chest', rollFrom: 11, rollTo: 20, box: null },
      ],
      totalBox: null,
    },
  ],
  locationsReduceTotal: false,
  armorEnabled: true,
};

const leather: Gear = {
  id: 'g1',
  name: 'Leather',
  active: null,
  armor: [{ location: null, ap: 2 }],
  stats: [],
  skills: [],
};

describe('CampaignGearEditor', () => {
  let saveCampaignGear: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveCampaignGear = vi.fn(async () => undefined);
  });

  async function create(campaignHp: HitPoints = hitPoints) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BoardStore,
          useValue: {
            board: signal({
              hitPoints: campaignHp,
              stats: [{ id: 's1', name: 'Charisma', abbreviation: 'CHA' }],
              skills: [{ id: 'k1', name: 'Dodge', group: false }],
              gear: [leather],
            }),
            saveCampaignGear,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(CampaignGearEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    const button = (label: string) =>
      [...root.querySelectorAll('button')].filter(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      );
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { root, settle, button, type };
  }

  it('adds gear with armor points everywhere and at chosen locations, and a stat change', async () => {
    const { root, settle, button, type } = await create();
    button('Add gear')[0].click();
    await settle();
    const names = root.querySelectorAll<HTMLInputElement>('input[aria-label="Gear name"]');
    type(names[1], 'Dragonskin');
    for (let i = 0; i < 3; i++) {
      button('Add AP')[1].click();
      await settle();
    }
    expect(button('Add AP')[1].disabled).toBe(true);
    type(root.querySelector('input[aria-label="AP of Dragonskin at every location"]')!, '1');
    type(root.querySelector('input[aria-label="AP of Dragonskin at Left arm"]')!, '6');
    button('Remove the armor points')[3].click();
    await settle();
    expect(button('Add AP')[1].disabled).toBe(false);

    const where = root.querySelectorAll<HTMLSelectElement>(
      'select[aria-label="Where the armor of Dragonskin is"]',
    );
    where[1].value = '';
    where[1].dispatchEvent(new Event('change'));
    await settle();
    expect(root.querySelector('.problem')?.textContent).toContain('at the same place twice');
    where[1].value = '5';
    where[1].dispatchEvent(new Event('change'));
    await settle();
    expect(root.querySelector('.problem')).toBeNull();

    button('Add stat change')[1].click();
    await settle();
    type(root.querySelector('input[aria-label="Change of the stat by Dragonskin"]')!, '-4');
    button('Save')[0].click();
    await settle();
    expect(saveCampaignGear).toHaveBeenCalledWith([
      leather,
      {
        id: null,
        name: 'Dragonskin',
        active: null,
        armor: [
          { location: null, ap: 1 },
          { location: 5, ap: 6 },
        ],
        stats: [{ statId: 's1', change: -4 }],
        skills: [],
      },
    ]);
  });

  it('refuses gear without a name or with the same name twice, and reverts', async () => {
    const { root, settle, button, type } = await create();
    button('Add gear')[0].click();
    await settle();
    expect(root.querySelector('.problem')?.textContent).toContain('needs a name');
    const names = root.querySelectorAll<HTMLInputElement>('input[aria-label="Gear name"]');
    type(names[1], 'leather');
    expect(root.querySelector('.problem')?.textContent).toContain('two pieces of gear called');
    expect(button('Save')[0].disabled).toBe(true);
    button('Revert')[0].click();
    await settle();
    expect(root.querySelectorAll('input[aria-label="Gear name"]')).toHaveLength(1);
  });

  it('has no armor points without armor', async () => {
    const { root } = await create({ ...hitPoints, armorEnabled: false });
    expect(root.querySelector('input[aria-label^="AP of Leather"]')).toBeNull();
    expect(root.textContent).not.toContain('Add AP');
    expect(root.textContent).toContain('Switch on Armor points under Hit points');
  });
});
