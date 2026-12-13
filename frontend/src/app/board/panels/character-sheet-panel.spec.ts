import { DifficultyRings } from '../difficulty-ring';
import thrownYaml from '../../../../../src/test/resources/data/Drakar & Demoner/gear/kastvapen.yaml' with {
  loader: 'text',
};
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardActions } from '../../pages/board/board-actions';
import { CreatureSaving } from '../creature-saving';
import {
  CampaignStat,
  CharacterSheet,
  Gear,
  HitPoints,
  Resource,
  SheetLayoutNode,
  Token,
} from '../../core/models';
import { ResourceChanges } from '../resource-changes';
import { CharacterSheetPanel } from './character-sheet-panel';
import { deflatedZip, oneFileEach } from '../../../testing/zip';
import { UnsavedWork } from '../../ui/unsaved-work';

const stats: CampaignStat[] = [
  { id: 's1', name: 'Strength', abbreviation: 'STR' },
  { id: 's2', name: 'Power', abbreviation: 'POW' },
];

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
        { id: 'l1', number: 1, name: 'Head', rolls: [{ from: 20, to: 20 }], box: null },
        { id: 'l2', number: 2, name: 'Chest', rolls: [{ from: 10, to: 12 }], box: null },
      ],
      totalBox: null,
    },
  ],
  locationsReduceTotal: false,
};

const token = {
  id: 't1',
  type: 'NPC',
  label: 'Orc 1',
  characterId: 'c1',
} as Token;

function sheet(extra: Partial<CharacterSheet> = {}): CharacterSheet {
  return {
    characterId: 'c1',
    tokenIds: ['t1'],
    stats: [
      { statId: 's2', value: 9 },
      { statId: 's1', value: 14 },
    ],
    skills: [{ name: 'Broadsword', value: 55 }],
    total: { max: 12, current: 12 },
    locations: [
      { locationId: 'l2', max: 5, current: 0 },
      { locationId: 'l1', max: 4, current: 3 },
    ],
    ...extra,
  };
}

const dragonskin: Gear = {
  id: 'g1',
  name: 'Dragonskin',
  active: true,
  armor: [{ location: null, ap: 6 }],
  stats: [{ statId: 's1', change: -4 }],
  skills: [{ name: 'broadsword', change: 5 }],
};

const sword: Gear = {
  id: 'w1',
  name: 'Sword',
  active: true,
  armor: [],
  stats: [],
  skills: [],
  weapon: true,
  damage: '1D8',
  durability: 3,
  durabilityMax: 12,
};

const armored: HitPoints = { ...hitPoints, armorEnabled: true };

/** A stat's value as shown, its parts (e.g. "12" and "(-4)") apart by a space. */
function partsOf(dd: Element): string {
  const parts = dd.querySelectorAll('.modified > *');
  return parts.length
    ? [...parts].map((p) => p.textContent?.trim()).join(' ')
    : (dd.textContent?.trim() ?? '');
}

/** The names on the rows of a compact gear or weapon list in Edit sheet, in order; an open row's from its name field. */
function rowTitles(root: HTMLElement, list: 'Gear' | 'Weapons'): (string | undefined)[] {
  return [...root.querySelectorAll(`ul[aria-label="${list}"] > li:not(.empty)`)].map(
    (li) =>
      li.querySelector('.title')?.textContent?.trim() ??
      li.querySelector<HTMLInputElement>('input.name')?.value,
  );
}

/** Opens the row of a piece in Edit sheet, or closes it when it is open. */
function toggleRow(root: HTMLElement, name: string): void {
  [...root.querySelectorAll<HTMLButtonElement>('.toggle')]
    .find(
      (b) =>
        b.querySelector('.title')?.textContent?.trim() === name ||
        b.getAttribute('aria-label') === `Close ${name}`,
    )!
    .click();
}

describe('CharacterSheetPanel', () => {
  let changedSheet: ReturnType<typeof signal<CharacterSheet | null>>;
  let loadSheet: ReturnType<typeof vi.fn>;
  let setCurrentHp: ReturnType<typeof vi.fn>;
  let uploadSheet: ReturnType<typeof vi.fn>;
  let setExperience: ReturnType<typeof vi.fn>;
  let setStatModifier: ReturnType<typeof vi.fn>;
  let setSheetGearActive: ReturnType<typeof vi.fn>;
  let setSheetWeaponDurability: ReturnType<typeof vi.fn>;
  let isGm: ReturnType<typeof signal<boolean>>;
  let sheetRoll: ReturnType<typeof vi.fn>;
  /** The ring of difficulties: whether the campaign offers one, and the tests it was opened for. */
  let rings: { offered: ReturnType<typeof signal<boolean>>; openFor: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    isGm = signal(false);
    sheetRoll = vi.fn();
    rings = { offered: signal(false), openFor: vi.fn(() => rings.offered()) };
    setSheetGearActive = vi.fn(async (_token: string, _gearId: string, active: boolean) =>
      sheet({ gear: [{ ...dragonskin, active }] }),
    );
    setSheetWeaponDurability = vi.fn(async (_token: string, _gearId: string, durability: number) =>
      sheet({ gear: [{ ...sword, durability }] }),
    );
    changedSheet = signal<CharacterSheet | null>(null);
    loadSheet = vi.fn(async () => sheet());
    setCurrentHp = vi.fn(async () => sheet({ total: { max: 12, current: 7 } }));
    uploadSheet = vi.fn(async () => sheet({ skills: [] }));
    setExperience = vi.fn(async (_token: string, name: string, experience: number) =>
      sheet({ skills: [{ name, value: 55, experience }] }),
    );
    setStatModifier = vi.fn(async (_token: string, statId: string, modifier: number) =>
      sheet({
        stats: [
          { statId: 's2', value: 9 },
          { statId: 's1', value: 14, ...(statId === 's1' ? { modifier } : {}) },
        ],
      }),
    );
  });

  async function create(campaignHp: HitPoints = hitPoints, trackExperience = false) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BoardActions,
          useValue: {
            changedSheet,
            loadSheet,
            setCurrentHp,
            uploadSheet,
            setExperience,
            setStatModifier,
            setSheetGearActive,
            setSheetWeaponDurability,
            isGm,
            sheetRoll,
          },
        },
        { provide: DifficultyRings, useValue: rings },
      ],
    });
    const fixture = TestBed.createComponent(CharacterSheetPanel);
    fixture.componentRef.setInput('token', token);
    fixture.componentRef.setInput('stats', stats);
    fixture.componentRef.setInput('hitPoints', campaignHp);
    fixture.componentRef.setInput('trackExperience', trackExperience);
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    await settle();
    const root = fixture.nativeElement as HTMLElement;
    const hp = (name: string) =>
      root.querySelector(`input[aria-label="Current HP of ${name}"]`) as HTMLInputElement;
    const upload = async (text: string) => {
      const input = root.querySelector('.actions input[type=file]') as HTMLInputElement;
      Object.defineProperty(input, 'files', {
        value: [new File([text], 'orc.yaml')],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      await settle();
    };
    return { fixture, root, hp, upload, settle };
  }

  it('only shows the sheet when read only: no buttons, HP inputs or experience steppers', async () => {
    const { fixture, root, settle } = await create(hitPoints, true);
    fixture.componentRef.setInput('readOnly', true);
    await settle();
    expect(root.querySelector('.actions')).toBeNull();
    expect(root.querySelector('button.corner')).toBeNull();
    expect(root.querySelector('legend')?.classList).not.toContain('editable');
    expect(root.querySelector('.hp input')).toBeNull();
    expect(root.querySelector('[aria-label="Current HP of Head"]')?.textContent?.trim()).toBe('3');
    expect(root.querySelector('app-stepper')).toBeNull();
    expect(root.querySelector('.stats .step')).toBeNull();
    expect(root.querySelector('button.heal')).toBeNull();
    expect(root.querySelector('button.roll')).toBeNull();
  });

  it("rolls a stat by its id and a skill by its name when clicked, from the token's sheet", async () => {
    const { root } = await create();
    const roll = (text: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button.roll')]
        .find((b) => b.textContent?.trim() === text)!
        .click();

    roll('STR');
    roll('Broadsword');

    expect(sheetRoll.mock.calls).toEqual([
      ['t1', 'STAT', 's1'],
      ['t1', 'SKILL', 'Broadsword'],
    ]);
  });

  describe('choosing how hard to roll', () => {
    const button = (root: HTMLElement, text: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button.roll')].find(
        (b) => b.textContent?.trim() === text,
      )!;
    const rightClick = (target: HTMLElement) => {
      const event = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 30,
        clientY: 40,
      });
      target.dispatchEvent(event);
      return event;
    };

    it('opens the ring at the pointer on a right-click on a skill, a stat or an attack', async () => {
      rings.offered.set(true);
      loadSheet.mockResolvedValue(sheet({ gear: [{ ...sword, skill: 'Broadsword' }] }));
      const { root } = await create();

      expect(button(root, 'Broadsword').title).toBe(
        'Roll Broadsword (55); right-click to choose how hard',
      );
      expect(rightClick(button(root, 'Broadsword')).defaultPrevented).toBe(true);
      rightClick(button(root, 'STR'));
      rightClick(button(root, 'Sword'));

      expect(rings.openFor.mock.calls.map(([r]) => r)).toEqual([
        { tokenId: 't1', kind: 'SKILL', name: 'Broadsword', label: 'Broadsword', x: 30, y: 40 },
        { tokenId: 't1', kind: 'STAT', name: 's1', label: 'Strength', x: 30, y: 40 },
        { tokenId: 't1', kind: 'SKILL', name: 'Broadsword', label: 'Broadsword', x: 30, y: 40 },
      ]);
      expect(sheetRoll).not.toHaveBeenCalled();
    });

    it('opens it on a Shift+click too, which rolls at once when there is nothing to choose', async () => {
      const { root } = await create();
      const shiftClick = () =>
        button(root, 'Broadsword').dispatchEvent(
          new MouseEvent('click', { bubbles: true, shiftKey: true }),
        );

      shiftClick();
      expect(sheetRoll).toHaveBeenLastCalledWith('t1', 'SKILL', 'Broadsword');
      rings.offered.set(true);
      shiftClick();
      expect(rings.openFor).toHaveBeenCalledTimes(2);
      expect(sheetRoll).toHaveBeenCalledTimes(1);
    });

    it("rolls at once on a right-click when the campaign offers no choice, keeping the browser's menu shut", async () => {
      const { root } = await create();

      expect(button(root, 'Broadsword').title).toBe('Roll Broadsword (55)');
      expect(rightClick(button(root, 'Broadsword')).defaultPrevented).toBe(true);
      rightClick(button(root, 'STR'));

      expect(sheetRoll.mock.calls).toEqual([
        ['t1', 'SKILL', 'Broadsword'],
        ['t1', 'STAT', 's1'],
      ]);
    });
  });

  describe('sections', () => {
    beforeEach(() => localStorage.removeItem('rrpg.sheet.foldedSections'));

    const headings = (root: HTMLElement) =>
      [...root.querySelectorAll('app-sheet-section .heading')].map((h) => h.textContent?.trim());

    it('are boxed under headings, gear as Gear/Effects', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [sword, dragonskin] }));
      const { root } = await create();
      expect(headings(root)).toEqual(['Stats', 'Skills', 'Hit points', 'Gear/Effects', 'Weapons']);
      expect(root.querySelector('app-sheet-section [aria-label="Stats"]')).not.toBeNull();
    });

    it('fold with the arrow after the heading and by clicking the heading, and stay folded', async () => {
      const { root, settle } = await create();
      const skills = () =>
        [...root.querySelectorAll('app-sheet-section')].find(
          (s) => s.querySelector('.heading')?.textContent?.trim() === 'Skills',
        )!;
      const arrow = () => skills().querySelector('button.fold') as HTMLButtonElement;
      expect(arrow().getAttribute('aria-expanded')).toBe('true');
      expect(skills().querySelector('ul.skills')).not.toBeNull();

      arrow().click();
      await settle();
      expect(skills().classList.contains('folded')).toBe(true);
      expect(skills().querySelector('ul.skills')).toBeNull();
      expect(arrow().getAttribute('aria-label')).toBe('Unfold Skills');
      expect(JSON.parse(localStorage.getItem('rrpg.sheet.foldedSections')!)).toEqual(['skills']);

      skills()
        .querySelector('.section-head')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      await settle();
      expect(skills().querySelector('ul.skills')).not.toBeNull();
      expect(localStorage.getItem('rrpg.sheet.foldedSections')).toBe('[]');
    });

    it('start folded as they were left, also when editing', async () => {
      localStorage.setItem('rrpg.sheet.foldedSections', JSON.stringify(['stats', 'weapons']));
      loadSheet.mockResolvedValue(sheet({ gear: [sword] }));
      const { root, fixture, settle } = await create();
      expect(root.querySelector('dl.stats')).toBeNull();
      expect(root.querySelector('.weapon-list')).toBeNull();
      expect(root.querySelector('ul.skills')).not.toBeNull();

      fixture.componentRef.setInput('editing', true);
      await settle();
      expect(headings(root)).toEqual(['Stats', 'Skills', 'Hit points', 'Gear/Effects', 'Weapons']);
      expect(root.querySelector('.edit .stats')).toBeNull();
      expect(root.querySelector('[aria-label="Edit weapons"] app-gear-editor')).toBeNull();
      expect(root.querySelector('[aria-label="Edit gear"] app-gear-editor')).not.toBeNull();
    });

    it('ignore what cannot be read from storage', async () => {
      localStorage.setItem('rrpg.sheet.foldedSections', '{not json');
      const { root } = await create();
      expect(root.querySelector('dl.stats')).not.toBeNull();
    });
  });

  it('says how to fill in an empty sheet: the pencil, or a sheet file', async () => {
    loadSheet = vi.fn(async () =>
      sheet({ stats: [], skills: [], total: undefined, locations: [] }),
    );
    const { root } = await create();
    expect(root.textContent).toContain(
      'No sheet yet: press the pencil (or double-click the name) to fill it in, or upload a sheet file.',
    );
  });

  it('is titled with the token name and type', async () => {
    const { root } = await create();
    expect(root.querySelector('legend')?.textContent?.trim()).toBe('Orc 1 (NPC)');
  });

  it('shows the stats in campaign order, the skills, and HP by the campaign locations', async () => {
    const { root, hp } = await create();
    expect(loadSheet).toHaveBeenCalledWith('t1');
    expect(
      [...root.querySelectorAll('.stats dt .abbreviation')].map((e) => e.textContent?.trim()),
    ).toEqual(['STR', 'POW']);
    expect([...root.querySelectorAll('.stats dd')].map((e) => e.textContent?.trim())).toEqual([
      '14',
      '9',
    ]);
    expect(root.querySelector('.skills')?.textContent).toContain('Broadsword');
    expect([...root.querySelectorAll('.hp .name')].map((e) => e.textContent)).toEqual([
      'Total HP',
      'Head',
      'Chest',
    ]);
    expect(hp('Head').value).toBe('3');
    // Total HP, then the HP column header above the locations, then Head and Chest.
    expect(root.querySelector('.hp li:nth-child(2)')?.classList).toContain('hp-columns');
    expect(root.querySelector('.hp li:nth-child(4)')?.classList).toContain('down');
  });

  it('shows the rolls of the hit die that hit each location, none for Total HP', async () => {
    const { root } = await create();
    const rolls = [...root.querySelectorAll('.hp li:not(.hp-columns) .rolls')];
    // The text read out includes the hidden "hit on"; the visible part is just the rolls.
    expect(rolls.map((e) => e.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '',
      'hit on 20',
      'hit on 10-12',
    ]);
    expect(rolls.map((e) => e.querySelector('.sr-only')?.textContent)).toEqual([
      undefined,
      'hit on ',
      'hit on ',
    ]);
    expect(rolls.map((e) => e.getAttribute('title'))).toEqual([null, 'Hit on 20', 'Hit on 10-12']);
  });

  it('makes the rolls column as wide as the longest rolls', async () => {
    const d100 = {
      ...hitPoints.tables[0],
      rolls: [{ name: 'Melee', die: 100 }],
      locations: [
        { id: 'l1', number: 1, name: 'Head', rolls: [{ from: 1, to: 50 }], box: null },
        { id: 'l2', number: 2, name: 'Chest', rolls: [{ from: 51, to: 100 }], box: null },
      ],
    };
    const { root } = await create({ ...hitPoints, tables: [d100] });
    expect(
      (root.querySelector('ul.hp') as HTMLElement).style.getPropertyValue('--rolls-chars'),
    ).toBe('6');
  });

  it('shows no rolls column when the campaign uses no hit locations', async () => {
    const { root } = await create({ ...hitPoints, hitLocationsUsed: false });
    expect(root.querySelector('.hp .name')?.textContent).toBe('Total HP');
    expect(root.querySelector('.hp .rolls')).toBeNull();
  });

  it('lowers and raises a stat with - and +, and resets it by clicking the modified value', async () => {
    const { root, settle, fixture } = await create();
    fixture.componentRef.setInput('modifierStyle', 'DELTA');
    await settle();
    const button = (label: string) =>
      root.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
    const str = () => root.querySelector('.stats div') as HTMLElement;
    const value = () => partsOf(str().querySelector('dd')!);
    expect(button('Lower Strength temporarily').title).toBe('Lower Strength temporarily');
    expect(button('Raise Strength temporarily').title).toBe('Raise Strength temporarily');
    expect(str().querySelector('dt')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('− STR +');

    button('Lower Strength temporarily').click();
    button('Lower Strength temporarily').click();
    await settle();
    expect(setStatModifier.mock.calls).toEqual([
      ['t1', 's1', -1],
      ['t1', 's1', -2],
    ]);
    expect(str().classList).toContain('lowered');
    expect(str().title).toBe('Strength: 14 lowered to 12');
    expect(value()).toBe('12 (-2)');

    (str().querySelector('.modified') as HTMLButtonElement).click();
    await settle();
    expect(setStatModifier).toHaveBeenLastCalledWith('t1', 's1', 0);
    expect(value()).toBe('14');

    button('Raise Strength temporarily').click();
    await settle();
    expect(str().classList).toContain('raised');
    expect(value()).toBe('15 (+1)');
  });

  it('shows a modified stat the way the campaign chose', async () => {
    loadSheet.mockResolvedValue(
      sheet({
        stats: [
          { statId: 's1', value: 16, modifier: -4 },
          { statId: 's2', value: 9, modifier: 2 },
        ],
      }),
    );
    const { fixture, root, settle } = await create();
    const shown = () => [...root.querySelectorAll('.stats dd')].map(partsOf);
    expect(shown()).toEqual(['16 ▼ 12', '9 ▲ 11']);

    fixture.componentRef.setInput('modifierStyle', 'STRUCK');
    await settle();
    expect(shown()).toEqual(['16 12', '9 11']);
    expect(root.querySelector('.stats s.base')?.textContent).toBe('16');

    fixture.componentRef.setInput('modifierStyle', 'DELTA');
    await settle();
    expect(shown()).toEqual(['12 (-4)', '11 (+2)']);
  });

  it('leaves out Total HP or the locations the campaign does not use, and all HP when they are off', async () => {
    const { root } = await create({ ...hitPoints, totalHpUsed: false });
    expect([...root.querySelectorAll('.hp .name')].map((e) => e.textContent)).toEqual([
      'Head',
      'Chest',
    ]);
    TestBed.resetTestingModule();
    const off = await create({ ...hitPoints, enabled: false });
    expect(off.root.querySelector('.hp')).toBeNull();
  });

  it('saves changed current HP once it has not been changed for 10 seconds', async () => {
    const { fixture, hp, root } = await create();
    vi.useFakeTimers();
    try {
      const type = async (name: string, value: string) => {
        hp(name).value = value;
        hp(name).dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await vi.advanceTimersByTimeAsync(0);
      };
      await type('Total HP', '8');
      await vi.advanceTimersByTimeAsync(6_000);
      await type('Total HP', '7');
      await type('Head', '3'); // the stored value: nothing to save
      // The note tells the same delay the save waits for.
      expect(root.querySelector('.unsaved-note')?.textContent).toContain(
        'saved 10 s after the last change',
      );
      await vi.advanceTimersByTimeAsync(9_999);
      expect(setCurrentHp).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      fixture.detectChanges();
      expect(setCurrentHp.mock.calls).toEqual([['t1', null, 7]]);
      expect(hp('Total HP').value).toBe('7');
      expect(root.querySelector('.unsaved-note')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves the current HP typed when a reload for a new version asks, and no longer once the panel is gone', async () => {
    const { fixture, hp } = await create();
    const work = TestBed.inject(UnsavedWork);
    hp('Total HP').value = '7';
    hp('Total HP').dispatchEvent(new Event('input'));
    fixture.detectChanges();

    await work.saveAll();
    expect(setCurrentHp.mock.calls).toEqual([['t1', null, 7]]);

    fixture.destroy();
    setCurrentHp.mockClear();
    await work.saveAll();
    expect(setCurrentHp).not.toHaveBeenCalled();
  });

  it('saves at once with Save now, and shows why the server refused', async () => {
    setCurrentHp.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { message: 'Too low' } }),
    );
    const { fixture, hp, root, settle } = await create();
    hp('Head').value = '-5';
    hp('Head').dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (root.querySelector('.unsaved-note button') as HTMLButtonElement).click();
    await settle();
    expect(setCurrentHp).toHaveBeenCalledWith('t1', 'l1', -5);
    expect(hp('Head').value).toBe('3');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Too low');
  });

  it('heals all with the button on the Total HP line, the locations first, saved at once', async () => {
    loadSheet.mockResolvedValue(sheet({ total: { max: 12, current: 5 } }));
    setCurrentHp.mockImplementation(async () =>
      sheet({
        total: { max: 12, current: 12 },
        locations: [
          { locationId: 'l2', max: 5, current: 5 },
          { locationId: 'l1', max: 4, current: 4 },
        ],
      }),
    );
    const { root, hp, settle } = await create();
    const heal = () => root.querySelector('button[aria-label="Heal"]') as HTMLButtonElement;
    expect(heal().closest('li')?.querySelector('.name')?.textContent).toBe('Total HP');
    expect(heal().disabled).toBe(false);

    heal().click();
    await settle();
    expect(setCurrentHp.mock.calls).toEqual([
      ['t1', 'l1', 4],
      ['t1', 'l2', 5],
      ['t1', null, 12],
    ]);
    expect(hp('Head').value).toBe('4');
    expect(heal().disabled).toBe(true);
  });

  it('puts Heal beside the column headers when the campaign has no Total HP', async () => {
    const { root } = await create({ ...hitPoints, totalHpUsed: false });
    const heal = root.querySelector('button[aria-label="Heal"]') as HTMLButtonElement;
    expect(heal.closest('li')?.classList).toContain('hp-columns');
  });

  it('refuses current HP outside -999 to max without saving it', async () => {
    const { fixture, hp, root } = await create();
    hp('Head').value = '9';
    hp('Head').dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('from -999 to 4');
    expect(root.querySelector('.unsaved-note')).toBeNull();
  });

  it('keeps the sheet when the token moves, and saves changes when another token is selected', async () => {
    const { fixture, hp, root, settle } = await create();
    hp('Total HP').value = '5';
    hp('Total HP').dispatchEvent(new Event('input'));
    fixture.componentRef.setInput('token', { ...token, x: 3, y: 4 });
    await settle();
    expect(loadSheet).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.hint')).toBeNull();
    expect(setCurrentHp).not.toHaveBeenCalled();

    fixture.componentRef.setInput('token', { ...token, id: 't2' });
    await settle();
    expect(setCurrentHp).toHaveBeenCalledWith('t1', null, 5);
    expect(loadSheet).toHaveBeenLastCalledWith('t2');
  });

  it('uploads a sheet file to the token it was chosen for, not one selected while it is read', async () => {
    const { fixture, root, settle } = await create();
    const input = root.querySelector('.actions input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['stats:\n  STR: 15\n'], 'orc.yaml')],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    fixture.componentRef.setInput('token', { ...token, id: 't2' });
    await settle();
    expect(uploadSheet).not.toHaveBeenCalledWith('t2', expect.anything());
  });

  it('does not save typed HP over a change someone else made meanwhile, and says so', async () => {
    const { fixture, hp, root, settle } = await create();
    hp('Total HP').value = '5';
    hp('Total HP').dispatchEvent(new Event('input'));
    hp('Head').value = '2';
    hp('Head').dispatchEvent(new Event('input'));
    changedSheet.set(sheet({ total: { max: 12, current: 4 } })); // the GM's damage
    await settle();
    expect(hp('Total HP').value).toBe('4');
    expect(root.querySelector('.hint[role=status]')?.textContent).toContain('someone else');

    fixture.componentRef.setInput('token', { ...token, id: 't2' }); // saves what is left to save
    await settle();
    expect(setCurrentHp.mock.calls).toEqual([['t1', 'l1', 2]]);
  });

  it('follows sheet changes for its token from other people', async () => {
    const { fixture, hp } = await create();
    changedSheet.set(sheet({ tokenIds: ['t9'], total: { max: 12, current: 1 } }));
    fixture.detectChanges();
    expect(hp('Total HP').value).toBe('12');
    changedSheet.set(sheet({ total: { max: 12, current: 2 } }));
    fixture.detectChanges();
    expect(hp('Total HP').value).toBe('2');
  });

  it('uploads a sheet file, ignoring its name and type', async () => {
    const { root, upload } = await create();
    await upload('type: PC\nname: Somebody else\nstats:\n  STR: 15\nhp:\n  total: 13\n');
    expect(uploadSheet).toHaveBeenCalledWith('t1', {
      stats: { STR: 15 },
      skills: {},
      hp: { total: 13, locations: {} },
    });
    expect(root.querySelector('.skills')).toBeNull();
  });

  it('uploads what it can use from a bad sheet file and says what it left out', async () => {
    const { root, upload } = await create();
    await upload(
      'stats:\n  STR: lots\n  LUCK: 3\n  POW: 11\nhp:\n  locations:\n    Tail: 2\n    head: 4\n',
    );
    expect(uploadSheet).toHaveBeenCalledWith('t1', {
      stats: { POW: 11 },
      skills: {},
      hp: { total: null, locations: { head: 4 } },
    });
    expect(root.querySelector('.hint[role=status]')?.textContent).toContain(
      'Left out: STR lots, LUCK, Tail.',
    );
  });

  it('changes the experience in a skill with + and - when the campaign tracks it', async () => {
    const { root } = await create();
    expect(root.querySelector('.xp')).toBeNull();
    TestBed.resetTestingModule();
    loadSheet.mockResolvedValue(
      sheet({ skills: [{ name: 'Broadsword', value: 55, experience: 1 }] }),
    );
    const tracked = await create(hitPoints, true);
    const step = (label: string) =>
      tracked.root.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
    const count = () => tracked.root.querySelector('.xp .count')?.textContent?.trim();
    expect(count()).toBe('1');
    step('More experience in Broadsword').click();
    tracked.fixture.detectChanges();
    step('More experience in Broadsword').click();
    tracked.fixture.detectChanges();
    expect(count()).toBe('3');
    await tracked.settle();
    expect(setExperience.mock.calls).toEqual([
      ['t1', 'Broadsword', 2],
      ['t1', 'Broadsword', 3],
    ]);
    expect(count()).toBe('3');
    step('Less experience in Broadsword').click();
    await tracked.settle();
    expect(setExperience).toHaveBeenLastCalledWith('t1', 'Broadsword', 2);

    loadSheet.mockResolvedValue(sheet());
    tracked.fixture.componentRef.setInput('token', { ...token, id: 't2' });
    await tracked.settle();
    expect(count()).toBe('0');
    expect(step('Less experience in Broadsword').disabled).toBe(true);
  });

  it('changes what is held back from the player for the GM, who grants it in the campaign settings', async () => {
    isGm.set(true);
    loadSheet.mockResolvedValue(
      sheet({ skills: [{ name: 'Broadsword', value: 55, experience: 1, heldExperience: 2 }] }),
    );
    setExperience.mockImplementation(async (_token: string, name: string, held: number) =>
      sheet({ skills: [{ name, value: 55, experience: 1, heldExperience: held }] }),
    );
    const { root, settle, fixture } = await create(hitPoints, true);
    const step = (label: string) =>
      root.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
    const grant = () =>
      [...root.querySelectorAll('button')].find((b) => /grant/i.test(b.textContent ?? ''));
    expect(root.querySelector('[aria-label="Experience in Broadsword"]')?.textContent).toBe('1');
    expect(root.querySelector('.xp.accent .count')?.textContent?.trim()).toBe('2');
    step('More held experience in Broadsword').click();
    await settle();
    expect(setExperience).toHaveBeenLastCalledWith('t1', 'Broadsword', 3);
    expect(root.querySelector('.xp .count')?.textContent?.trim()).toBe('3');
    // the sheet has no grant of its own: the campaign's skills settings grant every character's at once
    expect(grant()).toBeUndefined();
    fixture.componentRef.setInput('trackExperience', false);
    await settle();
    expect(root.querySelector('.xp')).toBeNull();
  });

  it('refuses a file that is not a sheet file', async () => {
    const { root, upload } = await create();
    await upload('- a list');
    expect(uploadSheet).not.toHaveBeenCalled();
    expect(root.querySelector('.problems')?.textContent).toContain('The file must list');
  });

  it('leaves out its name, buttons and frame when bare, as in the sheet window', async () => {
    const { root, fixture, settle } = await create();
    fixture.componentRef.setInput('canOpenWindow', true);
    fixture.componentRef.setInput('bare', true);
    await settle();

    expect(root.querySelector('legend')).toBeNull();
    expect(root.querySelector('button.corner')).toBeNull();
    expect(root.querySelector('fieldset')?.classList).toContain('bare');
    expect(root.querySelector('.stats')).not.toBeNull();
  });

  it('opens Edit sheet from the pencil on its title, or a double-click or F2 on the name', async () => {
    const { root, fixture } = await create();
    let requested = 0;
    fixture.componentInstance.editRequested.subscribe(() => requested++);
    const pencil = root.querySelector<HTMLButtonElement>('button.corner')!;
    expect(pencil.getAttribute('aria-label')).toBe('Edit sheet');
    const legend = root.querySelector('legend')!;
    expect(legend.title).toBe('Orc 1 (NPC): double-click to edit the sheet');

    pencil.click();
    legend.dispatchEvent(new MouseEvent('dblclick'));
    legend.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }));

    expect(requested).toBe(3);
  });

  it('keeps the file buttons on a row of their own, apart from Save, and names the form in its title', async () => {
    const { root, fixture, settle } = await create();
    const labels = () =>
      [...root.querySelectorAll('.actions')].map((row) =>
        [...row.querySelectorAll('button')].map((b) => b.textContent?.trim()),
      );
    // No Edit sheet button: the pencil on the title opens the form.
    expect(labels()).toEqual([['Download', 'Upload']]);

    fixture.componentRef.setInput('editing', true);
    await settle();
    expect(labels()).toEqual([
      ['Save', 'Cancel'],
      ['Download', 'Upload'],
    ]);
    expect(root.querySelector('legend')?.textContent?.trim()).toBe('Edit Orc 1 (NPC)');
    expect(root.querySelector('button.corner')).toBeNull();
  });

  it("saves the GM's NPC to the creature library, as the form has it while it is open", async () => {
    isGm.set(true);
    const saveToken = vi.fn(async () => undefined);
    TestBed.overrideProvider(CreatureSaving, { useValue: { saveToken } });
    const { root, fixture, settle } = await create();
    const files = () =>
      [...root.querySelectorAll('.actions.files button')].map((b) => b.textContent?.trim());
    const save = () =>
      [...root.querySelectorAll<HTMLButtonElement>('.actions.files button')].find(
        (b) => b.textContent?.trim() === 'Save to campaign',
      );
    expect(files()).toEqual(['Download', 'Upload', 'Save to campaign']);
    save()!.click();
    expect(saveToken).toHaveBeenLastCalledWith(token, sheet());

    fixture.componentRef.setInput('editing', true);
    await settle();
    const strength = root.querySelector('input[aria-label="Strength"]') as HTMLInputElement;
    strength.value = '15';
    strength.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    save()!.click();
    const [, shown] = saveToken.mock.lastCall! as unknown as [Token, CharacterSheet];
    expect(shown.stats).toContainEqual({ statId: 's1', value: 15 });

    fixture.componentRef.setInput('token', { ...token, type: 'PC' });
    await settle();
    expect(save()).toBeUndefined();
    fixture.componentRef.setInput('token', token);
    isGm.set(false);
    await settle();
    expect(save()).toBeUndefined();
  });

  it("downloads the sheet with the token's size and color, for new tokens made from the file", async () => {
    const { root, settle, fixture } = await create();
    fixture.componentRef.setInput('token', { ...token, size: 2, color: '#556b2f' });
    await settle();
    let blob: Blob | null = null;
    const createObjectURL = URL.createObjectURL;
    const revokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b;
      return 'blob:sheet';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    try {
      [...root.querySelectorAll<HTMLButtonElement>('.actions.files button')]
        .find((b) => b.textContent?.trim() === 'Download')!
        .click();
      const text = await blob!.text();
      expect(text).toContain('name: Orc 1\nsize: 2\ncolor: "#556b2f"\n');
      expect(text).not.toContain('picture');
    } finally {
      URL.createObjectURL = createObjectURL;
      URL.revokeObjectURL = revokeObjectURL;
      click.mockRestore();
    }
  });

  describe('editing', () => {
    async function editing(trackExperience = false) {
      const created = await create(hitPoints, trackExperience);
      created.fixture.componentRef.setInput('editing', true);
      await created.settle();
      const done: unknown[] = [];
      created.fixture.componentInstance.editingDone.subscribe((e) => done.push(e));
      const field = (label: string) =>
        created.root.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
      const type = (input: HTMLInputElement, value: string) => {
        input.value = value;
        input.dispatchEvent(new Event('input'));
        created.fixture.detectChanges();
      };
      const button = (label: string) =>
        [...created.root.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
        ) as HTMLButtonElement;
      return { ...created, done, field, type, button };
    }

    it('shows every campaign stat, the skills and the max HP as fields filled in from the sheet', async () => {
      const { root, field } = await editing();
      expect(field('Strength').value).toBe('14');
      expect(field('Power').value).toBe('9');
      expect(field('Skill name').value).toBe('Broadsword');
      expect(field('Max HP of Total HP').value).toBe('12');
      expect(field('Max HP of Head').value).toBe('4');
      expect(field('Max HP of Chest').value).toBe('5');
      expect(root.querySelector('input[aria-label="Current HP of Head"]')).toBeNull();
    });

    it('removes a skill with the trashcan every delete button has', async () => {
      const { button } = await editing();
      const remove = button('Remove Broadsword');
      expect(remove.classList).toContain('trash');
      expect(remove.title).toBe('Remove the skill');
      expect(remove.querySelector('app-icon svg')?.getAttribute('width')).toBe('16');
    });

    it('saves the values, leaving out empty and invalid ones', async () => {
      const { field, type, button, settle, done } = await editing();
      type(field('Strength'), '');
      type(field('Power'), '1000');
      type(field('Max HP of Head'), '6');
      button('Add skill').click();
      await settle();
      const names = [
        ...document.querySelectorAll<HTMLInputElement>('input[aria-label="Skill name"]'),
      ];
      type(names[1], 'Dodge');
      type(field('Value of Dodge'), '40');
      button('Remove Broadsword').click();
      await settle();
      button('Save').click();
      await settle();
      expect(uploadSheet).toHaveBeenCalledWith('t1', {
        stats: {},
        skills: { Dodge: 40 },
        hp: { total: 12, locations: { Head: 6, Chest: 5 } },
        description: '',
      });
      expect(done).toHaveLength(1);
    });

    it('saves the form to the token it was opened for, though another is selected while it saves', async () => {
      let finish!: (saved: CharacterSheet) => void;
      uploadSheet.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
      const { fixture, root, field, type, button, settle, done } = await editing();
      type(field('Strength'), '15');
      button('Save').click();
      loadSheet.mockResolvedValue(
        sheet({ tokenIds: ['t2'], skills: [{ name: 'Dodge', value: 40 }] }),
      );
      fixture.componentRef.setInput('token', { ...token, id: 't2' });
      await settle();
      expect(uploadSheet.mock.calls.map((call) => call[0])).toEqual(['t1']);

      finish(sheet({ skills: [{ name: 'Broadsword', value: 99 }] }));
      await settle();
      expect(done).toHaveLength(0); // the form now open is the other token's
      fixture.componentRef.setInput('editing', false);
      await settle();
      expect(root.textContent).toContain('Dodge');
      expect(root.textContent).not.toContain('99');
    });

    it('picks the hit location table when the campaign has several, and saves it by name', async () => {
      const beast = {
        id: 'beast',
        name: 'Beast',
        rolls: [{ name: 'Melee', die: 6 }],
        locations: [{ id: 'b1', number: 1, name: 'Legs', rolls: [{ from: 1, to: 6 }], box: null }],
        totalBox: null,
      };
      const { root, fixture, settle } = await create({
        ...hitPoints,
        tables: [...hitPoints.tables, beast],
      });
      fixture.componentRef.setInput('editing', true);
      await settle();
      const select = root.querySelector(
        'select[aria-label="Hit location table"]',
      ) as HTMLSelectElement;
      expect([...select.options].map((o) => [o.textContent?.trim(), o.selected])).toEqual([
        ['Humanoid', true],
        ['Beast', false],
      ]);
      select.value = 'beast';
      select.dispatchEvent(new Event('change'));
      await settle();
      const field = (label: string) =>
        root.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement | null;
      expect(field('Max HP of Head')).toBeNull();
      field('Max HP of Legs')!.value = '7';
      field('Max HP of Legs')!.dispatchEvent(new Event('input'));
      await settle();
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save')!.click();
      await settle();
      expect(uploadSheet).toHaveBeenCalledWith('t1', {
        stats: { STR: 14, POW: 9 },
        skills: { Broadsword: 55 },
        hp: { total: 12, locations: { Legs: 7 }, table: 'Beast' },
        description: '',
      });
    });

    it('offers no table to pick when the campaign has one', async () => {
      const { root } = await editing();
      expect(root.querySelector('select[aria-label="Hit location table"]')).toBeNull();
    });

    it('edits and saves the experience in skills when the campaign tracks it', async () => {
      loadSheet.mockResolvedValue(
        sheet({ skills: [{ name: 'Broadsword', value: 55, experience: 4 }] }),
      );
      const { field, type, button, settle } = await editing(true);
      expect(field('Experience in Broadsword').value).toBe('4');
      type(field('Experience in Broadsword'), '7');
      button('Save').click();
      await settle();
      expect(uploadSheet).toHaveBeenCalledWith('t1', {
        stats: { STR: 14, POW: 9 },
        skills: { Broadsword: 55 },
        hp: { total: 12, locations: { Head: 4, Chest: 5 } },
        description: '',
        experience: { Broadsword: 7 },
      });
    });

    it('fills the form from an uploaded file without saving it', async () => {
      const { root, field, upload, button, settle } = await editing(true);
      await upload(
        [
          'stats:',
          '  str: 16',
          'skills:',
          '  Dodge: { value: 40, experience: 3 }',
          'hp:',
          '  total: 15',
          '  locations:',
          '    2:',
          '      name: Chest',
          '      hp: 7',
          '    9: 1',
        ].join('\n'),
      );
      expect(uploadSheet).not.toHaveBeenCalled();
      expect(field('Strength').value).toBe('16');
      expect(field('Power').value).toBe('');
      expect(field('Skill name').value).toBe('Dodge');
      expect(field('Value of Dodge').value).toBe('40');
      expect(field('Experience in Dodge').value).toBe('3');
      expect(field('Max HP of Total HP').value).toBe('15');
      expect(field('Max HP of Head').value).toBe('');
      expect(field('Max HP of Chest').value).toBe('7');
      expect(root.querySelector('.hint[role=status]')?.textContent).toContain(
        'Filled in from orc.yaml; Save keeps it. Left out: location 9.',
      );
      button('Save').click();
      await settle();
      expect(uploadSheet).toHaveBeenCalledWith('t1', {
        stats: { STR: 16 },
        skills: { Dodge: 40 },
        hp: { total: 15, locations: { Chest: 7 } },
        description: '',
        experience: { Dodge: 3 },
      });
    });

    it('gives the GM the held experience to edit, and keeps it when a file has none', async () => {
      isGm.set(true);
      loadSheet.mockResolvedValue(
        sheet({ skills: [{ name: 'Broadsword', value: 55, experience: 4, heldExperience: 2 }] }),
      );
      const { field, type, button, settle, upload } = await editing(true);
      expect(field('Held experience in Broadsword').value).toBe('2');
      type(field('Held experience in Broadsword'), '5');
      button('Save').click();
      await settle();
      expect(uploadSheet).toHaveBeenLastCalledWith('t1', {
        stats: { STR: 14, POW: 9 },
        skills: { Broadsword: 55 },
        hp: { total: 12, locations: { Head: 4, Chest: 5 } },
        description: '',
        experience: { Broadsword: 4 },
        heldExperience: { Broadsword: 5 },
      });

      await upload(['skills:', '  Broadsword: { value: 60, experience: 1 }'].join('\n'));
      expect(field('Held experience in Broadsword').value).toBe('5');
      await upload(['skills:', '  Broadsword: { value: 60, held: 7 }'].join('\n'));
      expect(field('Held experience in Broadsword').value).toBe('7');
      type(field('Held experience in Broadsword'), '');
      button('Save').click();
      await settle();
      expect(uploadSheet.mock.lastCall?.[1].heldExperience).toEqual({});
    });

    it('closes without saving on Cancel', async () => {
      const { button, done } = await editing();
      button('Cancel').click();
      expect(done).toHaveLength(1);
      expect(uploadSheet).not.toHaveBeenCalled();
    });

    it('edits the base armor points and the gear, and saves them', async () => {
      loadSheet.mockResolvedValue(
        sheet({
          locations: [
            { locationId: 'l2', max: 5, current: 5, ap: 1 },
            { locationId: 'l1', max: 4, current: 4 },
          ],
          gear: [{ ...dragonskin, active: false }],
        }),
      );
      const created = await create(armored);
      created.fixture.componentRef.setInput('editing', true);
      await created.settle();
      const { root, fixture, settle } = created;
      const field = (label: string) =>
        root.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
      const type = (input: HTMLInputElement, value: string) => {
        input.value = value;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };
      expect(field('AP of Chest').value).toBe('1');
      expect(field('AP of Total HP')).toBeNull();
      type(field('AP of Head'), '2');
      expect(field('AP of Dragonskin at every location')).toBeNull();
      expect(root.querySelector('ul[aria-label="Gear"] .summary')?.textContent?.trim()).toBe(
        '6 AP · STR -4 · broadsword +5 · off',
      );
      toggleRow(root, 'Dragonskin');
      fixture.detectChanges();
      type(field('AP of Dragonskin at every location'), '5');
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save')!.click();
      await settle();
      expect(uploadSheet).toHaveBeenCalledWith('t1', {
        stats: { STR: 14, POW: 9 },
        skills: { Broadsword: 55 },
        hp: { total: 12, locations: { Head: 4, Chest: 5 }, locationAp: { Head: 2, Chest: 1 } },
        gear: [
          {
            name: 'Dragonskin',
            on: false,
            ap: 5,
            stats: { STR: -4 },
            skills: { broadsword: 5 },
          },
        ],
        description: '',
      });
    });

    it("shows the character's description and edits it with the sheet", async () => {
      loadSheet.mockResolvedValue(sheet({ description: 'A **brave** halfling' }));
      const created = await create();
      const { root, fixture, settle } = created;
      expect(root.querySelector('app-description-view strong')?.textContent).toBe('brave');

      fixture.componentRef.setInput('editing', true);
      await settle();
      const textarea = root.querySelector('.edit textarea') as HTMLTextAreaElement;
      expect(textarea.value).toBe('A **brave** halfling');
      textarea.value = '  A *sneaky* halfling ';
      textarea.dispatchEvent(new Event('input'));
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save')!.click();
      await settle();
      expect(uploadSheet.mock.lastCall?.[1].description).toBe('A *sneaky* halfling');
    });
  });

  describe('armor and gear', () => {
    it('shows the stats and skills with the gear that is on, the campaign way', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [dragonskin] }));
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('modifierStyle', 'CHEVRON');
      await settle();
      const strength = root.querySelectorAll('.stats dd')[0];
      expect(partsOf(strength)).toBe('14 ▼ 10');
      expect(strength.getAttribute('aria-label')).toBe(
        'Strength: 14 lowered to 10 (Dragonskin -4)',
      );
      // Gear alone cannot be reset by a click: only temporary modifiers can.
      expect(strength.querySelector('button.modified')).toBeNull();
      expect(partsOf(root.querySelector('.skills .value')!)).toBe('55 ▲ 60');
      expect(root.querySelector('.gear-list')?.textContent).toContain('STR -4 · broadsword +5');
    });

    it('turns gear on and off, with nothing to add gear outside Edit sheet', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [dragonskin] }));
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('library', [{ ...dragonskin, id: 'lib1', active: null }]);
      await settle();
      expect(root.querySelector('app-gear-picker')).toBeNull();
      expect(root.querySelector('button[aria-label="New gear"]')).toBeNull();
      const box = root.querySelector('.gear-list input[type=checkbox]') as HTMLInputElement;
      box.checked = false;
      box.dispatchEvent(new Event('change'));
      await settle();
      expect(setSheetGearActive).toHaveBeenCalledWith('t1', 'g1', false);
      expect(partsOf(root.querySelectorAll('.stats dd')[0])).toBe('14');
    });

    it('adds copies from the library and new gear of its own in Edit sheet', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [dragonskin] }));
      const { root, fixture, settle } = await create(armored);
      fixture.componentRef.setInput('library', [{ ...dragonskin, id: 'lib1', active: null }]);
      fixture.componentRef.setInput('editing', true);
      await settle();
      const button = (label: string) =>
        [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
      const search = root.querySelector(
        'input[aria-label="Add gear from the campaign\'s library"]',
      ) as HTMLInputElement;
      search.dispatchEvent(new Event('focus'));
      search.value = 'dragon';
      search.dispatchEvent(new Event('input'));
      await settle();
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
      await settle();
      expect(search.value).toBe('');
      const newGear = root.querySelector('button[aria-label="New gear"]') as HTMLButtonElement;
      expect(newGear.textContent?.trim()).toBe('New...');
      expect(root.querySelector('button[aria-label="Upload gear"]')?.textContent?.trim()).toBe('');
      expect(root.querySelector('button[aria-label="Upload weapons"]')).not.toBeNull();
      newGear.click();
      await settle();
      expect(rowTitles(root, 'Gear')).toEqual(['Dragonskin', 'Dragonskin 2', '']);
      const names = root.querySelectorAll<HTMLInputElement>('input[aria-label="Gear name"]');
      expect([...names].map((n) => n.value)).toEqual(['']);
      names[0].value = 'Lucky charm';
      names[0].dispatchEvent(new Event('input'));
      await settle();
      button('Save').click();
      await settle();
      const gear = uploadSheet.mock.calls[0][1].gear;
      expect(gear.map((g: { name: string }) => g.name)).toEqual([
        'Dragonskin',
        'Dragonskin 2',
        'Lucky charm',
      ]);
      expect(gear[1]).toEqual({ ...gear[0], name: 'Dragonskin 2' });
      expect(gear[2]).toEqual({ name: 'Lucky charm', on: true });
    });

    it('adds the gear in a file in Edit sheet, leaving out what the campaign does not have', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [dragonskin] }));
      const { root, fixture, settle } = await create(armored);
      expect(root.querySelector('button[aria-label="Upload gear"]')).toBeNull();
      fixture.componentRef.setInput('editing', true);
      await settle();
      const input = root.querySelector('.gear-edit input[type=file]') as HTMLInputElement;
      Object.defineProperty(input, 'files', {
        value: [
          new File(
            [
              'gear:\n  Dragonskin: { ap: 2, stats: { STR: -1, LUCK: 1 } }\n  Ring: { on: false }\n',
            ],
            'loot.yaml',
          ),
        ],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      await settle();
      expect(rowTitles(root, 'Gear')).toEqual(['Dragonskin', 'Dragonskin 2', 'Ring']);
      expect(root.textContent).toContain(
        'Gear added from loot.yaml; Save keeps it. Left out: Dragonskin LUCK.',
      );
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save')!.click();
      await settle();
      const gear = uploadSheet.mock.calls[0][1].gear;
      expect(gear.slice(1)).toEqual([
        { name: 'Dragonskin 2', on: true, ap: 2, stats: { STR: -1 } },
        { name: 'Ring', on: false },
      ]);
    });

    it('adds only the weapons in a file with Upload weapons, a file of names being weapons', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [dragonskin, sword] }));
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('editing', true);
      await settle();
      const upload = async (text: string) => {
        const input = root.querySelector(
          '[aria-label="Edit weapons"] input[type=file]',
        ) as HTMLInputElement;
        Object.defineProperty(input, 'files', {
          value: [new File([text], 'arms.yaml')],
          configurable: true,
        });
        input.dispatchEvent(new Event('change'));
        await settle();
      };
      const weaponNames = () => rowTitles(root, 'Weapons');
      const gearNames = () => rowTitles(root, 'Gear');

      await upload('Sword: { damage: 1D6, skill: Swords }\nBow: { on: false, damage: 1D8 }\n');
      expect(weaponNames()).toEqual(['Sword', 'Sword 2', 'Bow']);
      expect(gearNames()).toEqual(['Dragonskin']);
      expect(root.textContent).toContain('Weapons added from arms.yaml; Save keeps it.');

      await upload('gear:\n  Ring: {}\nweapons:\n  Axe: { damage: 2D6 }\n');
      expect(weaponNames()).toEqual(['Sword', 'Sword 2', 'Bow', 'Axe']);
      expect(gearNames()).toEqual(['Dragonskin']);

      await upload('gear:\n  Ring: {}\n');
      expect(root.textContent).toContain('The file has no weapons.');
      expect(weaponNames()).toHaveLength(4);
    });

    it('downloads a single weapon as a file that uploads back as the same weapon', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [sword, dragonskin] }));
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('editing', true);
      await settle();
      let blob: Blob | null = null;
      let fileName = '';
      const createObjectURL = URL.createObjectURL;
      const revokeObjectURL = URL.revokeObjectURL;
      URL.createObjectURL = vi.fn((b: Blob) => {
        blob = b;
        return 'blob:weapon';
      });
      URL.revokeObjectURL = vi.fn();
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        fileName = this.download;
      });
      try {
        toggleRow(root, 'Sword');
        await settle();
        (root.querySelector('button[aria-label="Download Sword"]') as HTMLButtonElement).click();
        await settle();
        expect(fileName).toBe('Sword.yaml');
        const text = await blob!.text();
        expect(text).toBe('weapons:\n  Sword: { damage: 1D8, durability: 12 }\n');

        const input = root.querySelector(
          '[aria-label="Edit weapons"] input[type=file]',
        ) as HTMLInputElement;
        Object.defineProperty(input, 'files', {
          value: [new File([text], fileName)],
          configurable: true,
        });
        input.dispatchEvent(new Event('change'));
        for (let i = 0; i < 20 && !root.textContent?.includes('Weapons added'); i++) {
          await settle();
        }
        expect(rowTitles(root, 'Weapons')).toEqual(['Sword', 'Sword 2']);
        expect(rowTitles(root, 'Gear')).toEqual(['Dragonskin']);
      } finally {
        URL.createObjectURL = createObjectURL;
        URL.revokeObjectURL = revokeObjectURL;
        click.mockRestore();
      }
    });

    it('adds the weapons of a ZIP archive and of several files at once', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [sword] }));
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('editing', true);
      await settle();
      const input = root.querySelector(
        '[aria-label="Edit weapons"] input[type=file]',
      ) as HTMLInputElement;
      expect(input.multiple).toBe(true);
      Object.defineProperty(input, 'files', {
        value: [
          new File(
            [(await deflatedZip(oneFileEach('kastvapen', thrownYaml))) as BlobPart],
            'kastvapen.zip',
          ),
          new File(['Bow: { damage: 1D8 }'], 'bow.yaml'),
        ],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      for (let i = 0; i < 20 && !root.textContent?.includes('Weapons added'); i++) {
        await settle();
      }
      expect(rowTitles(root, 'Weapons')).toEqual([
        'Sword',
        'Kastspjut',
        'Kastkniv',
        'Kastyxa',
        'Bow',
      ]);
      expect(root.textContent).toContain(
        'Weapons added from kastvapen.zip, bow.yaml; Save keeps it.',
      );
    });

    it('shows derived values at the end of their section, the weapon rows as they are', async () => {
      loadSheet.mockResolvedValue(
        sheet({
          gear: [sword],
          values: [
            { name: 'Skadebonus', section: 'weapons', value: '+T4' },
            { name: 'Movement', section: 'stats', value: '12' },
            { name: 'Broken', section: 'weapons', value: null, error: 'There is no stat KAR' },
          ],
        }),
      );
      const { root } = await create();

      const weapons = root.querySelector('.gear[aria-label="Weapons"]')!;
      expect(weapons.querySelectorAll('.gear-list li')).toHaveLength(1);
      expect(weapons.querySelector('label')?.textContent?.trim()).toBe('Sword');
      expect(weapons.querySelector('.effects')?.textContent?.trim()).toBe('1D8');
      const rows = [...weapons.querySelectorAll('dl[aria-label^="Derived values"] div')];
      expect(rows.map((r) => r.querySelector('dt')?.textContent?.trim())).toEqual([
        'Skadebonus',
        'Broken',
      ]);
      expect(rows[0].querySelector('dd')?.textContent?.trim()).toBe('+T4');
      const failed = rows[1].querySelector('dd.failed')!;
      expect(failed.textContent?.trim()).toBe('–');
      expect(failed.getAttribute('title')).toBe('There is no stat KAR');
      // after the weapon list, inside the weapon section
      const weaponBody = weapons.querySelector('.section-body')!;
      expect(weaponBody.lastElementChild?.tagName).toBe('APP-SHEET-VALUES');
      expect(weaponBody.lastElementChild?.previousElementSibling?.tagName).toBe(
        'APP-SHEET-WEAPON-LIST',
      );

      const stats = root.querySelector('[aria-label="Derived values: stats"]')!;
      expect(
        stats.parentElement?.previousElementSibling?.querySelector('[aria-label="Stats"]'),
      ).not.toBeNull();
      expect(stats.querySelector('dt')?.textContent?.trim()).toBe('Movement');
      expect(stats.querySelector('dd')?.textContent?.trim()).toBe('12');
    });

    it('shows a section with only derived values under its heading, and nothing without values', async () => {
      loadSheet.mockResolvedValue(
        sheet({ values: [{ name: 'Skadebonus', section: 'weapons', value: '' }] }),
      );
      const { root } = await create();
      const weapons = root.querySelector('.gear[aria-label="Weapons"]')!;
      expect(weapons.querySelector('.heading')?.textContent?.trim()).toBe('Weapons');
      expect(weapons.querySelector('.gear-list li')).toBeNull();
      expect(weapons.querySelector('dt')?.textContent?.trim()).toBe('Skadebonus');
      expect(root.querySelector('.gear[aria-label="Gear"]')).toBeNull();
      expect(root.querySelectorAll('dl[aria-label^="Derived values"]')).toHaveLength(1);
    });

    it('shows the derived values the server sends again with a changed sheet', async () => {
      loadSheet.mockResolvedValue(
        sheet({
          gear: [sword],
          values: [{ name: 'Skadebonus', section: 'weapons', value: '+T4' }],
        }),
      );
      const { root, settle } = await create();
      changedSheet.set(
        sheet({
          gear: [sword],
          values: [{ name: 'Skadebonus', section: 'weapons', value: '+T6' }],
        }),
      );
      await settle();
      expect(root.querySelector('dl[aria-label^="Derived values"] dd')?.textContent?.trim()).toBe(
        '+T6',
      );
    });

    it('fills in derived values for {name} in the text it shows, keeping the text as written', async () => {
      const jaws: Gear = {
        ...sword,
        name: 'Käftar {skadebonus}',
        damage: '2T8{Skadebonus}',
        skill: 'Käftar {skadebonus}',
      };
      loadSheet.mockResolvedValue(
        sheet({
          skills: [{ name: 'Käftar {skadebonus}', value: 16 }],
          gear: [jaws],
          description: 'Bites {skadebonus}, {unknown}',
          values: [{ name: 'Skadebonus', section: 'weapons', value: '+T4' }],
        }),
      );
      const { root, fixture, settle } = await create();

      expect(root.querySelector('.skill-name')?.textContent?.trim()).toBe('Käftar +T4');
      expect(root.querySelector('app-description-view')?.textContent).toContain(
        'Bites +T4, {unknown}',
      );
      const weapons = root.querySelector('.gear[aria-label="Weapons"]')!;
      expect(weapons.querySelector('label')?.textContent?.trim()).toBe('Käftar +T4');
      expect(weapons.querySelector('.effects')?.textContent?.trim()).toBe('2T8+T4');
      // the weapon still finds its skill by the names as written
      expect(weapons.querySelector('.weapon-skill')?.getAttribute('title')).toBe('Käftar +T4');

      changedSheet.set(
        sheet({
          skills: [{ name: 'Käftar {skadebonus}', value: 16 }],
          gear: [jaws],
          values: [{ name: 'Skadebonus', section: 'weapons', value: '' }],
        }),
      );
      await settle();
      expect(weapons.querySelector('.effects')?.textContent?.trim()).toBe('2T8');

      fixture.componentRef.setInput('editing', true);
      await settle();
      expect(rowTitles(root, 'Weapons')).toEqual(['Käftar {skadebonus}']);
      toggleRow(root, 'Käftar {skadebonus}');
      await settle();
      expect(root.querySelector<HTMLInputElement>('input[aria-label="Weapon name"]')?.value).toBe(
        'Käftar {skadebonus}',
      );
    });

    it('lists the weapons below the gear, with durability on a folded second line to step down and up', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [sword, dragonskin] }));
      const { root, fixture, settle } = await create();
      const groups = [...root.querySelectorAll('.gear[role=group]')];
      expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Gear/Effects', 'Weapons']);
      const weapons = groups[1];
      expect(weapons.querySelector('label')?.textContent?.trim()).toBe('Sword');
      expect(weapons.querySelector('.effects')?.textContent?.trim()).toBe('1D8');
      expect(weapons.querySelector('.durability')).toBeNull();
      const arrow = weapons.querySelector('button[aria-label="Show more of Sword"]') as HTMLElement;
      expect(arrow.getAttribute('aria-expanded')).toBe('false');
      expect(arrow.title).toBe('Show the durability');
      arrow.click();
      fixture.detectChanges();
      expect(arrow.getAttribute('aria-expanded')).toBe('true');
      expect(arrow.getAttribute('aria-label')).toBe('Show less of Sword');
      expect(arrow.title).toBe('Hide the durability');
      expect(weapons.querySelector('.durability .value')?.textContent?.trim()).toBe('3/12');
      expect(
        [...weapons.querySelectorAll<HTMLButtonElement>('.durability button')].map((b) => b.title),
      ).toEqual(['Lower the durability of Sword', 'Raise the durability of Sword']);
      (
        weapons.querySelector('[aria-label="Lower the durability of Sword"]') as HTMLElement
      ).click();
      await settle();
      expect(setSheetWeaponDurability).toHaveBeenCalledWith('t1', 'w1', 2);
      expect(root.querySelector('.durability .value')?.textContent?.trim()).toBe('2/12');
      arrow.click();
      fixture.detectChanges();
      expect(weapons.querySelector('.durability')).toBeNull();
    });

    it('counts every quick click on the durability, each from the value shown', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [sword] }));
      const answers: (() => void)[] = [];
      setSheetWeaponDurability.mockImplementation(
        (_token: string, _gearId: string, durability: number) =>
          new Promise((resolve) =>
            answers.push(() => resolve(sheet({ gear: [{ ...sword, durability }] }))),
          ),
      );
      const { root, fixture, settle } = await create();
      (root.querySelector('button[aria-label="Show more of Sword"]') as HTMLElement).click();
      fixture.detectChanges();
      const lower = () =>
        (root.querySelector('[aria-label="Lower the durability of Sword"]') as HTMLElement).click();
      const shown = () => root.querySelector('.durability .value')?.textContent?.trim();

      lower();
      fixture.detectChanges();
      lower();
      fixture.detectChanges();
      expect(shown()).toBe('1/12');
      await settle();
      while (answers.length) {
        answers.shift()!();
        await settle();
      }
      expect(setSheetWeaponDurability.mock.calls.map((call) => call[2])).toEqual([2, 1]);
      expect(shown()).toBe('1/12');
    });

    it('shows the skill a weapon is used with, its value with the gear and its experience to step', async () => {
      loadSheet.mockResolvedValue(
        sheet({
          skills: [{ name: 'Broadsword', value: 55, experience: 1 }],
          gear: [
            dragonskin,
            { ...sword, skill: 'broadsword' },
            { ...sword, id: 'w2', name: 'Axe', skill: 'Axes', durabilityMax: null },
            { ...sword, id: 'w3', name: 'broadsword' },
            { ...sword, id: 'w4', name: 'Club' },
          ],
        }),
      );
      const { root, settle } = await create(hitPoints, true);
      const weapons = root.querySelector('.gear[aria-label=Weapons]')!;
      const [swordRow, axeRow, namedRow, clubRow] = [...weapons.querySelectorAll('li')];
      expect(namedRow.querySelector('.weapon-skill')?.getAttribute('title')).toBe('Broadsword');
      expect(clubRow.querySelector('.weapon-skill')).toBeNull();
      expect(swordRow.querySelector('.weapon-skill')?.getAttribute('title')).toBe('Broadsword');
      expect(partsOf(swordRow.querySelector('.weapon-skill .value')!)).toBe('55 ▲ 60');
      expect(swordRow.querySelector('.xp .count')?.textContent?.trim()).toBe('1');
      (
        swordRow.querySelector('button[aria-label="More experience in Broadsword"]') as HTMLElement
      ).click();
      await settle();
      expect(setExperience).toHaveBeenLastCalledWith('t1', 'Broadsword', 2);

      expect(axeRow.querySelector('.weapon-skill')?.getAttribute('title')).toBe(
        'The sheet has no skill Axes',
      );
      expect(axeRow.querySelector('.missing')?.textContent).toBe('-');
      expect(axeRow.querySelector('.fold-arrow')).toBeNull();
    });

    it('edits the weapons apart from the gear and saves them as weapons', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [dragonskin, sword] }));
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('library', [
        { ...sword, id: 'lib1', active: null, name: 'Axe', durability: null, durabilityMax: 20 },
      ]);
      fixture.componentRef.setInput('editing', true);
      await settle();
      const search = root.querySelector(
        'input[aria-label="Add a weapon from the campaign\'s library"]',
      ) as HTMLInputElement;
      search.dispatchEvent(new Event('focus'));
      search.value = 'ax';
      search.dispatchEvent(new Event('input'));
      await settle();
      expect(root.querySelector('[role=option]')?.textContent).toContain('1D8');
      (root.querySelector('[role=option]') as HTMLElement).click();
      await settle();
      expect(rowTitles(root, 'Weapons')).toEqual(['Sword', 'Axe']);
      expect(
        [...root.querySelectorAll('ul[aria-label="Weapons"] .summary')].map((n) =>
          n.textContent?.trim(),
        ),
      ).toEqual(['1D8 · 3/12', '1D8 · 20/20']);
      toggleRow(root, 'Sword');
      await settle();
      const durability = root.querySelector(
        'input[aria-label="Durability of Sword"]',
      ) as HTMLInputElement;
      durability.value = '2';
      durability.dispatchEvent(new Event('input'));
      await settle();
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save')!.click();
      await settle();
      const input = uploadSheet.mock.calls[0][1];
      expect(input.gear.map((g: { name: string }) => g.name)).toEqual(['Dragonskin']);
      expect(input.weapons).toEqual([
        { name: 'Sword', on: true, damage: '1D8', durability: 2, durabilityCurrent: 2 },
        { name: 'Axe', on: true, damage: '1D8', durability: 20, durabilityCurrent: 20 },
      ]);
    });

    it('shows armor points with the gear that is on, never below 0', async () => {
      const cursed: Gear = {
        ...dragonskin,
        id: 'g2',
        name: 'Cursed',
        armor: [
          { location: 2, ap: -9 },
          { location: 1, ap: 1 },
        ],
      };
      loadSheet.mockResolvedValue(
        sheet({
          locations: [
            { locationId: 'l2', max: 5, current: 5, ap: 1 },
            { locationId: 'l1', max: 4, current: 4, ap: 2 },
          ],
          gear: [dragonskin, cursed],
        }),
      );
      const { root } = await create(armored);
      const ap = (name: string) =>
        root.querySelector(`.ap[aria-label$="armor points at ${name}"]`)?.textContent?.trim();
      expect(ap('Head')).toBe('9');
      expect(ap('Chest')).toBe('0');
      expect(ap('Total HP')).toBeUndefined();
      expect(
        [...root.querySelectorAll('.hp-columns span')].map((s) => s.textContent?.trim()),
      ).toEqual(['', '', 'HP', 'AP']);
      expect(root.querySelector('.hp .ap')?.getAttribute('title')).toBe(
        'Armor points: 2 base, Dragonskin +6, Cursed +1',
      );
    });

    it('gives Total HP the armor points when the campaign uses no hit locations', async () => {
      loadSheet.mockResolvedValue(sheet({ totalAp: 3, gear: [dragonskin] }));
      const { root } = await create({ ...armored, hitLocationsUsed: false });
      expect(root.querySelector('.hp .ap')?.textContent?.trim()).toBe('9');
    });

    it('shows no armor points when the campaign has none', async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [dragonskin] }));
      const { root } = await create();
      expect(root.querySelector('.hp .ap')).toBeNull();
      expect(
        [...root.querySelectorAll('.hp-columns span')].map((s) => s.textContent?.trim()),
      ).toEqual(['', '', 'HP', '']);
    });
  });
  describe('layout', () => {
    beforeEach(() => localStorage.removeItem('rrpg.sheet.foldedSections'));

    const headings = (root: Element) =>
      [...root.querySelectorAll('app-sheet-section .section-head .heading')].map((h) =>
        h.textContent?.trim(),
      );
    const groupedSkills = [
      { id: 'k1', name: 'Dodge', group: false },
      { id: 'k2', name: 'Combat', group: true },
      { id: 'k3', name: 'Broadsword', group: false },
    ];
    const box = (orientation: 'row' | 'column', children: SheetLayoutNode[], more = {}) => ({
      id: `b${Math.random()}`,
      kind: 'box' as const,
      orientation,
      children,
      ...more,
    });
    const piece = (name: string, more = {}): SheetLayoutNode => ({
      id: `p-${name}`,
      kind: 'part',
      part: name,
      ...more,
    });
    const node = (root: Element, id: string) =>
      root.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;

    it("keeps today's order by default, the parts one below the other", async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [dragonskin, sword] }));
      const { root } = await create();

      expect(headings(root)).toEqual(['Stats', 'Skills', 'Hit points', 'Gear/Effects', 'Weapons']);
      expect(root.querySelectorAll('[data-kind="box"]')).toHaveLength(1);
    });

    it('shows the attributes it has a value for, together or where the layout places one', async () => {
      loadSheet.mockResolvedValue(sheet({ fields: { ras: 'Alv' } }));
      const { root, fixture, settle } = await create();
      const fieldsOf = (where: Element) =>
        [...where.querySelectorAll('dl[aria-label="Attributes"] div')].map(
          (d) =>
            `${d.querySelector('dt')?.textContent?.trim()} ${d.querySelector('dd')?.textContent?.trim()}`,
        );
      expect(root.querySelector('dl[aria-label="Attributes"]')).toBeNull(); // the campaign has no fields

      fixture.componentRef.setInput('fields', [
        { key: 'ras', label: 'Ras', choices: ['Alv'] },
        { key: 'titel' },
      ]);
      await settle();
      expect(fieldsOf(root)).toEqual(['Ras Alv']); // titel has no value

      fixture.componentRef.setInput(
        'layout',
        box('column', [piece('stats'), piece('field:ras'), piece('fields')]),
      );
      await settle();
      expect(fieldsOf(node(root, 'p-field:ras'))).toEqual(['Ras Alv']);
      // the Attributes section leaves out the one placed on its own, and so has nothing to show
      expect(root.querySelector('[data-node-id="p-fields"]')).toBeNull();
    });

    it('draws an attribute and a derived value placed on their own alike, as the layout says', async () => {
      loadSheet.mockResolvedValue(
        sheet({
          fields: { ras: 'Alv' },
          values: [{ name: 'Bonus', section: 'none', value: null, error: 'No stat STY' }],
        }),
      );
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('fields', [{ key: 'ras', label: 'Ras' }]);
      const shown = async (more: Record<string, unknown>) => {
        fixture.componentRef.setInput(
          'layout',
          box('column', [piece('field:ras', more), piece('value:Bonus', more)]),
        );
        await settle();
        return ['p-field:ras', 'p-value:Bonus'].map((id) => {
          const list = node(root, id).querySelector('dl')!;
          return [[...list.classList].sort().join(' '), list.querySelector('dt')?.textContent];
        });
      };

      expect(await shown({})).toEqual([
        ['align-right single values', 'Ras'],
        ['align-right single values', 'Bonus'],
      ]);
      expect(await shown({ label: 'Other', valueAlign: 'below' })).toEqual([
        ['align-below single values', 'Other'],
        ['align-below single values', 'Other'],
      ]);
      expect((await shown({ valueAlign: 'left' })).map(([look]) => look)).toEqual([
        'align-left single values',
        'align-left single values',
      ]);
      expect(root.querySelector('dd.failed')?.getAttribute('title')).toBe('No stat STY');
    });

    it('shows a sheet that has nothing but attributes', async () => {
      loadSheet.mockResolvedValue(
        sheet({ stats: [], skills: [], total: null, locations: [], fields: { syn: '+2' } }),
      );
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('fields', [{ key: 'syn', type: 'NUMBER' }]);
      await settle();

      expect(root.querySelector('dl[aria-label="Attributes"] dd')?.textContent?.trim()).toBe('+2');
    });

    it('lists a derived value of no section nowhere, unless the layout places it on its own', async () => {
      loadSheet.mockResolvedValue(
        sheet({
          gear: [{ ...sword, damage: '1D8{Bonus}' }],
          values: [
            { name: 'Bonus', section: 'none', value: '+1D4' },
            { name: 'Move', section: 'stats', value: '8' },
          ],
        }),
      );
      const { root, fixture, settle } = await create();
      const listed = () =>
        [...root.querySelectorAll('dl[aria-label^="Derived values"] dt')].map((d) =>
          d.textContent?.trim(),
        );
      expect(listed()).toEqual(['Move']);
      expect(root.textContent).toContain('1D8+1D4'); // still filled in

      fixture.componentRef.setInput(
        'layout',
        box('column', [piece('value:bonus'), piece('stats')]),
      );
      await settle();
      expect(listed()).toEqual(['Bonus', 'Move']);
      expect(node(root, 'p-value:bonus').querySelector('dl')?.getAttribute('aria-label')).toBe(
        'Derived values',
      );
    });

    it("puts the parts in the campaign's boxes, with their widths, and what it leaves out below", async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [sword] }));
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput(
        'layout',
        box('column', [
          box('row', [
            piece('weapons', { width: { mode: 'fixed', value: 300 } }),
            piece('stats', { columns: 2, weight: 2 }),
          ]),
        ]),
      );
      await settle();

      const row = root.querySelector('[data-kind="box"] [data-kind="box"]')!;
      expect(headings(row)).toEqual(['Weapons', 'Stats']);
      expect(node(root, 'p-weapons').style.flex).toBe('0 0 300px');
      expect(node(root, 'p-stats').style.flex).toBe('2 1 calc(var(--space-sm) * 1)');
      expect(node(root, 'p-stats').style.getPropertyValue('--block-columns')).toBe(
        'repeat(2, minmax(0, 1fr))',
      );
      expect(headings(root)).toEqual(['Weapons', 'Stats', 'Skills', 'Hit points']);
    });

    it('shows the stats in the order of the layout', async () => {
      const { root, fixture, settle } = await create();
      const shown = () =>
        [...root.querySelectorAll('.stats .abbreviation')].map((a) => a.textContent?.trim());
      expect(shown()).toEqual(['STR', 'POW']);

      fixture.componentRef.setInput('layout', box('column', [piece('stats', { order: ['POW'] })]));
      await settle();

      expect(shown()).toEqual(['POW', 'STR']);
    });

    it('shows a stat placed on its own there, out of Stats, with its - and + still working', async () => {
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput(
        'layout',
        box('column', [box('row', [piece('weapons'), piece('stat:str')]), piece('stats')]),
      );
      await settle();

      const one = node(root, 'p-stat:str');
      expect(one.querySelector('.abbreviation')?.textContent?.trim()).toBe('STR');
      expect(
        [...node(root, 'p-stats').querySelectorAll('.abbreviation')].map((a) =>
          a.textContent?.trim(),
        ),
      ).toEqual(['POW']);
      one
        .querySelector<HTMLButtonElement>('button[aria-label="Lower Strength temporarily"]')!
        .click();
      await settle();
      expect(setStatModifier).toHaveBeenCalledWith('t1', 's1', -1);
    });

    it('shows a derived value and an HP row placed on their own, out of their sections; Heal stays with Hit points', async () => {
      loadSheet.mockResolvedValue(
        sheet({ values: [{ name: 'Bonus', section: 'hp', value: '+1' }] }),
      );
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput(
        'layout',
        box('column', [piece('value:bonus'), piece('hp:head'), piece('hp')]),
      );
      await settle();

      expect(node(root, 'p-value:bonus').textContent).toContain('+1');
      expect(node(root, 'p-hp').textContent).not.toContain('Bonus');
      expect(node(root, 'p-hp:head').querySelector('.name')?.textContent).toBe('Head');
      expect(
        [...node(root, 'p-hp').querySelectorAll('.hp li:not(.hp-columns) .name')].map(
          (n) => n.textContent,
        ),
      ).toEqual(['Total HP', 'Chest']);
      expect(node(root, 'p-hp:head').querySelector('button.heal')).toBeNull();
      expect(node(root, 'p-hp').querySelector('button.heal')).not.toBeNull();
    });

    it('leaves out a title asked to, and draws texts and dividers; a box with nothing to show is left out', async () => {
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput(
        'layout',
        box('column', [
          { id: 't', kind: 'text', text: 'Body', style: 'heading' },
          piece('stats', { hideTitle: true }),
          { id: 'd', kind: 'divider' },
          box('row', [piece('weapons'), piece('gear')], { id: 'empty' }),
        ]),
      );
      await settle();

      expect(node(root, 't').textContent?.trim()).toBe('Body');
      expect(node(root, 't').querySelector('.text.heading')).not.toBeNull();
      expect(node(root, 'p-stats').querySelector('.section-head')).toBeNull();
      expect(node(root, 'p-stats').querySelector('.stats')).not.toBeNull();
      expect(node(root, 'd').querySelector('[role=separator]')).not.toBeNull();
      expect(node(root, 'empty')).toBeNull(); // no weapons or gear on this sheet
    });

    it("shows a skill group placed on its own with its skills, and the others' under Skills", async () => {
      loadSheet.mockResolvedValue(
        sheet({
          skills: [
            { name: 'Broadsword', value: 55 },
            { name: 'Dodge', value: 30 },
          ],
        }),
      );
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('skills', groupedSkills);
      await settle();
      const skillNames = (section: Element | undefined) =>
        [...(section?.querySelectorAll('.skill-name') ?? [])].map((n) => n.textContent?.trim());
      const section = (heading: string) =>
        [...root.querySelectorAll('app-sheet-section')].find(
          (s) => s.querySelector('.heading')?.textContent?.trim() === heading,
        );
      // Not placed: every skill under Skills, as before.
      expect(skillNames(section('Skills'))).toEqual(['Broadsword', 'Dodge']);

      fixture.componentRef.setInput('layout', box('column', [piece('skills:Combat')]));
      await settle();

      expect(headings(root)[0]).toBe('Combat');
      expect(skillNames(section('Combat'))).toEqual(['Broadsword']);
      expect(skillNames(section('Skills'))).toEqual(['Dodge']);
    });

    it('shows the derived values of the skills in the last group placed when Skills has none', async () => {
      loadSheet.mockResolvedValue(
        sheet({
          skills: [{ name: 'Broadsword', value: 55 }],
          values: [{ name: 'Bonus', section: 'skills', value: '+1' }],
        }),
      );
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('skills', groupedSkills);
      fixture.componentRef.setInput('layout', box('column', [piece('skills:Combat')]));
      await settle();

      expect(headings(root)).not.toContain('Skills');
      expect(root.querySelector('app-sheet-section')?.textContent).toContain('Bonus');
    });

    it('draws everything in the designer, empty boxes too, with the chosen components marked', async () => {
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput(
        'layout',
        box('column', [box('row', [], { id: 'empty' }), piece('weapons')]),
      );
      fixture.componentRef.setInput('design', true);
      fixture.componentRef.setInput('selected', new Set(['p-weapons']));
      fixture.componentRef.setInput('drop', { id: 'empty', side: 'inside' });
      await settle();

      expect(node(root, 'empty').textContent).toContain('Empty box');
      expect(node(root, 'empty').dataset['drop']).toBe('inside');
      expect(node(root, 'p-weapons').classList).toContain('selected');
      expect(node(root, 'p-weapons').getAttribute('draggable')).toBe('true');
    });

    it("shows each part's changed values its own way, or the campaign's, and the stats in their look", async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [dragonskin, { ...sword, skill: 'Broadsword' }] }));
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('modifierStyle', 'CHEVRON');
      fixture.componentRef.setInput(
        'layout',
        box('column', [
          piece('stats', { modifierStyle: 'DELTA', look: 'rows' }),
          piece('skills'),
          piece('weapons', { modifierStyle: 'DELTA' }),
        ]),
      );
      await settle();
      const strength = () => root.querySelectorAll('.stats dd')[0];
      const broadsword = () => root.querySelector('.skills .value')!;
      expect(partsOf(strength())).toBe('10 (-4)');
      expect(partsOf(broadsword())).toBe('55 ▲ 60');
      // The weapon shows its skill the weapons' way.
      expect(partsOf(root.querySelector('.weapon-skill .value')!)).toBe('60 (+5)');
      expect(root.querySelector('.stats')!.classList).toContain('rows');
      expect(root.querySelector('.stats .abbreviation')?.textContent?.trim()).toBe('Strength');

      fixture.componentRef.setInput(
        'layout',
        box('column', [piece('stats'), piece('skills', { modifierStyle: 'STRUCK' })]),
      );
      await settle();
      expect(partsOf(strength())).toBe('14 ▼ 10');
      expect(partsOf(broadsword())).toBe('55 60');
      expect(broadsword().querySelector('s.base')?.textContent).toBe('55');
      expect(root.querySelector('.stats')!.classList).not.toContain('rows');
    });

    it('draws the attributes, the hit points, an HP row and the gear in their looks', async () => {
      loadSheet.mockResolvedValue(sheet({ fields: { ras: 'Alv' }, gear: [dragonskin] }));
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput('fields', [{ key: 'ras', label: 'Ras' }]);
      fixture.componentRef.setInput(
        'layout',
        box('column', [
          piece('fields', { look: 'boxes' }),
          piece('hp', { look: 'bars' }),
          piece('gear', { look: 'chips' }),
        ]),
      );
      await settle();
      expect(root.querySelector('dl[aria-label="Attributes"]')!.classList).toContain('boxes');
      expect(root.querySelector('ul.hp')!.classList).toContain('bars');
      expect(root.querySelector('ul.hp .bar')).not.toBeNull();
      expect(root.querySelector('ul.gear-list')!.classList).toContain('chips');

      fixture.componentRef.setInput(
        'layout',
        box('column', [piece('fields', { look: 'list' }), piece('hp:total', { look: 'boxes' })]),
      );
      await settle();
      expect(root.querySelector('dl[aria-label="Attributes"]')!.classList).toContain('list');
      expect(node(root, 'p-hp:total').querySelector('ul.hp')!.classList).toContain('boxes');
      // Without a look, the usual ones: side by side, a table, a list.
      fixture.componentRef.setInput(
        'layout',
        box('column', [piece('fields'), piece('hp'), piece('gear')]),
      );
      await settle();
      expect(root.querySelector('dl[aria-label="Attributes"]')!.classList).toContain('flow');
      expect(root.querySelector('ul.hp')!.className).toBe('plain-list hp');
      expect(root.querySelector('ul.gear-list')!.classList).not.toContain('chips');
      expect(root.querySelector('.gear-list .effects')).not.toBeNull();
    });

    it("draws the panel's own layout as it is, with a line to the full sheet for what it leaves out", async () => {
      loadSheet.mockResolvedValue(sheet({ gear: [sword], description: 'Big' }));
      const { root, fixture, settle } = await create();
      const openSheetWindow = vi.fn();
      (TestBed.inject(BoardActions) as unknown as Record<string, unknown>)['openSheetWindow'] =
        openSheetWindow;
      fixture.componentRef.setInput('layout', box('column', [piece('weapons'), piece('stats')]));
      fixture.componentRef.setInput('panelLayout', box('column', [piece('hp'), piece('stat:pow')]));
      // In the window the panel's layout is not used.
      await settle();
      expect(headings(root)).toEqual(['Weapons', 'Stats', 'Skills', 'Hit points']);
      expect(root.querySelector('.more')).toBeNull();

      fixture.componentRef.setInput('view', 'panel');
      await settle();
      expect(headings(root)).toEqual(['Hit points']);
      expect(node(root, 'p-stat:pow').textContent).toContain('POW');
      // Gear/Effects has nothing on this sheet, so it is not named.
      const more = root.querySelector<HTMLButtonElement>('.more button')!;
      expect(more.textContent?.trim()).toBe(
        'Description, Stats, Skills, Weapons: in the full sheet',
      );
      more.click();
      expect(openSheetWindow).toHaveBeenCalledWith('t1');

      // Without a layout of its own the panel shows the full sheet's, everything in it.
      fixture.componentRef.setInput('panelLayout', null);
      await settle();
      expect(headings(root)).toEqual(['Weapons', 'Stats', 'Skills', 'Hit points']);
      expect(root.querySelector('.more')).toBeNull();
    });

    describe('resources', () => {
      const amounts = [
        { id: 'mp', name: 'Magic points', current: 5, max: 12 },
        { id: 'sl', name: 'Spell slots', current: 1, max: 3 },
      ];
      const campaign: Resource[] = amounts.map((a) => ({
        id: a.id,
        name: a.name,
        max: null,
        formula: a.id === 'mp' ? '$POW' : null,
        ownMax: a.id === 'sl',
        pcsOnly: false,
        rest: null,
        restEmpties: false,
        everyone: false,
      }));
      let change: ReturnType<typeof vi.fn>;
      beforeEach(() => {
        change = vi.fn(async () => undefined);
        TestBed.overrideProvider(ResourceChanges, { useValue: { change } });
        loadSheet.mockResolvedValue(sheet({ resources: amounts }));
      });
      const resourceNames = (where: Element) =>
        [...where.querySelectorAll('ul.resources .name')].map((n) => n.textContent?.trim());

      it('shows them in a section after the hit points, a change saved at once', async () => {
        const { root } = await create();
        expect(headings(root)).toEqual(['Stats', 'Skills', 'Hit points', 'Resources']);
        expect(resourceNames(root)).toEqual(['Magic points', 'Spell slots']);

        root.querySelector<HTMLButtonElement>('[aria-label="Less Magic points"]')!.click();
        root.querySelector<HTMLButtonElement>('[aria-label="Spell slots: 3 of 3"]')!.click();
        expect(change.mock.calls).toEqual([
          ['t1', token.label, amounts[0], { add: -1 }],
          ['t1', token.label, amounts[1], { value: 3 }],
        ]);
      });

      it('shows one where the layout places it, and the section the rest', async () => {
        const { root, fixture, settle } = await create();
        fixture.componentRef.setInput(
          'layout',
          box('column', [piece('resource:spell slots', { look: 'bars' }), piece('resources')]),
        );
        await settle();
        const placed = node(root, 'p-resource:spell slots');
        expect(resourceNames(placed)).toEqual(['Spell slots']);
        expect(placed.querySelector('ul.resources.bars')).not.toBeNull();
        expect(resourceNames(node(root, 'p-resources'))).toEqual(['Magic points']);
      });

      it('shows them below a panel layout of its own that places none, as they are spent in play', async () => {
        const { root, fixture, settle } = await create();
        fixture.componentRef.setInput('view', 'panel');
        fixture.componentRef.setInput('panelLayout', box('column', [piece('hp')]));
        await settle();
        expect(headings(root)).toEqual(['Hit points', 'Resources']);
        expect(root.querySelector('.more')?.textContent).not.toContain('Resources');

        fixture.componentRef.setInput(
          'panelLayout',
          box('column', [piece('hp'), piece('resource:Magic points')]),
        );
        await settle();
        expect(headings(root)).toEqual(['Hit points']);
        expect(resourceNames(root)).toEqual(['Magic points']);
      });

      it('edits how much each has, and the maximum where each character has its own', async () => {
        const { root, fixture, settle } = await create();
        fixture.componentRef.setInput('resources', campaign);
        fixture.componentRef.setInput('editing', true);
        await settle();
        const form = root.querySelector('app-character-sheet-form')!;
        const field = (label: string) =>
          form.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
        expect(field('Magic points: how much')?.value).toBe('5');
        // Magic points' maximum is the campaign's formula, not this character's
        expect(field('Magic points: its own maximum')).toBeNull();
        expect(field('Spell slots: its own maximum')?.value).toBe('3');
        expect(field('Spell slots: how much')?.value).toBe('1');

        // Without a maximum of its own the character does not have it: nothing to say how much of
        field('Spell slots: its own maximum')!.value = ' ';
        field('Spell slots: its own maximum')!.dispatchEvent(new Event('input'));
        await settle();
        expect(field('Spell slots: how much')).toBeNull();
      });
    });

    it("edits in the full sheet's layout, not the panel's own", async () => {
      const { root, fixture, settle } = await create();
      fixture.componentRef.setInput(
        'layout',
        box('column', [box('row', [piece('stats'), piece('skills')], { id: 'body' })]),
      );
      fixture.componentRef.setInput('panelLayout', box('column', [piece('hp')]));
      fixture.componentRef.setInput('editing', true);
      await settle();

      const form = root.querySelector('app-character-sheet-form')!;
      const body = form.querySelector('[data-node-id="body"]')!;
      expect(
        body.querySelector('[data-node-id="p-stats"] input[aria-label="Strength"]'),
      ).not.toBeNull();
      expect(
        body.querySelector('[data-node-id="p-skills"] input[aria-label="Skill name"]'),
      ).not.toBeNull();
      // What the full sheet's layout leaves out is added below it, as on the sheet.
      expect(form.querySelector('[aria-label="Edit weapons"]')).not.toBeNull();
    });

    it('opens the full sheet in its window to edit, from the pencil, a double-click or F2 in the panel', async () => {
      const { root, fixture, settle } = await create();
      const openSheetWindow = vi.fn();
      (TestBed.inject(BoardActions) as unknown as Record<string, unknown>)['openSheetWindow'] =
        openSheetWindow;
      let requested = 0;
      fixture.componentInstance.editRequested.subscribe(() => requested++);
      fixture.componentRef.setInput('view', 'panel');
      await settle();

      root.querySelector<HTMLButtonElement>('button[aria-label="Edit sheet"]')!.click();
      root.querySelector('legend')!.dispatchEvent(new MouseEvent('dblclick'));
      root.querySelector('legend')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }));

      expect(openSheetWindow.mock.calls).toEqual([
        ['t1', { edit: true }],
        ['t1', { edit: true }],
        ['t1', { edit: true }],
      ]);
      expect(requested).toBe(0);
      expect(root.querySelector('app-character-sheet-form')).toBeNull();
    });

    it('opens the sheet in a window from the button by the pencil, where there is one', async () => {
      const { root, fixture, settle } = await create();
      const button = () =>
        root.querySelector<HTMLButtonElement>('button[aria-label="Open the sheet in a window"]');
      expect(button()).toBeNull();
      const openSheetWindow = vi.fn();
      (TestBed.inject(BoardActions) as unknown as Record<string, unknown>)['openSheetWindow'] =
        openSheetWindow;

      fixture.componentRef.setInput('canOpenWindow', true);
      await settle();
      button()!.click();

      expect(openSheetWindow).toHaveBeenCalledWith('t1');
      expect(root.querySelector('button.corner')?.getAttribute('aria-label')).toBe('Edit sheet');
    });
  });
});
