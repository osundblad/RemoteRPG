import { TestBed } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../../core/board.store';
import { CreatureLibrary } from '../../core/creature-library';
import { npcForms } from '../../core/creatures';
import {
  CampaignTableProject,
  Creature,
  CreatureForm,
  ImportableToken,
  NewToken,
  Participant,
} from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { provideRouter } from '@angular/router';
import { AddTokenPanel, addedText } from './add-token-panel';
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
      form: null,
    };
    const plain = { stats: {}, skills: {}, hp: { total: null, locations: {} } };
    const wolf: Creature = { ...orc, id: 'c2', name: 'Wolf', sheet: plain, size: 1 };
    const ogre: Creature = { ...orc, id: 'c3', name: 'Ogre', sheet: plain, size: 3 };

    function adding(
      creatures = [orc, wolf, ogre],
      options: {
        recent?: string[];
        isGm?: boolean;
        projects?: CampaignTableProject[];
        rolls?: (form: CreatureForm, i: number) => string;
      } = {},
    ) {
      const projects = signal(options.projects ?? []);
      let rolled = 0;
      const library = {
        creatures: signal(creatures),
        recent: signal(options.recent ?? []),
        load: vi.fn(async () => creatures),
        used: vi.fn(),
        projects,
        forms: computed(() => npcForms(projects())),
        loadProjects: vi.fn(async () => projects()),
        roll: vi.fn(async (form: CreatureForm, times: number) =>
          Array.from({ length: times }, () => {
            if (!options.rolls) {
              throw new Error('No rolls');
            }
            return options.rolls(form, rolled++);
          }),
        ),
      };
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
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

    describe('forms rolled each time', () => {
      const orchForm = { projectId: 'p1', name: 'orch normal.yaml' };
      const projects: CampaignTableProject[] = [
        {
          id: 'p1',
          name: 'Drakar & Demoner',
          tables: [],
          forms: [
            { name: 'orch normal.yaml', content: 'type: NPC\nname: Orch\n' },
            { name: 'bandit.yaml', content: 'type: NPC\nname: ${$[namn]}\n' },
          ],
        },
      ];
      /** A sheet as the form fills it in: the i-th roll has STR 10 + i and 9 + i HP. */
      const orch = (_: unknown, i: number) =>
        `type: NPC\nname: Orch\nsize: 2\nstats:\n  STR: ${10 + i}\nhp:\n  total: ${9 + i}\n`;
      const settle = async (fixture: { detectChanges(): void }) => {
        await new Promise((resolve) => setTimeout(resolve));
        fixture.detectChanges();
      };
      const pickForm = (made: ReturnType<typeof adding>, label: string) => {
        if (!made.root.querySelector('[role=listbox]')) {
          made.book()!.click();
          made.fixture.detectChanges();
        }
        const option = [...made.root.querySelectorAll<HTMLElement>('li[role=option]')].find((li) =>
          li.querySelector('.name')?.textContent?.trim().startsWith(label),
        )!;
        option.click();
        made.fixture.detectChanges();
      };

      it("offers the linked projects' NPC forms under the creatures, never picked by typing their name", () => {
        const { root, library, book, options, type, chip, fixture } = adding([orc], { projects });
        expect(library.loadProjects).toHaveBeenCalled();
        book()!.click();
        fixture.detectChanges();
        expect([...root.querySelectorAll('li.group')].map((g) => g.textContent?.trim())).toEqual([
          'Library',
          'Rolled each time',
        ]);
        expect(options()).toEqual(['Orc', 'orch normal', 'bandit']);
        expect(
          [...root.querySelectorAll('li[role=option] .more')].slice(1).map((m) => m.textContent),
        ).toEqual(['→ Orch · Drakar & Demoner', 'Drakar & Demoner']);

        type('Orch');
        expect(options()).toEqual(['orch normal']); // by the name it gives
        expect(chip()).toBeNull();
        expect(library.roll).not.toHaveBeenCalled();
      });

      it('leaves out a form a creature of the library rolls, which adds it instead', async () => {
        const chief: Creature = {
          ...wolf,
          id: 'c9',
          name: 'Orch',
          form: orchForm,
          imageId: 'img-orch',
        };
        const made = adding([chief], { projects, rolls: orch });
        made.book()!.click();
        made.fixture.detectChanges();
        expect(made.options()).toEqual(['Orch', 'bandit']);

        made.type('Orch');
        expect(made.chip()).toBe('Sheet: Orch (library, rolled each time)');
        expect(made.library.roll).toHaveBeenCalledWith(orchForm, 1); // the sample
        await settle(made.fixture);
        made.add();
        await settle(made.fixture);
        expect(made.library.roll).toHaveBeenLastCalledWith(orchForm, 1);
        expect(made.emitted).toMatchObject([
          {
            label: 'Orch',
            imageId: 'img-orch',
            sheet: null,
            rolled: [{ name: 'Orch', sheet: { stats: { STR: 11 }, hp: { total: 10 } } }],
          },
        ]);
        expect(made.library.used).toHaveBeenCalledWith('c9');
        expect(made.chip()).toBe('Sheet: Orch (library, rolled each time)'); // to add more
      });

      it('picks a form: a sample is rolled, the name is for the NPCs, and each Add rolls them anew', async () => {
        const made = adding([orc], { projects, rolls: orch });
        const { root, name, chip, count, library, emitted, fixture } = made;
        made.type('orch'); // no creature's name: the list offers the form
        pickForm(made, 'orch normal');
        expect(name.value).toBe('');
        expect(name.placeholder).toBe('Orch');
        expect(chip()).toBe('Rolled each time: orch normal (Drakar & Demoner)');
        expect(root.querySelector('.chip')?.getAttribute('title')).toBe(
          'Each Add rolls new NPCs from this form',
        );
        expect(library.roll).toHaveBeenCalledWith(orchForm, 1);
        await settle(fixture);
        expect(root.querySelector('.segment.picked')!.textContent!.trim()).toBe('2'); // its size
        expect(root.textContent).toContain(
          'Left empty, each NPC has the description its form rolls.',
        );

        count()!.value = '3';
        count()!.dispatchEvent(new Event('input'));
        made.add();
        expect(root.textContent).toContain('Rolling...');
        await settle(fixture);
        expect(library.roll).toHaveBeenLastCalledWith(orchForm, 3);
        expect(emitted).toMatchObject([
          {
            type: 'NPC',
            label: '',
            count: 3,
            size: 2,
            rolled: [
              { name: 'Orch', sheet: { stats: { STR: 11 } } },
              { name: 'Orch', sheet: { stats: { STR: 12 } } },
              { name: 'Orch', sheet: { stats: { STR: 13 } } },
            ],
          },
        ]);
        expect(root.querySelector('p[role=status]')?.textContent?.trim()).toBe(
          'Added Orch ×3, rolled from orch normal · HP 10–12.',
        );
        expect(chip()).toBe('Rolled each time: orch normal (Drakar & Demoner)');

        made.type('Guard'); // a name of their own, which picks no creature
        expect(chip()).toBe('Rolled each time: orch normal (Drakar & Demoner)');
        expect(root.querySelector('[role=listbox]')).toBeNull();
        made.add();
        await settle(fixture);
        expect(emitted[1]).toMatchObject({ label: 'Guard', count: 3 });
        expect(emitted[1].rolled).toHaveLength(3);

        (root.querySelector('button[aria-label="Drop the form"]') as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(chip()).toBeNull();
        made.add();
        expect(emitted[2]).toMatchObject({ label: 'Guard', sheet: null });
        expect(emitted[2].rolled).toBeUndefined();
      });

      it('says what is wrong with a form, with a link to it in Tables, and adds nothing', async () => {
        const broken = adding([orc], { projects, rolls: () => '- a list' });
        pickForm(broken, 'bandit');
        await settle(broken.fixture);
        const alert = () => broken.root.querySelector('p.problem[role=alert]');
        expect(alert()?.textContent).toContain('bandit did not make a sheet: The file must list');
        expect(alert()?.querySelector('a')?.getAttribute('href')).toBe('/generator/p1');
        broken.add();
        await settle(broken.fixture);
        expect(broken.emitted).toEqual([]);
        expect(alert()).not.toBeNull();
      });

      it('says when the server could not roll a form', async () => {
        const failing = adding([orc], { projects });
        pickForm(failing, 'orch normal');
        await settle(failing.fixture);
        expect(failing.root.querySelector('p.problem[role=alert]')?.textContent).toContain(
          'Could not roll the form.',
        );
        failing.add();
        await settle(failing.fixture);
        expect(failing.emitted).toEqual([]);
      });

      it('sums up what an Add rolled', () => {
        const npc = (name: string | null, total: number | null) => ({
          name,
          sheet: { stats: {}, skills: {}, hp: { total, locations: {} } },
          description: null,
        });
        expect(addedText('', [npc('Orch', 9)], 'orch normal')).toBe(
          'Added Orch, rolled from orch normal · HP 9.',
        );
        expect(addedText('', [npc('Ulf', 9), npc('Bo', 9)], 'bandit')).toBe(
          'Added 2 NPCs, rolled from bandit · HP 9.',
        );
        expect(addedText('Guard', [npc(null, null), npc(null, null)], 'bandit')).toBe(
          'Added Guard ×2, rolled from bandit.',
        );
      });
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
