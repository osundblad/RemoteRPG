import { signal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterSheet, HitPoints } from '../core/models';
import { HitPointFigure, parseHpChange, rollDie } from './hit-point-figure';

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
        {
          id: 'legs',
          number: 1,
          name: 'Legs',
          rolls: [{ from: 1, to: 10 }],
          box: { x: 2, y: 6, w: 4, h: 3 },
        },
        {
          id: 'head',
          number: 2,
          name: 'Head',
          rolls: [{ from: 11, to: 19 }],
          box: { x: 3, y: 0, w: 2, h: 2 },
        },
        { id: 'tail', number: 3, name: 'Tail', rolls: [{ from: 20, to: 20 }], box: null },
      ],
      totalBox: null,
    },
  ],
  locationsReduceTotal: false,
};

const sheet = (head: number): CharacterSheet => ({
  characterId: 'c1',
  tokenIds: ['t1'],
  stats: [],
  skills: [],
  total: { max: 12, current: 12 },
  locations: [
    { locationId: 'head', max: 4, current: head },
    { locationId: 'tail', max: 3, current: 3 },
  ],
});

describe('parseHpChange', () => {
  it('reads damage and healing', () => {
    expect(parseHpChange('3')).toBe(-3);
    expect(parseHpChange(' -3 ')).toBe(-3);
    expect(parseHpChange('+2')).toBe(2);
    expect(parseHpChange('')).toBeNull();
    expect(parseHpChange('two')).toBeNull();
  });
});

describe('rollDie', () => {
  afterEach(() => vi.restoreAllMocks());

  it('gives every face of the die, and nothing else', () => {
    const faces = new Set(Array.from({ length: 2000 }, () => rollDie(20)));

    expect([...faces].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('draws again from the last, partial run of values, which would favor the low faces', () => {
    // 2^32 leaves 4 over when split into runs of 6: the last 4 values are drawn again.
    const values = [2 ** 32 - 1, 2 ** 32 - 4, 2 ** 32 - 5];
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      (array as Uint32Array)[0] = values.shift()!;
      return array;
    });

    expect(rollDie(6)).toBe(6);
    expect(random).toHaveBeenCalledTimes(3);
  });

  it('refuses a die it could not roll, rather than drawing for ever', () => {
    // 0 first: without the check it gives NaN at once, where the last two would never end.
    for (const sides of [0, -6, 2.5, NaN, Infinity, 2 ** 32 + 1]) {
      expect(() => rollDie(sides), `${sides} sides`).toThrow(RangeError);
    }
    expect(rollDie(1)).toBe(1);
    expect(rollDie(2 ** 32)).toBeGreaterThanOrEqual(1);
  });
});

describe('HitPointFigure', () => {
  let setCurrentHp: ReturnType<typeof vi.fn>;
  let changedSheet: ReturnType<typeof signal<CharacterSheet | null>>;

  beforeEach(() => {
    setCurrentHp = vi.fn(async (_t: string, _l: string | null, current: number) => sheet(current));
    changedSheet = signal<CharacterSheet | null>(null);
  });

  async function create(
    campaignHp: HitPoints = hitPoints,
    loaded: CharacterSheet = sheet(4),
    store: Record<string, unknown> = {},
  ) {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          board: signal({ hitPoints: campaignHp }),
          changedSheet,
          loadSheet: vi.fn(async () => loaded),
          setCurrentHp,
          refusedRolls: signal([]),
          ...store,
        }),
      ],
    });
    const fixture = TestBed.createComponent(HitPointFigure);
    fixture.componentRef.setInput('tokenId', 't1');
    fixture.componentRef.setInput('label', 'Vasana');
    fixture.componentRef.setInput('x', 100);
    fixture.componentRef.setInput('y', 100);
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    const parts = () =>
      [...root.querySelectorAll('.part')].map((p) => ({
        name: p.querySelector('.name')?.textContent?.trim(),
        numbers: p.querySelector('.numbers')?.textContent?.trim(),
        crossed: p.querySelectorAll('.pip.crossed').length,
        pips: p.querySelectorAll('.pip').length,
        inFigure: !!p.closest('.grid'),
        classes: ['hurt', 'down', 'maimed'].filter((c) => p.classList.contains(c)),
      }));
    const pip = (label: string) =>
      root.querySelector(`.pip[aria-label="${label}"]`) as HTMLButtonElement;
    return { fixture, root, settle, parts, pip, closed };
  }

  it('shows the locations in the figure, then the rest and Total HP, with a box per max HP', async () => {
    const { parts } = await create();
    expect(parts()).toEqual([
      { name: 'Legs', numbers: '-', crossed: 0, pips: 0, inFigure: true, classes: [] },
      { name: 'Head', numbers: '4/4', crossed: 0, pips: 4, inFigure: true, classes: [] },
      { name: 'Tail', numbers: '3/3', crossed: 0, pips: 3, inFigure: false, classes: [] },
      { name: 'Total HP', numbers: '12/12', crossed: 0, pips: 12, inFigure: false, classes: [] },
    ]);
  });

  it('does not show the load failure of a token shown before on the one shown now', async () => {
    let failFirst: (e: Error) => void = () => undefined;
    const loadSheet = vi.fn((tokenId: string) =>
      tokenId === 't1'
        ? new Promise<CharacterSheet>((_, reject) => (failFirst = reject))
        : Promise.resolve({ ...sheet(4), tokenIds: ['t2'] }),
    );
    const { fixture, root, settle, parts } = await create(hitPoints, sheet(4), { loadSheet });
    fixture.componentRef.setInput('tokenId', 't2');
    await settle();
    failFirst(new Error('Server down'));
    await settle();
    expect(root.textContent).not.toContain('Could not load the sheet.');
    expect(parts().find((p) => p.name === 'Head')?.numbers).toBe('4/4');
  });

  it('draws the figure without the empty grid around its boxes', async () => {
    const { root } = await create();
    const grid = root.querySelector('.grid') as HTMLElement;
    expect(grid.style.gridTemplateColumns).toBe('repeat(8, calc(var(--cell) / 2))');
    expect(grid.style.gridTemplateRows).toBe('repeat(18, calc(var(--cell) / 2))');
    const places = [...grid.querySelectorAll<HTMLElement>('.place')].map((p) => [
      p.style.gridColumn,
      p.style.gridRow,
    ]);
    expect(places).toEqual([
      ['1 / span 8', '13 / span 6'],
      ['3 / span 4', '1 / span 4'],
    ]);
  });

  it('shows the die range of each location on its HP line, and none for Total HP', async () => {
    const { root } = await create();
    const rolls = [...root.querySelectorAll('.part')].map(
      (p) => p.querySelector('.hp-line .rolls')?.textContent?.trim() ?? null,
    );
    expect(rolls).toEqual(['1-10', '11-19', '20', null]);
  });

  it('shows the armor points at each location, with the gear that is on', async () => {
    const loaded: CharacterSheet = {
      ...sheet(4),
      locations: [
        { locationId: 'head', max: 4, current: 4, ap: 1 },
        { locationId: 'tail', max: 3, current: 3 },
      ],
      gear: [
        {
          id: 'g1',
          name: 'Helmet',
          active: true,
          armor: [{ location: 2, ap: 3 }],
          stats: [],
          skills: [],
        },
        {
          id: 'g2',
          name: 'Cloak',
          active: false,
          armor: [{ location: null, ap: 1 }],
          stats: [],
          skills: [],
        },
      ],
    };
    const { root } = await create({ ...hitPoints, armorEnabled: true }, loaded);
    const ap = [...root.querySelectorAll('.part')].map((p) => p.querySelector('.ap'));
    // Legs (no HP on the sheet), Head, Tail (no armor), Total HP (armor is at the locations)
    expect(ap.map((a) => a?.textContent?.trim() ?? null)).toEqual([null, '4 AP', null, null]);
    expect(ap[1]?.getAttribute('title')).toBe('Armor points: 1 base, Helmet +3');
  });

  it('groups the boxes in fives, so a line breaks between groups', async () => {
    const { root } = await create();
    const total = [...root.querySelectorAll('.part')].at(-1)!;
    expect([...total.querySelectorAll('.pip-group')].map((g) => g.children.length)).toEqual([
      5, 5, 2,
    ]);
  });

  it('crosses off boxes as damage, heals by clicking a crossed one, and follows changes made elsewhere', async () => {
    const { pip, settle, parts } = await create();
    pip('Head: take damage down to 1').click();
    await settle();
    expect(setCurrentHp).toHaveBeenLastCalledWith('t1', 'head', 1);
    expect(parts()[1]).toMatchObject({ numbers: '1/4', crossed: 3, classes: ['hurt'] });

    pip('Head: heal to 3').click();
    await settle();
    expect(setCurrentHp).toHaveBeenLastCalledWith('t1', 'head', 3);

    changedSheet.set(sheet(-4));
    await settle();
    expect(parts()[1]).toMatchObject({
      numbers: '-4/4',
      crossed: 4,
      classes: ['hurt', 'down', 'maimed'],
    });
  });

  it('takes typed damage and healing for the chosen part', async () => {
    const { root, settle } = await create();
    (root.querySelectorAll('.name')[3] as HTMLButtonElement).click();
    await settle();
    const field = root.querySelector('.change input') as HTMLInputElement;
    expect(root.querySelector('.change span')?.textContent).toBe('Total HP');
    field.value = '5';
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(setCurrentHp).toHaveBeenLastCalledWith('t1', null, 7);

    field.value = 'lots';
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(root.querySelector('.problem')?.textContent).toContain('Type damage');
  });

  describe('roll button', () => {
    afterEach(() => vi.restoreAllMocks());

    /** The campaign's hit points, with the roll button in the top right corner of the figure. */
    const withRoll = (fields: Partial<HitPoints> = {}): HitPoints => ({
      ...hitPoints,
      tables: [{ ...hitPoints.tables[0], rollBox: { x: 6, y: 0, w: 2, h: 2 } }],
      ...fields,
    });
    /** The browser's random numbers, so that the die comes up {@code value}. */
    const dieShows = (value: number) =>
      vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
        (array as Uint32Array)[0] = value - 1;
        return array;
      });

    it('is there only when the GM placed it in the table figure', async () => {
      expect((await create()).root.querySelector('.roll')).toBeNull();
      TestBed.resetTestingModule();
      const { root } = await create(withRoll());
      const roll = root.querySelector('.roll') as HTMLButtonElement;
      expect(roll.getAttribute('aria-label')).toBe('Roll a hit location on a D20');
      expect(roll.querySelector('app-die-face')?.getAttribute('aria-label')).toBe('D20');
      expect(roll.querySelector('.rolled')?.textContent?.trim()).toBe('Roll');
    });

    it('rolls only here when the campaign says so, choosing the location hit with the focus in its field', async () => {
      dieShows(14);
      const { root, settle } = await create(withRoll({ hitRollsInLog: false }));
      document.body.append(root);
      (root.querySelector('.roll') as HTMLButtonElement).click();
      await settle();

      expect(root.querySelector('.rolled')?.textContent?.trim()).toBe('14');
      expect(root.querySelector('.change span')?.textContent).toBe('Head');
      expect(document.activeElement).toBe(root.querySelector('.change input'));
      root.remove();
    });

    it('lights up and lands each result as the Dice log does, also the same number again', async () => {
      dieShows(14);
      const warnings = vi.spyOn(console, 'warn');
      const { root, settle } = await create(withRoll({ hitRollsInLog: false }));
      const roll = root.querySelector('.roll') as HTMLButtonElement;
      expect(roll.querySelector('.lit')).toBeNull();
      expect(roll.querySelector('.landed')).toBeNull();

      roll.click();
      await settle();
      const lit = roll.querySelector('.lit');
      const landed = roll.querySelector('.landed');
      expect(lit?.getAttribute('aria-hidden')).toBe('true');
      expect(landed?.textContent?.trim()).toBe('14');

      roll.click();
      await settle();
      // New elements, so that their animations run again
      expect(roll.querySelector('.lit')).not.toBeNull();
      expect(roll.querySelector('.lit')).not.toBe(lit);
      expect(roll.querySelector('.landed')).not.toBe(landed);
      expect(roll.querySelector('.landed')?.textContent?.trim()).toBe('14');
      // Made anew on purpose, without Angular's warning (NG0956) about a block tracked as itself made anew.
      expect(warnings).not.toHaveBeenCalled();
    });

    it('lights up the location hit as it does the button, again on each result', async () => {
      dieShows(14);
      const { root, settle } = await create(withRoll({ hitRollsInLog: false }));
      const roll = root.querySelector('.roll') as HTMLButtonElement;
      const litParts = () =>
        [...root.querySelectorAll('.part')]
          .filter((p) => p.querySelector('.lit'))
          .map((p) => p.querySelector('.name')?.textContent?.trim());
      expect(litParts()).toEqual([]);

      roll.click();
      await settle();
      expect(litParts()).toEqual(['Head']);
      const lit = root.querySelector('.part .lit');
      expect(lit?.getAttribute('aria-hidden')).toBe('true');

      roll.click();
      await settle();
      // A new element, so that its animation runs again
      expect(litParts()).toEqual(['Head']);
      expect(root.querySelector('.part .lit')).not.toBe(lit);
    });

    it('says when the location hit has no max HP on the sheet, or there is none', async () => {
      dieShows(5);
      const { root, settle } = await create(withRoll({ hitRollsInLog: false }));
      (root.querySelector('.roll') as HTMLButtonElement).click();
      await settle();
      expect(root.querySelector('.problem')?.textContent).toContain(
        'Legs is hit, but has no max HP on this sheet.',
      );

      TestBed.resetTestingModule();
      dieShows(20);
      const table = withRoll().tables[0];
      const noTail = withRoll({
        hitRollsInLog: false,
        tables: [{ ...table, locations: table.locations.slice(0, 2) }],
      });
      const second = await create(noTail);
      (second.root.querySelector('.roll') as HTMLButtonElement).click();
      await second.settle();
      expect(second.root.querySelector('.problem')?.textContent).toContain(
        'No hit location on a 20.',
      );
    });

    it('rolls in the Dice log, for the GM hidden for an NPC, and chooses the location once the roll is back', async () => {
      const rolls = signal<{ id: string; results: { total: number }[] }[]>([]);
      const rollLabeled = vi.fn();
      const { root, settle } = await create(withRoll(), sheet(4), {
        rolls,
        rollLabeled,
        isGm: signal(true),
        activeMap: signal({ tokens: [{ id: 't1', type: 'NPC' }] }),
      });
      const roll = root.querySelector('.roll') as HTMLButtonElement;
      roll.click();
      await settle();

      expect(rollLabeled).toHaveBeenCalledWith(
        'd20',
        true,
        expect.any(String),
        'Hit location of Vasana',
      );
      expect(roll.disabled).toBe(true);
      expect(root.querySelector('.rolled')?.textContent?.trim()).toBe('...');
      expect(root.querySelector('.lit, .landed')).toBeNull();

      const id = rollLabeled.mock.calls[0][2] as string;
      rolls.set([
        { id: 'other', results: [{ total: 1 }] },
        { id, results: [{ total: 20 }] },
      ]);
      await settle();
      expect(roll.disabled).toBe(false);
      expect(root.querySelector('.rolled')?.textContent?.trim()).toBe('20');
      expect(root.querySelector('.rolled .landed')).not.toBeNull();
      expect(root.querySelector('.roll .lit')).not.toBeNull();
      expect(root.querySelector('.change span')?.textContent).toBe('Tail');
    });

    it('waits no longer when the server did not make its roll, which a notice has said, but does when it was another', async () => {
      const refusedRolls = signal<readonly string[]>([]);
      const rollLabeled = vi.fn();
      const { root, settle } = await create(withRoll(), sheet(4), {
        rolls: signal([]),
        refusedRolls,
        rollLabeled,
        isGm: signal(false),
        activeMap: signal({ tokens: [{ id: 't1', type: 'PC' }] }),
      });
      const roll = root.querySelector('.roll') as HTMLButtonElement;
      roll.click();
      await settle();
      expect(roll.disabled).toBe(true);

      refusedRolls.set(['another']);
      await settle();
      expect(roll.disabled).toBe(true);

      // Another refused right after its own hides nothing from it
      refusedRolls.set(['another', rollLabeled.mock.calls[0][2] as string, 'a third']);
      await settle();

      expect(roll.disabled).toBe(false);
      expect(root.querySelector('.rolled')?.textContent?.trim()).toBe('Roll');
      expect(root.querySelector('.problem')).toBeNull();
    });

    it('takes Enter still held from rolling for nothing typed in the damage field', async () => {
      const { root, settle } = await create();
      const field = root.querySelector('.change input') as HTMLInputElement;
      const enter = async (repeat: boolean) => {
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat }));
        await settle();
        return root.querySelector('.problem')?.textContent?.trim() ?? null;
      };

      expect(await enter(true)).toBeNull();
      expect(await enter(false)).toBe('Type damage such as 3, or +3 to heal.');
    });

    it.each([
      { gm: true, revealed: true, hidden: false },
      { gm: true, revealed: false, hidden: true },
      { gm: false, revealed: true, hidden: false },
    ])(
      "rolls in the Dice log for a PC, for the GM alone on the GM's map the players are not shown: $gm, $revealed",
      async ({ gm, revealed, hidden }) => {
        const rollLabeled = vi.fn();
        const { root, settle } = await create(withRoll(), sheet(4), {
          rolls: signal([]),
          rollLabeled,
          isGm: signal(gm),
          activeMap: signal({ revealed, tokens: [{ id: 't1', type: 'PC' }] }),
        });
        (root.querySelector('.roll') as HTMLButtonElement).click();
        await settle();
        expect(rollLabeled.mock.calls[0][1]).toBe(hidden);
      },
    );

    describe('with several hit rolls', () => {
      /** Melee on a D20 as in the table above, and Ranged on a D6, which never hits the tail. */
      const twoRolls = (fields: Partial<HitPoints> = {}): HitPoints => {
        const table = withRoll().tables[0];
        const ranged = [{ from: 1, to: 3 }, { from: 4, to: 6 }, null];
        return withRoll({
          tables: [
            {
              ...table,
              rolls: [
                { name: 'Melee', die: 20 },
                { name: 'Ranged', die: 6 },
              ],
              locations: table.locations.map((l, i) => ({ ...l, rolls: [l.rolls[0], ranged[i]] })),
            },
          ],
          ...fields,
        });
      };
      const shownRolls = (root: HTMLElement) =>
        [...root.querySelectorAll('.part .rolls')].map((r) => r.textContent?.trim());
      const picked = (root: HTMLElement, name: string) =>
        root.querySelector<HTMLInputElement>(`[role=radiogroup] input[aria-label="${name}"]`)!;
      const pick = async (
        made: { root: HTMLElement; settle: () => Promise<void> },
        name: string,
      ) => {
        picked(made.root, name).click();
        await made.settle();
      };

      it('has them to pick from above the figure, the first at first; none with one roll', async () => {
        expect((await create(withRoll())).root.querySelector('[role=radiogroup]')).toBeNull();
        TestBed.resetTestingModule();

        const { root } = await create(twoRolls());

        const group = root.querySelector('[role=radiogroup]')!;
        expect(group.getAttribute('aria-label')).toBe('Hit roll');
        expect(group.nextElementSibling?.classList.contains('grid')).toBe(true);
        expect(picked(root, 'Melee').checked).toBe(true);
        expect(shownRolls(root)).toEqual(['1-10', '11-19', '20']);
        expect(root.querySelector('.part .rolls')?.getAttribute('title')).toBe(
          'Hit on 1-10 (Melee)',
        );
        expect(root.querySelector('.roll')?.getAttribute('aria-label')).toBe(
          'Roll a Melee hit location on a D20',
        );
      });

      it('shows the rolls of the one picked and rolls its die, the Dice log saying which', async () => {
        const rolls = signal<{ id: string; results: { total: number }[] }[]>([]);
        const rollLabeled = vi.fn();
        const made = await create(twoRolls(), sheet(4), {
          rolls,
          rollLabeled,
          isGm: signal(false),
          activeMap: signal({ tokens: [{ id: 't1', type: 'PC' }] }),
        });
        const { root, settle } = made;

        await pick(made, 'Ranged');

        expect(shownRolls(root)).toEqual(['1-3', '4-6']);
        const roll = root.querySelector('.roll') as HTMLButtonElement;
        expect(roll.getAttribute('aria-label')).toBe('Roll a Ranged hit location on a D6');
        expect(roll.querySelector('app-die-face')?.getAttribute('aria-label')).toBe('D6');
        roll.click();
        await settle();
        expect(rollLabeled).toHaveBeenCalledWith(
          'd6',
          false,
          expect.any(String),
          'Hit location of Vasana (Ranged)',
        );
        // A 5 is the legs in melee, and the head at range.
        rolls.set([{ id: rollLabeled.mock.calls[0][2] as string, results: [{ total: 5 }] }]);
        await settle();
        expect(root.querySelector('.change span')?.textContent).toBe('Head');
      });

      it('rolls for a long name too, shortened to what the Dice log takes', async () => {
        const rollLabeled = vi.fn();
        const made = await create(twoRolls(), sheet(4), {
          rolls: signal([]),
          rollLabeled,
          isGm: signal(false),
          activeMap: signal({ tokens: [{ id: 't1', type: 'PC' }] }),
        });
        made.fixture.componentRef.setInput('label', 'V'.repeat(80));

        await pick(made, 'Ranged');
        (made.root.querySelector('.roll') as HTMLButtonElement).click();

        const label = rollLabeled.mock.calls[0][3] as string;
        expect(label).toHaveLength(80);
        expect(label).toMatch(/^Hit location of V+…V+ \(Ranged\)$/);
      });

      it('forgets the roll shown when another is picked', async () => {
        dieShows(5);
        const made = await create(twoRolls({ hitRollsInLog: false }));
        const { root, settle } = made;
        (root.querySelector('.roll') as HTMLButtonElement).click();
        await settle();
        expect(root.querySelector('.rolled')?.textContent?.trim()).toBe('5');
        expect(root.querySelector('.problem')?.textContent).toContain('Legs is hit');
        expect(
          root
            .querySelector('.part .lit')
            ?.closest('.part')
            ?.querySelector('.name')
            ?.textContent?.trim(),
        ).toBe('Legs');

        await pick(made, 'Ranged');

        expect(root.querySelector('.rolled')?.textContent?.trim()).toBe('Roll');
        expect(root.querySelector('.problem')).toBeNull();
        expect(root.querySelector('.part .lit')).toBeNull();
      });

      it('opens on the roll last picked for the table in this browser', async () => {
        await pick(await create(twoRolls()), 'Ranged');
        TestBed.resetTestingModule();

        const { root } = await create(twoRolls());

        expect(picked(root, 'Ranged').checked).toBe(true);
        expect(shownRolls(root)).toEqual(['1-3', '4-6']);
      });
    });
  });

  describe('dragging', () => {
    async function draggable() {
      const made = await create();
      const card = made.root.querySelector('.card') as HTMLElement;
      const pointer = (
        target: Element,
        type: string,
        clientX: number,
        clientY: number,
        more: PointerEventInit = {},
      ) => {
        target.dispatchEvent(
          new PointerEvent(type, { bubbles: true, button: 0, clientX, clientY, ...more }),
        );
        made.fixture.detectChanges();
      };
      const at = () => [card.style.left, card.style.top];
      return { ...made, header: made.root.querySelector('header')!, pointer, at };
    }

    it('moves by its title bar, and stays there when the token moves', async () => {
      const { fixture, header, pointer, at } = await draggable();
      expect(at()).toEqual(['132px', '100px']); // beside the token at (100, 100)
      expect(header.title).toBe('Drag to move');

      pointer(header, 'pointermove', 300, 300); // not pressed
      expect(at()).toEqual(['132px', '100px']);
      pointer(header, 'pointerdown', 140, 105);
      pointer(header, 'pointermove', 340, 305);
      expect(at()).toEqual(['332px', '300px']);
      pointer(header, 'pointermove', 10, 10, { pointerId: 7 }); // another finger
      expect(at()).toEqual(['332px', '300px']);
      pointer(header, 'pointerup', 340, 305);
      pointer(header, 'pointermove', 600, 600);
      expect(at()).toEqual(['332px', '300px']);

      fixture.componentRef.setInput('x', 500);
      fixture.detectChanges();
      expect(at()).toEqual(['332px', '300px']);
    });

    it('stays inside the window, and the next drag starts where it is shown', async () => {
      const { header, pointer, at } = await draggable();

      pointer(header, 'pointerdown', 140, 105);
      pointer(header, 'pointermove', -300, -300);
      expect(at()).toEqual(['8px', '8px']);
      pointer(header, 'pointerup', -300, -300);

      pointer(header, 'pointerdown', 20, 20);
      pointer(header, 'pointermove', 30, 40);
      expect(at()).toEqual(['18px', '28px']);
    });

    it('does not move from its close button, nor with another mouse button', async () => {
      const { root, header, pointer, at } = await draggable();
      const close = root.querySelector('header button[aria-label="Close"]')!;

      pointer(close, 'pointerdown', 140, 105);
      pointer(header, 'pointermove', 340, 305);
      pointer(header, 'pointerdown', 140, 105, { button: 2 });
      pointer(header, 'pointermove', 340, 305);

      expect(at()).toEqual(['132px', '100px']);
    });
  });

  it('closes on Escape, on a click beside it and with its X button', async () => {
    const { root, closed } = await create();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    (root.querySelector('.menu-backdrop') as HTMLElement).dispatchEvent(
      new Event('pointerdown', { bubbles: true }),
    );
    const close = root.querySelector<HTMLButtonElement>('header button[aria-label="Close"]')!;
    expect(close.title).toBe('Close (Escape)');
    expect(close.querySelector('app-icon')).not.toBeNull();
    close.click();
    expect(closed).toHaveBeenCalledTimes(3);
  });

  describe('measuring itself', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('is placed without being told of size changes where it cannot be (jsdom), with no error', async () => {
      vi.stubGlobal('ResizeObserver', undefined);
      const errors = vi.spyOn(console, 'error');

      const { root } = await create();

      expect(root.querySelector('.card')).not.toBeNull();
      expect(errors).not.toHaveBeenCalled();
    });

    it('is told of its card changing size until it is closed', async () => {
      const observed: Element[] = [];
      const disconnect = vi.fn();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe(element: Element) {
            observed.push(element);
          }
          disconnect = disconnect;
        },
      );

      const { fixture, root } = await create();
      expect(observed).toEqual([root.querySelector('.card')]);
      expect(disconnect).not.toHaveBeenCalled();

      fixture.destroy();
      expect(disconnect).toHaveBeenCalledTimes(1);
    });
  });
});
