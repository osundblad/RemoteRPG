import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../../core/board.store';
import { CreatureLibrary } from '../../core/creature-library';
import { Creature, ImportableToken, NewToken, Participant } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { AddTokenPanel } from './add-token-panel';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';

const alice: Participant = {
  id: 'alice',
  displayName: 'Alice',
  role: 'PLAYER',
  presence: 'CONNECTED',
};

function setup(isGm: boolean) {
  const fixture = TestBed.createComponent(AddTokenPanel);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('players', [alice]);
  fixture.detectChanges();
  const emitted: NewToken[] = [];
  providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
  const root = fixture.nativeElement as HTMLElement;
  const name = root.querySelector('input[maxlength]') as HTMLInputElement;
  name.value = 'Pip';
  name.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  (
    [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Add to board',
    ) as HTMLButtonElement
  ).click();
  return { emitted, root };
}

describe('AddTokenPanel', () => {
  beforeEach(() => provideBoardActions());

  it('adds the token when Enter is pressed in the name, once there is a name', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.detectChanges();
    const emitted: NewToken[] = [];
    providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
    const name = (fixture.nativeElement as HTMLElement).querySelector(
      'input[aria-label=Name]',
    ) as HTMLInputElement;
    const enter = () => name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    enter();
    expect(emitted).toEqual([]);

    name.value = 'Orc [1-2]';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    enter();
    fixture.detectChanges();
    expect(emitted).toMatchObject([{ label: 'Orc [1-2]' }]);
    expect(name.value).toBe('');
  });

  it('lets the game master pick the owner, defaulting to the first player', () => {
    const { emitted, root } = setup(true);
    expect(root.textContent).toContain('Controlled by');
    expect(emitted).toMatchObject([{ type: 'PC', label: 'Pip', ownerParticipantId: 'alice' }]);
  });

  it('sends the trimmed description, or none, and empties it for the next token', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', false);
    fixture.componentRef.setInput('players', [alice]);
    fixture.detectChanges();
    const emitted: NewToken[] = [];
    providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
    const root = fixture.nativeElement as HTMLElement;
    const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      el.value = value;
      el.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const add = () =>
      [...root.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Add to board')!
        .click();
    const description = root.querySelector('textarea') as HTMLTextAreaElement;
    expect(description.closest('label')?.textContent).toContain('Description');

    type(root.querySelector('input[maxlength]') as HTMLInputElement, 'Pip');
    type(description, '  A **brave** halfling  ');
    add();
    fixture.detectChanges();
    expect(description.value).toBe('');
    type(root.querySelector('input[maxlength]') as HTMLInputElement, 'Pop');
    add();
    expect(emitted.map((t) => t.description)).toEqual(['A **brave** halfling', null]);
  });

  it('gives players a name, description and color, and never sends an owner or a type choice', () => {
    const { emitted, root } = setup(false);
    expect(root.textContent).not.toContain('Controlled by');
    expect(root.textContent).not.toContain('Type');
    expect(emitted).toMatchObject([
      { type: 'PC', label: 'Pip', ownerParticipantId: null, image: null },
    ]);
  });

  it('adds tokens of one square unless another size is picked, right under the name, for GM and player alike', () => {
    for (const isGm of [true, false]) {
      TestBed.resetTestingModule();
      provideBoardActions();
      const fixture = TestBed.createComponent(AddTokenPanel);
      fixture.componentRef.setInput('isGm', isGm);
      fixture.componentRef.setInput('players', [alice]);
      fixture.componentRef.setInput('start', { mode: isGm ? 'NPC' : 'PC' });
      fixture.detectChanges();
      const emitted: NewToken[] = [];
      providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
      const root = fixture.nativeElement as HTMLElement;
      const segments = [
        ...root.querySelectorAll<HTMLElement>(
          'app-segmented-control[aria-label="Token size"] .segment',
        ),
      ];
      const name = root.querySelector('input[aria-label=Name]') as HTMLInputElement;
      // Right under the name (and the Count of the GM's NPCs): the next field there is.
      let next = name.closest('.field')!.nextElementSibling!;
      if (next.matches('.count')) {
        next = next.nextElementSibling!;
      }
      expect(next.contains(segments[0])).toBe(true);
      const add = (label: string) => {
        name.value = label;
        name.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        fixture.detectChanges();
      };

      add('Pip');
      segments[3].querySelector('input')!.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      add('Ogre');
      add('Troll'); // the size picked stays for the next one added

      expect(emitted.map((t) => [t.label, t.size])).toEqual([
        ['Pip', 1],
        ['Ogre', 3],
        ['Troll', 3],
      ]);
      // A new press of New PC or New NPC starts at one square again.
      fixture.componentRef.setInput('start', { mode: isGm ? 'NPC' : 'PC' });
      fixture.detectChanges();
      expect(root.querySelector('.segment.picked')!.textContent!.trim()).toBe('1');
    }
  });

  it('starts a new token with the first color of the token palette', () => {
    localStorage.clear();
    TestBed.inject(SettingsService).setPaletteColor('token', 0, '#abcdef');
    expect(setup(false).emitted).toMatchObject([{ color: '#abcdef' }]);
    localStorage.clear();
  });

  it('started with Copy from map, shows only the copy box, where the GM copies chosen tokens', () => {
    const importable: ImportableToken[] = [
      { id: 'a', label: 'Rat', type: 'NPC', mapName: 'Cave' },
      { id: 'b', label: 'Bat', type: 'NPC', mapName: 'Cave' },
    ];
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('importable', importable);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const imported: string[][] = [];
    providedBoardActions().importTokens.mockImplementation((ids) => imported.push(ids));
    expect(root.querySelector('fieldset.import')).toBeNull();

    fixture.componentRef.setInput('start', { mode: 'COPY' });
    fixture.detectChanges();
    expect(root.querySelector('fieldset.import legend')?.textContent?.trim()).toBe(
      'Copy from other maps',
    );
    expect(root.querySelector('input[aria-label="Name"]')).toBeNull();
    const boxes = root.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    expect(boxes.length).toBe(2);
    const copy = [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Copy to this map',
    ) as HTMLButtonElement;
    expect(copy.disabled).toBe(true);

    boxes[1].click();
    fixture.detectChanges();
    expect(copy.disabled).toBe(false);
    copy.click();
    expect(imported).toEqual([['b']]);

    // Back to adding with New NPC.
    fixture.componentRef.setInput('start', { mode: 'NPC' });
    fixture.detectChanges();
    expect(root.querySelector('fieldset.import')).toBeNull();
    expect(root.querySelector('legend')?.textContent?.trim()).toBe('New NPC');
  });

  it('heads the form with the type, whatever name is typed', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const heading = () => root.querySelector('legend')?.textContent?.trim();
    expect(heading()).toBe('New PC');

    fixture.componentRef.setInput('start', { mode: 'NPC' });
    fixture.detectChanges();
    expect(heading()).toBe('New NPC');

    const name = root.querySelector('input[maxlength]') as HTMLInputElement;
    name.value = 'Orc';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(heading()).toBe('New NPC');
  });

  it('asks who controls a new PC right after its name, and offers no sheet file (From file does)', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('start', { mode: 'PC' });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    // The name's field holds the creature library's button too, so it is no label.
    const labels = [...root.querySelectorAll('fieldset > .field')]
      .filter((f) => f.matches('label') || f.querySelector('input[aria-label=Name]'))
      .map((l) => l.textContent?.trim().split(/\s/)[0]);
    expect(labels.slice(0, 3)).toEqual(['Name', 'Controlled', 'Description']);
    const order = [...root.querySelectorAll('app-image-color-selector, .actions')].map(
      // The buttons' own class, not the one that keeps them in sight.
      (e) => [...e.classList].find((c) => c !== 'sticky-actions') ?? e.tagName.toLowerCase(),
    );
    expect(order).toEqual(['app-image-color-selector', 'actions']);
    expect(root.querySelector('input[type=file][accept*=yaml]')).toBeNull(); // the picture's file input stays
    expect(root.textContent).not.toContain('Upload sheet');
  });

  it('closes without adding anything on Cancel', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('start', { mode: 'NPC' });
    fixture.detectChanges();
    let cancelled = 0;
    const added: NewToken[] = [];
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    providedBoardActions().addToken.mockImplementation(async (t) => void added.push(t));
    const root = fixture.nativeElement as HTMLElement;
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();
    expect(cancelled).toBe(1);
    expect(added).toEqual([]);
  });

  it('picks the player a new PC is for under Controlled by, and adds it for them', () => {
    const bob: Participant = { ...alice, id: 'bob', displayName: 'Bob' };
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice, bob]);
    fixture.componentRef.setInput('start', { mode: 'PC', owner: 'bob' });
    fixture.detectChanges();
    const added: NewToken[] = [];
    providedBoardActions().addToken.mockImplementation(async (t) => void added.push(t));
    const root = fixture.nativeElement as HTMLElement;
    const select = [...root.querySelectorAll('label.field')]
      .find((l) => l.textContent?.trim().startsWith('Controlled by'))!
      .querySelector('select') as HTMLSelectElement;
    expect(select.selectedOptions[0].textContent?.trim()).toBe('Bob');

    const name = root.querySelector('input[aria-label=Name]') as HTMLInputElement;
    name.value = 'Lina';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...root.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Add to board')!
      .click();
    expect(added).toMatchObject([{ type: 'PC', label: 'Lina', ownerParticipantId: 'bob' }]);
  });

  it('starts with the type picked with the New PC or New NPC button, with the cursor in the name', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.autoDetectChanges();
    document.body.appendChild(fixture.nativeElement);
    const root = fixture.nativeElement as HTMLElement;

    fixture.componentRef.setInput('start', { mode: 'NPC' });
    fixture.detectChanges();
    expect(root.querySelector('legend')?.textContent?.trim()).toBe('New NPC');
    expect(root.textContent).not.toContain('Type');
    // An NPC has no owner to choose, so the form has no dropdown at all.
    expect(root.querySelector('select')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('input[aria-label="Name"]'));
    root.remove();
  });

  it('shows no import box for players', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', false);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('importable', [
      { id: 'a', label: 'Rat', type: 'NPC', mapName: 'Cave' },
    ]);
    fixture.componentRef.setInput('start', { mode: 'COPY' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('fieldset.import')).toBeNull();
  });

  describe('importing a sheet file', () => {
    async function importing(isGm: boolean, text: string) {
      const fixture = TestBed.createComponent(AddTokenPanel);
      fixture.componentRef.setInput('isGm', isGm);
      fixture.componentRef.setInput('players', [alice]);
      fixture.componentRef.setInput('start', {
        mode: 'IMPORT',
        file: new File([text], 'orc.yaml'),
      });
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      const emitted: NewToken[] = [];
      providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
      const root = fixture.nativeElement as HTMLElement;
      const add = [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Add to board',
      ) as HTMLButtonElement;
      return { fixture, root, emitted, add };
    }

    it('fills in the type and name from the file and adds every token with its sheet', async () => {
      const { fixture, root, emitted, add } = await importing(
        true,
        'type: NPC\nname: Orc [1-3]\nstats:\n  STR: 14\nhp:\n  total: 11\n',
      );
      expect(root.textContent).toContain('Sheet: orc.yaml');
      expect((root.querySelector('input[aria-label=Name]') as HTMLInputElement).value).toBe(
        'Orc [1-3]',
      );
      expect((root.querySelector('select') as HTMLSelectElement).value).toBe('NPC');
      add.click();
      fixture.detectChanges();
      expect(emitted).toMatchObject([
        {
          type: 'NPC',
          label: 'Orc [1-3]',
          sheet: { stats: { STR: 14 }, skills: {}, hp: { total: 11, locations: {} } },
        },
      ]);
    });

    it('adds the NPC file of a player as a PC, and says what it left out', async () => {
      const player = await importing(
        false,
        'type: NPC\nname: Orc\nstats:\n  STR: lots\n  POW: 9\n',
      );
      expect(player.root.querySelector('[role=status]')?.textContent).toContain(
        'Left out: type NPC (players add PCs), STR lots.',
      );
      player.add.click();
      expect(player.emitted).toMatchObject([
        { type: 'PC', label: 'Orc', sheet: { stats: { POW: 9 } } },
      ]);
    });

    it('refuses a file that is not a sheet file', async () => {
      const broken = await importing(true, '- a list');
      expect(broken.root.querySelector('[role=alert]')?.textContent).toContain(
        'The file must list',
      );
      expect(broken.add.disabled).toBe(true);
    });
  });

  describe('the creature library', () => {
    const orc: Creature = {
      id: 'c1',
      name: 'Orc',
      sheet: {
        stats: { STR: 12, LUCK: 2 },
        skills: { Axe: 40 },
        hp: { total: 11, locations: {} },
        description: 'Smelly',
      },
      size: 2,
      color: '#556b2f',
      imageId: 'img-orc',
    };
    const plain = { stats: {}, skills: {}, hp: { total: null, locations: {} } };
    const wolf: Creature = { ...orc, id: 'c2', name: 'Wolf', sheet: plain, size: 1 };
    const ogre: Creature = { ...orc, id: 'c3', name: 'Ogre', sheet: plain, size: 3 };

    function adding(
      creatures = [orc, wolf, ogre],
      options: { recent?: string[]; isGm?: boolean } = {},
    ) {
      const library = {
        creatures: signal(creatures),
        recent: signal(options.recent ?? []),
        load: vi.fn(async () => creatures),
        used: vi.fn(),
      };
      TestBed.overrideProvider(CreatureLibrary, { useValue: library });
      TestBed.overrideProvider(BoardStore, {
        useValue: {
          board: signal({
            stats: [{ id: 's1', name: 'Strength', abbreviation: 'STR' }],
            hitPoints: { enabled: false, tables: [] },
            fields: [],
          }),
        },
      });
      const fixture = TestBed.createComponent(AddTokenPanel);
      fixture.componentRef.setInput('isGm', options.isGm ?? true);
      fixture.componentRef.setInput('players', [alice]);
      fixture.componentRef.setInput('start', { mode: 'NPC' });
      fixture.detectChanges();
      const emitted: NewToken[] = [];
      providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
      const root = fixture.nativeElement as HTMLElement;
      const name = root.querySelector('input[aria-label=Name]') as HTMLInputElement;
      const type = (text: string) => {
        name.value = text;
        name.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };
      const key = (k: string) => {
        name.dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true }));
        fixture.detectChanges();
      };
      const options_ = () =>
        [...root.querySelectorAll('li[role=option]')].map((li) =>
          li.querySelector('.name')?.textContent?.trim(),
        );
      const book = () =>
        root.querySelector('button[aria-label="Creature library"]') as HTMLButtonElement | null;
      const chip = () => root.querySelector('.chip')?.textContent?.replace('×', '').trim() ?? null;
      const count = () => root.querySelector('.count input') as HTMLInputElement | null;
      const add = () => {
        (
          [...root.querySelectorAll('button')].find(
            (b) => b.textContent?.trim() === 'Add to board',
          ) as HTMLButtonElement
        ).click();
        fixture.detectChanges();
      };
      return {
        fixture,
        root,
        library,
        emitted,
        name,
        type,
        key,
        options: options_,
        book,
        chip,
        count,
        add,
      };
    }

    it('reads the library as the GM opens the form for NPCs, and offers it from the book', () => {
      const { root, library, book, options, fixture } = adding([orc, wolf, ogre], {
        recent: ['c2'],
      });
      expect(library.load).toHaveBeenCalled();
      expect(root.querySelector('[role=listbox]')).toBeNull(); // not on focus: only the book opens it

      book()!.click();
      fixture.detectChanges();
      expect(options()).toEqual(['Wolf', 'Ogre', 'Orc']); // used lately first
      expect(root.querySelector('li.active')).toBeNull();
      expect([...root.querySelectorAll('li[role=option]')].at(-1)?.textContent).toContain(
        '2×2 · HP 11 · 1 skill',
      );
      book()!.click();
      fixture.detectChanges();
      expect(root.querySelector('[role=listbox]')).toBeNull();
    });

    it('marks a creature with the arrows and picks it with Enter: its name, sheet, look and description', () => {
      const { root, book, key, name, chip, fixture } = adding();
      book()!.click();
      fixture.detectChanges();
      key('ArrowDown');
      key('ArrowDown');
      key('ArrowDown');
      key('ArrowUp');
      expect(root.querySelector('li.active .name')?.textContent?.trim()).toBe('Orc');
      expect(name.getAttribute('aria-activedescendant')).toBe('creature-choices-1');
      key('Enter');

      expect(name.value).toBe('Orc');
      expect(chip()).toBe('Sheet: Orc (library)');
      expect(root.querySelector('[role=listbox]')).toBeNull();
      expect(root.querySelector('.segment.picked')!.textContent!.trim()).toBe('2');
      expect((root.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Smelly');
      expect(root.textContent).toContain(
        'The players see the description once the NPC is revealed.',
      );
      expect(root.textContent).toContain('Left out: LUCK.');
    });

    it('lists the creatures holding what is typed, and adds the name as typed on Enter with none marked', () => {
      const { emitted, type, key, options, chip } = adding();
      type('o');
      expect(options()).toEqual(['Ogre', 'Orc', 'Wolf']);
      type('wo');
      expect(options()).toEqual(['Wolf']);
      expect(chip()).toBeNull();
      key('Enter');
      expect(emitted).toMatchObject([{ label: 'wo', sheet: null, count: 1 }]);
    });

    it('picks a creature whose whole name is typed, also with a range, and drops it for another name', () => {
      const { type, chip, count, key, root } = adding();
      type('orc');
      expect(chip()).toBe('Sheet: Orc (library)');
      type('Orc [2-4]');
      expect(chip()).toBe('Sheet: Orc (library)');
      expect(count()!.disabled).toBe(true);
      expect(count()!.value).toBe('3');
      expect(count()!.closest('label')!.title).toBe('The range in the name sets how many');
      type('Orcs');
      expect(chip()).toBeNull();
      expect(count()!.disabled).toBe(false);
      key('Escape');
      expect(root.querySelector('[role=listbox]')).toBeNull();
    });

    it("adds the creature's NPCs with their own copies of its sheet, and keeps it picked to add more", () => {
      const { emitted, type, count, add, library, name, chip, fixture } = adding();
      type('Orc');
      count()!.value = '3';
      count()!.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      add();
      add();
      expect(emitted).toEqual([
        expect.objectContaining({
          type: 'NPC',
          label: 'Orc',
          description: 'Smelly',
          sheet: orc.sheet,
          size: 2,
          color: '#556b2f',
          imageId: 'img-orc',
          count: 3,
        }),
        expect.objectContaining({ label: 'Orc', sheet: orc.sheet, count: 3 }),
      ]);
      expect(library.used).toHaveBeenCalledWith('c1');
      expect(name.value).toBe('Orc');
      expect(chip()).toBe('Sheet: Orc (library)');
    });

    it("adds a plain NPC once the chip's × drops the sheet, until another name is typed", () => {
      const { root, emitted, type, add, chip, fixture } = adding();
      type('Orc');
      (
        root.querySelector('button[aria-label="Drop the library sheet"]') as HTMLButtonElement
      ).click();
      fixture.detectChanges();
      expect(chip()).toBeNull();
      type('Orc ');
      expect(chip()).toBeNull(); // the same name: still dropped
      const removePicture = () => root.querySelector('app-image-selector button.trash');
      expect(removePicture()).not.toBeNull(); // the creature's picture, shown to keep or change
      add();
      expect(emitted).toMatchObject([{ label: 'Orc', sheet: null, size: 2, imageId: 'img-orc' }]); // its look stays
      fixture.detectChanges();
      expect(removePicture()).toBeNull(); // the next NPC has no picture, and none is shown
      type('Or');
      type('Orc');
      expect(chip()).toBe('Sheet: Orc (library)');
    });

    it('keeps the count from 1 to 50', () => {
      const { count, fixture, type, add, emitted } = adding();
      for (const [typed, kept] of [
        ['0', 1],
        ['80', 50],
        ['x', 1],
        ['7.6', 7],
      ] as const) {
        type('Rat'); // a plain NPC's name goes once it is added
        count()!.value = typed;
        count()!.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        add();
        expect(emitted.at(-1)!.count).toBe(kept);
      }
      expect(emitted).toHaveLength(4);
      for (const t of emitted) {
        expect(t.label).toBe('Rat');
      }
    });

    it('says when the library is empty, and how to fill it', () => {
      const { book, root, fixture } = adding([]);
      book()!.click();
      fixture.detectChanges();
      expect(root.querySelector('li.none')?.textContent).toContain(
        'No creatures yet. Right-click an NPC on the map and choose Save to library',
      );
    });

    it('offers the library only to the GM adding NPCs', () => {
      const gm = adding();
      gm.fixture.componentRef.setInput('start', { mode: 'PC' });
      gm.fixture.detectChanges();
      expect(gm.book()).toBeNull();
      expect(gm.count()).toBeNull();
      gm.type('Orc');
      expect(gm.chip()).toBeNull();

      TestBed.resetTestingModule();
      provideBoardActions();
      const player = adding([orc], { isGm: false });
      expect(player.book()).toBeNull();
      expect(player.library.load).not.toHaveBeenCalled();
    });
  });

  it("takes the size and color of a sheet file's look, naming a picture it cannot have", async () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('start', {
      mode: 'IMPORT',
      file: new File(
        ['type: NPC\nname: Troll\nsize: 3\ncolor: "#112233"\npicture: Troll.png\n'],
        'troll.yaml',
      ),
    });
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    const emitted: NewToken[] = [];
    providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Left out: picture Troll.png (not in this file).');
    (
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Add to board',
      ) as HTMLButtonElement
    ).click();
    expect(emitted).toMatchObject([{ label: 'Troll', size: 3, color: '#112233' }]);
  });
});
