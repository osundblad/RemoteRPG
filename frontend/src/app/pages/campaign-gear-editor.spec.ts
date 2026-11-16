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

  async function create(campaignHp: HitPoints = hitPoints, gear: Gear[] = [leather]) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BoardStore,
          useValue: {
            board: signal({
              hitPoints: campaignHp,
              stats: [{ id: 's1', name: 'Charisma', abbreviation: 'CHA' }],
              skills: [{ id: 'k1', name: 'Dodge', group: false }],
              gear,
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
    /** Chooses files in the hidden input of the upload button and waits until they are read. */
    const upload = async (label: string, files: File[]) => {
      const input = [...root.querySelectorAll<HTMLInputElement>('input[type=file]')].find(
        (i) => i.previousElementSibling?.textContent?.trim() === label,
      )!;
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
      for (let i = 0; i < 20 && !root.querySelector('.notice'); i++) {
        await settle();
      }
    };
    return { root, settle, button, type, upload };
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

  const axe: Gear = {
    id: 'w1',
    name: 'Axe',
    active: null,
    armor: [],
    stats: [],
    skills: [],
    weapon: true,
    damage: '1D6',
    skill: null,
    durabilityMax: 8,
    durability: null,
  };

  it('uploads weapons: a name the library has is replaced, keeping its id, the rest added', async () => {
    const { root, settle, button, upload } = await create(hitPoints, [leather, axe]);
    await upload('Upload weapons', [
      new File(
        [
          'axe: { damage: 1D8+1, durability: 10, stats: { CHA: 1, XYZ: 2 } }\nSword: { damage: 1D10 }\n',
        ],
        'arms.yaml',
      ),
    ]);

    expect(root.querySelector('.notice')?.textContent).toContain(
      '1 added and 1 replaced from arms.yaml; Save keeps them. Left out: axe XYZ.',
    );
    const names = [...root.querySelectorAll<HTMLInputElement>('input[aria-label="Weapon name"]')];
    expect(names.map((n) => n.value)).toEqual(['axe', 'Sword']);
    button('Save')[0].click();
    await settle();
    const saved = saveCampaignGear.mock.calls[0][0] as Gear[];
    expect(saved.map((g) => [g.id, g.name, g.damage ?? null, g.durabilityMax ?? null])).toEqual([
      ['g1', 'Leather', null, null],
      ['w1', 'axe', '1D8+1', 10],
      [null, 'Sword', '1D10', null],
    ]);
    expect(saved[1].stats).toEqual([{ statId: 's1', change: 1 }]);
  });

  it('puts the gear of an uploaded file in the gear list and its weapons in the weapon list', async () => {
    const { root, upload } = await create();
    await upload('Upload gear', [
      new File(
        ['gear:\n  Ring: { stats: { CHA: 1 } }\nweapons:\n  Club: { damage: 1D6 }\n'],
        'kit.yaml',
      ),
      new File(['not: [yaml'], 'broken.yaml'),
    ]);
    const values = (label: string) =>
      [...root.querySelectorAll<HTMLInputElement>(`input[aria-label="${label}"]`)].map(
        (n) => n.value,
      );
    expect(values('Gear name')).toEqual(['Leather', 'Ring']);
    expect(values('Weapon name')).toEqual(['Club']);
    expect(root.querySelector('.notice')?.textContent).toContain('2 added and 0 replaced');
    expect(root.querySelector('.notice')?.textContent).toContain('broken.yaml');
  });

  it('adds no more than the library has room for', async () => {
    const many = Array.from({ length: 99 }, (_, i) => ({
      ...leather,
      id: `g${i}`,
      name: `Piece ${i}`,
    }));
    const { root, upload } = await create(hitPoints, many);
    await upload('Upload weapons', [new File(['Sword: {}\nBow: {}\nPiece 3: {}\n'], 'arms.yaml')]);
    expect(root.querySelector('.notice')?.textContent).toContain(
      '1 added and 0 replaced from arms.yaml; Save keeps them. Left out: Bow (at most 100 gear), Piece 3 (gear has that name).',
    );
  });

  it('searches the gear and weapons by name, damage or skill, edits going to the piece shown', async () => {
    const { root, type } = await create(hitPoints, [
      leather,
      { ...leather, id: 'g2', name: 'Chain mail' },
      axe,
      { ...axe, id: 'w2', name: 'Sword', damage: '1D10', skill: 'Svärd' },
    ]);
    const search = root.querySelector(
      'input[aria-label="Search gear and weapons"]',
    ) as HTMLInputElement;
    const values = (label: string) =>
      [...root.querySelectorAll<HTMLInputElement>(`input[aria-label="${label}"]`)].map(
        (n) => n.value,
      );

    type(search, 'svärd');
    expect(values('Gear name')).toEqual([]);
    expect(root.textContent).toContain("No gear matches 'svärd'.");
    expect(values('Weapon name')).toEqual(['Sword']);
    type(search, '1d6');
    expect(values('Weapon name')).toEqual(['Axe']);
    type(search, 'CHAIN');
    expect(values('Gear name')).toEqual(['Chain mail']);
    type(root.querySelector('input[aria-label="Gear name"]') as HTMLInputElement, 'Chain shirt');
    type(search, '');
    expect(values('Gear name')).toEqual(['Leather', 'Chain shirt']);
  });
});
