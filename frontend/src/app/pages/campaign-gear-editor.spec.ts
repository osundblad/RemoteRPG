import { signal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Gear, HitPoints } from '../core/models';
import { CampaignGearEditor } from './campaign-gear-editor';
import { NoticeService } from '../ui/notices';

const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [
    {
      id: 'humanoid',
      name: 'Humanoid',
      rolls: [{ name: 'Melee', die: 20 }],
      locations: [
        { id: 'l1', number: 3, name: 'Left arm', rolls: [{ from: 1, to: 10 }], box: null },
        { id: 'l2', number: 5, name: 'Chest', rolls: [{ from: 11, to: 20 }], box: null },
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

/** The newest notice told, kind and words. */
function told(): string | undefined {
  const notice = TestBed.inject(NoticeService).notices().at(-1);
  return notice && `${notice.kind}: ${notice.text}`;
}

describe('CampaignGearEditor', () => {
  let saveCampaignGear: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveCampaignGear = vi.fn(async () => undefined);
  });

  async function create(campaignHp: HitPoints = hitPoints, gear: Gear[] = [leather]) {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          board: signal({
            hitPoints: campaignHp,
            stats: [{ id: 's1', name: 'Charisma', abbreviation: 'CHA' }],
            skills: [{ id: 'k1', name: 'Dodge', group: false }],
            gear,
          }),
          saveCampaignGear,
        }),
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
      for (let i = 0; i < 20 && !told(); i++) {
        await settle();
      }
    };
    /** The names on the rows of the list, in order; an open row's from its name field. */
    const titles = (list: 'Gear' | 'Weapons') =>
      [...root.querySelectorAll(`ul[aria-label="${list}"] > li:not(.empty)`)].map(
        (li) =>
          li.querySelector('.title')?.textContent?.trim() ??
          li.querySelector<HTMLInputElement>('input.name')?.value,
      );
    /** Opens the row of the piece, or closes it when it is open. */
    const toggle = async (name: string) => {
      [...root.querySelectorAll<HTMLButtonElement>('.toggle')]
        .find(
          (b) =>
            b.querySelector('.title')?.textContent?.trim() === name ||
            b.getAttribute('aria-label') === `Close ${name}`,
        )!
        .click();
      await settle();
    };
    return { root, settle, button, type, upload, titles, toggle };
  }

  it('adds gear with armor points everywhere and at chosen locations, and a stat modifier', async () => {
    const { root, settle, button, type } = await create();
    expect(root.querySelector('input[aria-label="Gear name"]')).toBeNull();
    button('Add gear')[0].click();
    await settle();
    const names = root.querySelectorAll<HTMLInputElement>('input[aria-label="Gear name"]');
    expect(names).toHaveLength(1);
    type(names[0], 'Dragonskin');
    for (let i = 0; i < 3; i++) {
      button('Add AP')[0].click();
      await settle();
    }
    expect(button('Add AP')[0].disabled).toBe(true);
    type(root.querySelector('input[aria-label="AP of Dragonskin at every location"]')!, '1');
    type(root.querySelector('input[aria-label="AP of Dragonskin at Left arm"]')!, '6');
    button('Remove the armor points')[2].click();
    await settle();
    expect(button('Add AP')[0].disabled).toBe(false);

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

    button('Add stat modifier')[0].click();
    await settle();
    type(root.querySelector('input[aria-label="Modifier of the stat by Dragonskin"]')!, '-4');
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
    const { root, settle, button, type, titles } = await create();
    button('Add gear')[0].click();
    await settle();
    expect(root.querySelector('.problem')?.textContent).toContain('needs a name');
    type(root.querySelector('input[aria-label="Gear name"]') as HTMLInputElement, 'leather');
    expect(root.querySelector('.problem')?.textContent).toContain('two pieces of gear called');
    expect(button('Save')[0].disabled).toBe(true);
    button('Revert')[0].click();
    await settle();
    expect(titles('Gear')).toEqual(['Leather']);
    expect(root.querySelector('input[aria-label="Gear name"]')).toBeNull();
  });

  it('keeps a new piece open while it gets its name, and closes it on request', async () => {
    const { root, settle, button, type, titles } = await create();
    button('Add gear')[0].click();
    await settle();
    button('Add gear')[0].click();
    await settle();
    const names = () => [
      ...root.querySelectorAll<HTMLInputElement>('input[aria-label="Gear name"]'),
    ];
    expect(names()).toHaveLength(2);
    const first = names()[0];
    type(first, 'D');
    expect(names()).toHaveLength(2);
    expect(names()[0]).toBe(first);
    type(first, 'Dragonskin');

    // the second has no name yet, and its chevron closes it all the same
    button('Close gear')[0].click();
    await settle();
    expect(names().map((n) => n.value)).toEqual(['Dragonskin']);
    expect(titles('Gear')).toEqual(['Leather', 'Dragonskin', '(no name)']);
  });

  it('has no armor points without armor', async () => {
    const { root, toggle } = await create({ ...hitPoints, armorEnabled: false });
    await toggle('Leather');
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

  it('shows a line per piece, sorted by name, that opens to its editor one at a time', async () => {
    const { root, button, titles, toggle } = await create(hitPoints, [
      { ...leather, id: 'g2', name: 'chain mail' },
      leather,
      { ...axe, skill: 'Yxa' },
      { ...axe, id: 'w2', name: 'Arrow' },
    ]);
    expect(titles('Gear')).toEqual(['chain mail', 'Leather']);
    expect(titles('Weapons')).toEqual(['Arrow', 'Axe']);
    expect(button('Save')[0].disabled).toBe(true);
    const summaries = [...root.querySelectorAll('ul[aria-label="Weapons"] .summary')].map((s) =>
      s.textContent?.trim(),
    );
    expect(summaries).toEqual(['1D6 · 8', '1D6 · 8 · Yxa']);
    expect(root.querySelector('ul[aria-label="Gear"]')?.classList).toContain('compact');
    expect(root.querySelector('input[aria-label="Weapon name"]')).toBeNull();

    await toggle('Axe');
    expect(root.querySelector<HTMLInputElement>('input[aria-label="Weapon name"]')?.value).toBe(
      'Axe',
    );
    expect(root.querySelector('.toggle[aria-expanded=true]')?.getAttribute('aria-label')).toBe(
      'Close Axe',
    );
    // the open piece has one line: its name field, with download and delete, and no second title
    const open = root.querySelector('ul[aria-label="Weapons"] li.open')!;
    expect(open.querySelector('.title')).toBeNull();
    expect(open.querySelectorAll('input.name')).toHaveLength(1);
    expect(open.querySelector('.row button[aria-label="Download Axe"]')).not.toBeNull();
    expect(open.querySelector('.row button[aria-label="Remove Axe"]')).not.toBeNull();
    await toggle('Arrow');
    expect(
      [...root.querySelectorAll<HTMLInputElement>('input[aria-label="Weapon name"]')].map(
        (n) => n.value,
      ),
    ).toEqual(['Arrow']);
    await toggle('Arrow');
    expect(root.querySelector('input[aria-label="Weapon name"]')).toBeNull();
  });

  it('removes the pieces selected, or all those the search shows', async () => {
    const { root, settle, button, type, titles } = await create(hitPoints, [
      leather,
      { ...leather, id: 'g2', name: 'Chain mail' },
      { ...leather, id: 'g3', name: 'Ring' },
      axe,
    ]);
    const pick = async (name: string) => {
      (root.querySelector(`input[aria-label="Select ${name}"]`) as HTMLInputElement).click();
      await settle();
    };
    // a Delete button for the gear and one for the weapons
    expect(button('Delete').map((b) => b.disabled)).toEqual([true, true]);
    expect(root.textContent).toContain('Select all');
    await pick('Chain mail');
    await pick('Ring');
    expect(button('Delete').map((b) => b.disabled)).toEqual([false, true]);
    expect(button('Delete')[0].title).toBe('Delete the 2 selected');
    button('Delete')[0].click();
    await settle();
    expect(titles('Gear')).toEqual(['Leather']);
    expect(titles('Weapons')).toEqual(['Axe']);

    button('Revert')[0].click();
    await settle();
    type(
      root.querySelector('input[aria-label="Search gear and weapons"]') as HTMLInputElement,
      'ch',
    );
    const all = [...root.querySelectorAll<HTMLInputElement>('.selection input[type=checkbox]')];
    all[0].click();
    await settle();
    button('Delete')[0].click();
    await settle();
    type(root.querySelector('input[aria-label="Search gear and weapons"]') as HTMLInputElement, '');
    expect(titles('Gear')).toEqual(['Leather', 'Ring']);
    button('Save')[0].click();
    await settle();
    expect((saveCampaignGear.mock.calls[0][0] as Gear[]).map((g) => g.name)).toEqual([
      'Leather',
      'Ring',
      'Axe',
    ]);
  });

  it('downloads the library as a file that uploads back to the same pieces', async () => {
    let blob: Blob | null = null;
    const createObjectURL = URL.createObjectURL;
    const revokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b;
      return 'blob:library';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    try {
      const { settle, button, upload, titles } = await create(hitPoints, [
        { ...leather, stats: [{ statId: 's1', change: -1 }] },
        axe,
      ]);
      button('Download library')[0].click();
      await settle();
      const text = await blob!.text();
      expect(text).toBe(
        'gear:\n  Leather: { ap: 2, stats: { CHA: -1 } }\nweapons:\n  Axe: { damage: 1D6, durability: 8 }\n',
      );
      expect(click).toHaveBeenCalled();

      await upload('Upload gear', [new File([text.replace('1D6', '1D8')], 'Campaign gear.yaml')]);
      expect(told()).toContain('0 added and 2 replaced');
      expect(titles('Weapons')).toEqual(['Axe']);
      button('Save')[0].click();
      await settle();
      const saved = saveCampaignGear.mock.calls[0][0] as Gear[];
      expect(saved.map((g) => [g.id, g.damage ?? null])).toEqual([
        ['g1', null],
        ['w1', '1D8'],
      ]);
    } finally {
      URL.createObjectURL = createObjectURL;
      URL.revokeObjectURL = revokeObjectURL;
      click.mockRestore();
    }
  });

  it('uploads weapons: a name the library has is replaced, keeping its id, the rest added', async () => {
    const { settle, button, upload, titles } = await create(hitPoints, [leather, axe]);
    await upload('Upload weapons', [
      new File(
        [
          'Sword: { damage: 1D10 }\naxe: { damage: 1D8+1, durability: 10, stats: { CHA: 1, XYZ: 2 } }\n',
        ],
        'arms.yaml',
      ),
    ]);

    expect(told()).toContain(
      '1 added and 1 replaced from arms.yaml; Save keeps them. Left out: axe XYZ.',
    );
    expect(titles('Weapons')).toEqual(['axe', 'Sword']);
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
    const { upload, titles } = await create();
    await upload('Upload gear', [
      new File(
        ['gear:\n  Ring: { stats: { CHA: 1 } }\n  Amulet: {}\nweapons:\n  Club: { damage: 1D6 }\n'],
        'kit.yaml',
      ),
      new File(['not: [yaml'], 'broken.yaml'),
    ]);
    expect(titles('Gear')).toEqual(['Amulet', 'Leather', 'Ring']);
    expect(titles('Weapons')).toEqual(['Club']);
    expect(told()).toMatch(/^warning: 3 added and 0 replaced/); // something was left out
    expect(told()).toContain('broken.yaml');
  });

  it('adds no more than the library has room for', async () => {
    const many = Array.from({ length: 99 }, (_, i) => ({
      ...leather,
      id: `g${i}`,
      name: `Piece ${i}`,
    }));
    const { upload } = await create(hitPoints, many);
    await upload('Upload weapons', [new File(['Sword: {}\nBow: {}\nPiece 3: {}\n'], 'arms.yaml')]);
    expect(told()).toContain(
      '1 added and 0 replaced from arms.yaml; Save keeps them. Left out: Bow (at most 100 gear), Piece 3 (gear has that name).',
    );
  });

  it('searches the gear and weapons by name, damage or skill, edits going to the piece shown', async () => {
    const { root, type, titles, toggle } = await create(hitPoints, [
      leather,
      { ...leather, id: 'g2', name: 'Chain mail' },
      axe,
      { ...axe, id: 'w2', name: 'Sword', damage: '1D10', skill: 'Svärd' },
    ]);
    const search = root.querySelector(
      'input[aria-label="Search gear and weapons"]',
    ) as HTMLInputElement;

    type(search, 'svärd');
    expect(titles('Gear')).toEqual([]);
    expect(root.textContent).toContain("No gear matches 'svärd'.");
    expect(titles('Weapons')).toEqual(['Sword']);
    type(search, '1d6');
    expect(titles('Weapons')).toEqual(['Axe']);
    type(search, 'CHAIN');
    expect(titles('Gear')).toEqual(['Chain mail']);
    await toggle('Chain mail');
    type(root.querySelector('input[aria-label="Gear name"]') as HTMLInputElement, 'Chain shirt');
    type(search, '');
    expect(titles('Gear')).toEqual(['Chain shirt', 'Leather']);
  });
});
