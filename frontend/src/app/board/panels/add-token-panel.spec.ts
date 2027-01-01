import { TestBed } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../../core/board.store';
import { CreatureLibrary } from '../../core/creature-library';
import { hasDice } from '../../core/creature-form';
import { CreatureSpread, npcForms, spreadOf } from '../../core/creatures';
import {
  CampaignTableProject,
  Creature,
  ImportableToken,
  NewToken,
  Participant,
  TableForm,
} from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { provideRouter } from '@angular/router';
import { AddTokenPanel, addedText, namesText } from './add-token-panel';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { addingTables, hitPointsWith, projectBodies } from '../../../testing/hit-location-bodies';
import { CampaignCommands } from '../../core/commands/campaign-commands';
import { LibraryBody } from '../../core/library-bodies';
import { HitPoints } from '../../core/models';

const alice: Participant = {
  id: 'alice',
  displayName: 'Alice',
  role: 'PLAYER',
  presence: 'CONNECTED',
};

/**
 * A fake addToken that keeps what it is given and names the NPCs as the board does: after the name typed, or the
 * name each rolled, numbered from 1.
 */
const keepIn =
  (emitted: NewToken[]) =>
  async (t: NewToken): Promise<string[]> => {
    emitted.push(t);
    return Array.from(
      { length: t.count ?? 1 },
      (_, i) => `${t.label || t.rolled?.[i]?.name || 'NPC'} ${i + 1}`,
    );
  };

function setup(isGm: boolean) {
  const fixture = TestBed.createComponent(AddTokenPanel);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('players', [alice]);
  fixture.detectChanges();
  const emitted: NewToken[] = [];
  providedBoardActions().addToken.mockImplementation(keepIn(emitted));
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
    providedBoardActions().addToken.mockImplementation(keepIn(emitted));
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
    providedBoardActions().addToken.mockImplementation(keepIn(emitted));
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

  it('counts the size in hexes on a hex map', () => {
    providedBoardActions().gridShape.set('HEX_FLAT');
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const size = root.querySelector('app-segmented-control[aria-label="Token size"]')!;
    const field = size.closest('.field') as HTMLElement;
    expect(field.textContent).toContain('Size (hexes)');
    expect(field.title).toBe('How many hexes across each token added is');
    expect(size.querySelectorAll<HTMLElement>('.segment')[3].title).toContain('7 hexes');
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
      providedBoardActions().addToken.mockImplementation(keepIn(emitted));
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
    expect(boxes.length).toBe(3); // the whole map, and each
    const copy = [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Copy to this map',
    ) as HTMLButtonElement;
    expect(copy.disabled).toBe(true);

    boxes[2].click();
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
    let canceled = 0;
    const added: NewToken[] = [];
    fixture.componentInstance.canceled.subscribe(() => canceled++);
    providedBoardActions().addToken.mockImplementation(keepIn(added));
    const root = fixture.nativeElement as HTMLElement;
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();
    expect(canceled).toBe(1);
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
    providedBoardActions().addToken.mockImplementation(keepIn(added));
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

  it('says in the NPC form, and only there, that new NPCs start hidden until their eye is clicked', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    const root = fixture.nativeElement as HTMLElement;
    const hint =
      'New NPCs are hidden from the players until you click the crossed-out eye on their row.';

    fixture.componentRef.setInput('start', { mode: 'NPC' });
    fixture.detectChanges();
    expect(root.textContent?.replace(/\s+/g, ' ')).toContain(hint);

    fixture.componentRef.setInput('start', { mode: 'PC' });
    fixture.detectChanges();
    expect(root.textContent?.replace(/\s+/g, ' ')).not.toContain(hint);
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
      providedBoardActions().addToken.mockImplementation(keepIn(emitted));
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
      form: 'stats:\n  STR: 12\n  LUCK: 2\nskills:\n  Axe: 40\nhp:\n  total: 11\n',
      description: 'Smelly',
      size: 2,
      color: '#556b2f',
      imageId: 'img-orc',
      source: null,
    };
    const wolf: Creature = { ...orc, id: 'c2', name: 'Wolf', form: '', size: 1 };
    const ogre: Creature = { ...orc, id: 'c3', name: 'Ogre', form: '', size: 3 };
    const context = {
      stats: [{ id: 's1', name: 'Strength', abbreviation: 'STR' }],
      hitPoints: { enabled: false, totalHpUsed: false, hitLocationsUsed: false, tables: [] },
      fields: [],
    };

    function adding(
      creatures = [orc, wolf, ogre],
      options: {
        recent?: string[];
        isGm?: boolean;
        projects?: CampaignTableProject[];
        /** What the i-th roll of a creature with dice gives, or why it can't be rolled. */
        creatureRolls?: ((i: number) => string) | { problem: string };
        /** What the spread of a creature with dice is, once rolled. */
        spreads?: Record<string, CreatureSpread>;
        /** What the i-th roll of a table project's form gives. */
        rolls?: (form: TableForm, i: number) => string;
        /**
         * The campaign's hit point settings, and the hit location tables of its table projects, which NPCs naming one
         * it lacks bring along.
         */
        tables?: { hitPoints: HitPoints; bodies: LibraryBody[] };
      } = {},
    ) {
      const projects = signal(options.projects ?? []);
      let rolled = 0;
      const creatureRolls = options.creatureRolls;
      const board = signal({
        ...context,
        hitPoints: options.tables?.hitPoints ?? context.hitPoints,
      });
      const addHitLocationTables = addingTables(board as never);
      const bodies = signal(options.tables?.bodies ?? []);
      const library = {
        creatures: signal(creatures),
        recent: signal(options.recent ?? []),
        bodies,
        projectsLoaded: signal(true),
        load: vi.fn(async () => creatures),
        measure: vi.fn(async () => undefined),
        // Against the campaign as it is, as the library works it out.
        spread: (form: string) =>
          hasDice(form)
            ? options.spreads?.[form]
            : spreadOf([form], {
                ...context,
                hitPoints: board().hitPoints,
                bodies: bodies(),
              } as never),
        used: vi.fn(),
        projects,
        forms: computed(() => npcForms(projects())),
        loadProjects: vi.fn(async () => projects()),
        rollForms: vi.fn(async (forms: string[], times: number) =>
          forms.map(() =>
            !creatureRolls
              ? { rolls: null, problem: 'No rolls' }
              : 'problem' in creatureRolls
                ? { rolls: null, problem: creatureRolls.problem }
                : {
                    rolls: Array.from({ length: times }, () => creatureRolls(rolled++)),
                    problem: null,
                  },
          ),
        ),
        rollTable: vi.fn(async (form: TableForm, times: number) =>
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
      const me = signal({ participantId: 'p1', sessionId: 's1' });
      TestBed.overrideProvider(BoardStore, { useValue: { board, isGm: signal(true), me } });
      TestBed.overrideProvider(CampaignCommands, { useValue: { addHitLocationTables } });
      const fixture = TestBed.createComponent(AddTokenPanel);
      fixture.componentRef.setInput('isGm', options.isGm ?? true);
      fixture.componentRef.setInput('players', [alice]);
      fixture.componentRef.setInput('start', { mode: 'NPC' });
      fixture.detectChanges();
      const emitted: NewToken[] = [];
      providedBoardActions().addToken.mockImplementation(keepIn(emitted));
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
        root.querySelector('button[aria-label="Creatures"]') as HTMLButtonElement | null;
      const openBook = () => {
        if (!root.querySelector('[role=listbox]')) {
          book()!.click();
          fixture.detectChanges();
        }
      };
      const chip = () =>
        root.querySelector('.chip')?.textContent?.replace('×', '').trim().replace(/\s+/g, ' ') ??
        null;
      const count = () => root.querySelector('.count input') as HTMLInputElement | null;
      const addButton = () =>
        [...root.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === 'Add to board',
        ) as HTMLButtonElement;
      const add = () => {
        addButton().click();
        fixture.detectChanges();
      };
      const settle = async () => {
        await new Promise((resolve) => setTimeout(resolve));
        fixture.detectChanges();
      };
      const alert = () => root.querySelector('p.problem[role=alert]');
      return {
        fixture,
        root,
        library,
        board,
        me,
        addHitLocationTables,
        emitted,
        name,
        type,
        key,
        options: options_,
        book,
        openBook,
        chip,
        count,
        addButton,
        add,
        settle,
        alert,
      };
    }

    it('reads the library as the GM opens the form for NPCs, rolls those with dice, and offers it from the book', async () => {
      const { root, library, book, options, fixture, settle } = adding([orc, wolf, ogre], {
        recent: ['c2'],
      });
      expect(library.load).toHaveBeenCalled();
      await settle();
      expect(library.measure).toHaveBeenCalledWith([orc.form, '', '']);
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

    it('adds no creature when the campaign was left while it was rolled', async () => {
      const { openBook, root, add, settle, emitted, me, fixture } = adding([orc]);
      await settle();
      openBook();
      root.querySelector<HTMLElement>('li[role=option]')!.click();
      fixture.detectChanges();
      add();
      me.set({ participantId: 'p1', sessionId: 's2' });
      await settle();
      expect(emitted).toEqual([]);

      add(); // in the campaign open now
      await settle();
      expect(emitted).toHaveLength(1);
    });

    it('brings no hit location tables when the campaign was left while it was rolled', async () => {
      const made = adding([{ ...orc, form: 'hp:\n  table: Kentaurer\n' }], {
        tables: {
          hitPoints: hitPointsWith('Humanoid'),
          bodies: projectBodies('Drakar & Demoner', 'Kentaurer'),
        },
      });
      await made.settle();
      made.openBook();
      made.root.querySelector<HTMLElement>('li[role=option]')!.click();
      made.fixture.detectChanges();
      made.add();
      made.me.set({ participantId: 'p1', sessionId: 's2' });
      await made.settle();
      expect(made.addHitLocationTables).not.toHaveBeenCalled();
      expect(made.emitted).toEqual([]);
    });

    it("asks for a small copy of each creature's picture, in the list and on the chip of the one picked", async () => {
      const { root, book, key, fixture, settle } = adding();
      providedBoardActions().imageUrl.mockImplementation(
        ((id: string, size?: number) => `/pictures/${id}?size=${size}`) as never,
      );
      book()!.click();
      fixture.detectChanges();

      const listed = [...root.querySelectorAll('li[role=option] img.picture')].map((img) =>
        img.getAttribute('src'),
      );
      expect(listed.length).toBeGreaterThan(0);
      expect(new Set(listed)).toEqual(new Set(['/pictures/img-orc?size=128']));

      key('ArrowDown');
      key('Enter');
      await settle();
      expect(root.querySelector('.chip img.chip-picture')?.getAttribute('src')).toBe(
        '/pictures/img-orc?size=128',
      );
    });

    it('marks a creature with the arrows and picks it with Enter: its name, look and description', async () => {
      const { root, book, key, name, chip, fixture, library, settle } = adding();
      book()!.click();
      fixture.detectChanges();
      key('ArrowDown');
      key('ArrowDown');
      key('ArrowDown');
      key('ArrowUp');
      expect(root.querySelector('li.active .name')?.textContent?.trim()).toBe('Orc');
      expect(name.getAttribute('aria-activedescendant')).toBe('creature-choices-1');
      key('Enter');
      await settle();

      expect(name.value).toBe('Orc');
      expect(chip()).toBe('Orc');
      expect(root.querySelector('.chip')?.getAttribute('title')).toBe(
        'Every NPC added is the same',
      );
      expect(root.querySelector('[role=listbox]')).toBeNull();
      expect(root.querySelector('.segment.picked')!.textContent!.trim()).toBe('2');
      expect((root.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Smelly');
      expect(root.textContent).toContain(
        'New NPCs are hidden from the players until you click the crossed-out eye on their row.',
      );
      expect(root.textContent).toContain('Left out: LUCK.');
      expect(library.rollForms).not.toHaveBeenCalled(); // no dice: nothing to roll on the server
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

    it("picks a creature whose whole name is typed, also with a range; another name names its NPCs, another creature's switches", () => {
      const { type, chip, count, key, root } = adding();
      type('orc');
      expect(chip()).toBe('Orc');
      type('Orc [2-4]');
      expect(chip()).toBe('Orc');
      expect(count()!.disabled).toBe(true);
      expect(count()!.value).toBe('3');
      expect(count()!.closest('label')!.title).toBe('The range in the name sets how many');
      type('Orc guards');
      expect(chip()).toBe('Orc'); // typing keeps the pick
      expect(count()!.disabled).toBe(false);
      expect(root.querySelector('[role=listbox]')).toBeNull();
      type('wolf');
      expect(chip()).toBe('Wolf');
      key('Escape');
      expect(root.querySelector('[role=listbox]')).toBeNull();
    });

    it("adds the creature's NPCs, each with the sheet of its form, and keeps it picked to add more", async () => {
      const { emitted, type, count, add, library, name, chip, fixture, root, settle } = adding();
      type('Orc');
      count()!.value = '3';
      count()!.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      add();
      await settle();
      add();
      await settle();
      expect(emitted).toEqual([
        expect.objectContaining({
          type: 'NPC',
          label: 'Orc',
          description: 'Smelly',
          sheet: null,
          size: 2,
          color: '#556b2f',
          imageId: 'img-orc',
          count: 3,
        }),
        expect.objectContaining({ label: 'Orc', count: 3 }),
      ]);
      expect(emitted[0].rolled).toHaveLength(3);
      expect(emitted[0].rolled![0]).toMatchObject({
        sheet: { stats: { STR: 12, LUCK: 2 }, skills: { Axe: 40 }, hp: { total: 11 } },
      });
      expect(library.used).toHaveBeenCalledWith('c1');
      expect(name.value).toBe('Orc');
      expect(chip()).toBe('Orc');
      expect(root.querySelector('p.added')?.textContent?.trim()).toBe('Added Orc 1–3 · HP 11.');
    });

    it("adds a plain NPC once the chip's × drops the creature, until another name is typed", async () => {
      const { root, emitted, type, add, chip, fixture, settle } = adding();
      type('Orc');
      (root.querySelector('button[aria-label="Drop the creature"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(chip()).toBeNull();
      type('Orc ');
      expect(chip()).toBeNull(); // the same name: still dropped
      const removePicture = () => root.querySelector('app-image-selector button.trash');
      expect(removePicture()).not.toBeNull(); // the creature's picture, shown to keep or change
      add();
      await settle();
      expect(emitted).toMatchObject([{ label: 'Orc', sheet: null, size: 2, imageId: 'img-orc' }]); // its look stays
      expect(emitted[0].rolled).toBeUndefined();
      expect(removePicture()).toBeNull(); // the next NPC has no picture, and none is shown
      type('Or');
      type('Orc');
      expect(chip()).toBe('Orc');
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
      expect(root.querySelector('li.none')?.textContent?.trim()).toBe(
        'No creatures yet. Make some on Campaign › Creatures, or link a table project there.',
      );
    });

    describe('a creature that rolls', () => {
      const bandit: Creature = {
        ...wolf,
        id: 'c9',
        name: 'Bandit',
        form: 'name: $[namn]\nstats:\n  STR: ${3T6}\nhp:\n  total: ${2T6}\n',
        imageId: 'img-bandit',
      };
      const rolls = (i: number) =>
        `name: Ulf${i}\nstats:\n  STR: ${10 + i}\nhp:\n  total: ${9 + i}\n`;
      const spreads = {
        [bandit.form]: { ...spreadOf([rolls(0), rolls(5)], context as never) },
      };

      it('shows its die and the ranges its rolls gave, and names its NPCs as it rolls them', async () => {
        const made = adding([orc, bandit], { creatureRolls: rolls, spreads });
        made.openBook();
        const option = [...made.root.querySelectorAll('li[role=option]')].find(
          (li) => li.querySelector('.name')?.textContent?.trim() === 'Bandit',
        )!;
        expect(option.querySelector('.rolls')).not.toBeNull();
        expect(option.querySelector('.more')?.textContent).toContain('HP 9–14');
        (option as HTMLElement).click();
        made.fixture.detectChanges();

        expect(made.name.value).toBe(''); // its form rolls the name
        expect(made.name.placeholder).toBe('Ulf0');
        expect(made.chip()).toBe('Bandit');
        expect(made.root.querySelector('.chip')?.getAttribute('title')).toBe(
          'Rolled anew for each NPC added',
        );
        expect(made.library.rollForms).toHaveBeenCalledWith([bandit.form], 1); // the sample
        await made.settle();

        made.count()!.value = '2';
        made.count()!.dispatchEvent(new Event('input'));
        made.add();
        await made.settle();
        expect(made.library.rollForms).toHaveBeenLastCalledWith([bandit.form], 2);
        expect(made.emitted).toMatchObject([
          {
            label: '',
            imageId: 'img-bandit',
            sheet: null,
            rolled: [
              { name: 'Ulf1', sheet: { stats: { STR: 11 }, hp: { total: 10 } } },
              { name: 'Ulf2', sheet: { stats: { STR: 12 }, hp: { total: 11 } } },
            ],
          },
        ]);
        expect(made.root.querySelector('p.added')?.textContent?.trim()).toBe(
          'Added Ulf1 1 and Ulf2 2 · HP 10–11.',
        );
        expect(made.library.used).toHaveBeenCalledWith('c9');
        expect(made.chip()).toBe('Bandit'); // to add more
      });

      it("says why it can't be rolled, with a link to it on the Campaign page, and adds nothing", async () => {
        const made = adding([bandit], {
          creatureRolls: { problem: 'Line 1: No table namn' },
          spreads: { [bandit.form]: { ...spreadOf([''], context as never), problem: 'Line 1' } },
        });
        made.openBook();
        expect(made.root.querySelector('li[role=option]')?.classList).toContain('broken');
        expect(made.root.querySelector('li[role=option] .more')?.textContent).toBe('Problem');
        made.type('Bandit');
        await made.settle();
        expect(made.alert()?.textContent).toContain(
          "Bandit can't be rolled: Line 1: No table namn.",
        );
        expect(made.alert()?.querySelector('a')?.getAttribute('href')).toBe(
          '/campaign?creature=c9',
        );
        expect(made.addButton().disabled).toBe(true);
      });

      it('says when a form without dice is no sheet', async () => {
        const broken: Creature = { ...wolf, form: 'stats: [\n' };
        const made = adding([broken]);
        made.type('Wolf');
        await made.settle();
        expect(made.alert()?.textContent).toContain('Wolf did not make a sheet:');
        expect(made.addButton().disabled).toBe(true);
      });
    });

    describe('forms of the table projects', () => {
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
      const pickForm = (made: ReturnType<typeof adding>, label: string) => {
        made.openBook();
        const option = [...made.root.querySelectorAll<HTMLElement>('li[role=option]')].find((li) =>
          li.title.includes(`from ${label} (`),
        )!;
        option.click();
        made.fixture.detectChanges();
      };

      it("offers the linked projects' NPC forms under the campaign's creatures, never picked by typing their name", () => {
        const { root, library, book, options, type, chip, fixture } = adding([orc], { projects });
        expect(library.loadProjects).toHaveBeenCalled();
        book()!.click();
        fixture.detectChanges();
        expect([...root.querySelectorAll('li.group')].map((g) => g.textContent?.trim())).toEqual([
          'This campaign',
          'Table projects',
        ]);
        expect(options()).toEqual(['Orc', 'bandit', 'Orch']); // by the name the form gives
        // One project, no name given twice: the file and project are left to the hover text.
        expect(
          [...root.querySelectorAll('li[role=option] .more')].slice(1).map((m) => m.textContent),
        ).toEqual(['', '']);
        expect(
          [...root.querySelectorAll<HTMLElement>('li[role=option]')].slice(1).map((li) => li.title),
        ).toEqual([
          'Each Add rolls new NPCs from bandit (Drakar & Demoner)',
          'Each Add rolls new NPCs from orch normal (Drakar & Demoner)',
        ]);

        type('Orch');
        expect(options()).toEqual(['Orch']); // by the name it gives
        expect(chip()).toBeNull();
        expect(library.rollTable).not.toHaveBeenCalled();
      });

      it('names the creature copied from a form beside it', () => {
        const copy: Creature = { ...wolf, id: 'c8', name: 'Orch chief', source: orchForm };
        const made = adding([copy], { projects });
        made.openBook();
        expect(made.root.querySelectorAll('li[role=option] .more')[2]?.textContent).toBe(
          'in campaign as Orch chief',
        );
      });

      it('picks a form: a sample is rolled, the name is for the NPCs, and each Add rolls them anew', async () => {
        const made = adding([orc], { projects, rolls: orch });
        const { root, name, chip, count, library, emitted, fixture } = made;
        made.type('orch'); // no creature's name: the list offers the form
        pickForm(made, 'orch normal');
        expect(name.value).toBe('');
        expect(name.placeholder).toBe('Orch');
        expect(chip()).toBe('orch normal · Drakar & Demoner');
        expect(root.querySelector('.chip')?.getAttribute('title')).toBe(
          'Each Add rolls new NPCs from this form',
        );
        expect(library.rollTable).toHaveBeenCalledWith(orchForm, 1);
        await made.settle();
        expect(root.querySelector('.segment.picked')!.textContent!.trim()).toBe('2'); // its size
        expect(root.textContent).toContain(
          'Left empty, each NPC has the description its form rolls.',
        );

        count()!.value = '3';
        count()!.dispatchEvent(new Event('input'));
        made.add();
        expect(root.textContent).toContain('Rolling...');
        await made.settle();
        expect(library.rollTable).toHaveBeenLastCalledWith(orchForm, 3);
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
        expect(root.querySelector('p.added')?.textContent?.trim()).toBe(
          'Added Orch 1–3 · HP 10–12.',
        );
        expect(chip()).toBe('orch normal · Drakar & Demoner');

        made.type('Guard'); // a name of their own, which picks no creature
        expect(chip()).toBe('orch normal · Drakar & Demoner');
        expect(root.querySelector('[role=listbox]')).toBeNull();
        made.add();
        await made.settle();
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
        await broken.settle();
        expect(broken.alert()?.textContent).toContain('bandit did not make a sheet:');
        expect(broken.alert()?.querySelector('a')?.getAttribute('href')).toBe(
          '/generator/p1?open=bandit.yaml',
        );
        broken.add();
        await broken.settle();
        expect(broken.emitted).toEqual([]);
        expect(broken.alert()).not.toBeNull();
      });

      it('offers every form, however many, telling those that give the same name apart by file and project', () => {
        const many: CampaignTableProject[] = [
          {
            id: 'p1',
            name: 'Drakar & Demoner',
            tables: [],
            forms: [
              ...Array.from({ length: 60 }, (_, i) => ({
                name: `vätte ${i + 1}.yaml`,
                content: 'type: NPC\n',
              })),
              { name: 'orch.yaml', content: 'type: NPC\nname: Orch\n' },
            ],
          },
          {
            id: 'p2',
            name: 'Husregler',
            tables: [],
            forms: [{ name: 'orch normal.yaml', content: 'type: NPC\nname: Orch\n' }],
          },
        ];
        const made = adding([], { projects: many });
        made.openBook();
        expect(made.options()).toHaveLength(62);
        expect(made.options().slice(0, 4)).toEqual(['Orch', 'Orch', 'vätte 1', 'vätte 2']);
        expect(made.options().at(-1)).toBe('vätte 60');
        const more = [...made.root.querySelectorAll('li[role=option] .more')].map(
          (m) => m.textContent,
        );
        expect(more.slice(0, 3)).toEqual([
          'orch · Drakar & Demoner',
          'orch normal · Husregler',
          'Drakar & Demoner',
        ]);
        expect(made.root.querySelector('li.none')?.textContent?.trim()).toBe(
          'None saved in this campaign yet.',
        );
      });

      it('finds forms by their text too, after those found by name, showing the line found', () => {
        const told: CampaignTableProject[] = [
          {
            id: 'p1',
            name: 'Drakar & Demoner',
            tables: [],
            forms: [
              {
                name: 'vätte.yaml',
                content: 'type: NPC\nname: Vätte\ndescription: |\n  **Svartfolk** – s. 54\n',
              },
              { name: 'svartfolk.yaml', content: 'type: NPC\nname: Svartfolk\n' },
            ],
          },
        ];
        const made = adding([orc], { projects: told });
        made.openBook();
        made.type('svartfolk');
        expect(made.options()).toEqual(['Svartfolk', 'Vätte']);
        expect(
          [...made.root.querySelectorAll('li[role=option] .more')].map((m) => m.textContent),
        ).toEqual(['', 'Svartfolk – s. 54']);
        expect(made.root.querySelector('li.none')?.textContent?.trim()).toBe(
          'No creature of the campaign matches that.',
        );
        made.type('dragon'); // a new NPC's name: the list closes
        expect(made.root.querySelector('[role=listbox]')).toBeNull();
        made.openBook();
        expect(made.options()).toEqual([]);
        expect(made.root.querySelector('li.none')?.textContent?.trim()).toBe(
          'Nothing matches that.',
        );
      });

      it('says when the server could not roll a form, without blocking Add', async () => {
        const failing = adding([orc], { projects });
        pickForm(failing, 'orch normal');
        await failing.settle();
        expect(failing.alert()?.textContent).toContain('Could not roll orch normal.');
        expect(failing.addButton().disabled).toBe(false);
        failing.add();
        await failing.settle();
        expect(failing.emitted).toEqual([]);
      });
    });

    it('sums up what an Add rolled, named as the board named the NPCs', () => {
      const npc = (total: number | null) => ({
        name: null,
        sheet: { stats: {}, skills: {}, hp: { total, locations: {} } },
        description: null,
      });
      expect(addedText(['Orch 4', 'Orch 5', 'Orch 6'], [npc(9), npc(14), npc(11)])).toBe(
        'Added Orch 4–6 · HP 9–14.',
      );
      expect(addedText(['Guard 1', 'Guard 2'], [npc(null), npc(null)])).toBe('Added Guard 1–2.');
      expect(namesText(['Orch 4'])).toBe('Orch 4');
      expect(namesText(['Ulf', 'Bo'])).toBe('Ulf and Bo');
      expect(namesText(['Orch 4', 'Orch 6', 'Ulf'])).toBe('Orch 4, Orch 6 and Ulf');
      expect(namesText(['A', 'B', 'C', 'D', 'E'])).toBe('A, B and 3 more');
      expect(namesText([])).toBe('');
      expect(
        addedText(
          ['Kentaur 1', 'Kentaur 2'],
          [npc(20), npc(26)],
          ['with the hit location table Kentaurer (from Drakar & Demoner)'],
        ),
      ).toBe(
        'Added Kentaur 1–2 · HP 20–26 · with the hit location table Kentaurer (from Drakar & Demoner).',
      );
    });

    describe('naming a hit location table the campaign lacks', () => {
      const kentaur: Creature = {
        ...orc,
        id: 'c7',
        name: 'Kentaur',
        form: 'hp:\n  table: Kentaurer\n  total: 20\n',
        imageId: null,
      };
      const dod = projectBodies('Drakar & Demoner', 'Kentaurer');
      const addKentaur = async (hitPoints: HitPoints, bodies: LibraryBody[] = dod) => {
        const made = adding([kentaur], { tables: { hitPoints, bodies } });
        made.type('Kentaur');
        made.add();
        await made.settle();
        await made.settle();
        return made;
      };
      const added = (made: ReturnType<typeof adding>) =>
        made.root.querySelector('p.added')?.textContent?.trim();

      it("copies it from the campaign's table projects before the NPCs are added, and says so", async () => {
        const made = adding([kentaur], {
          tables: { hitPoints: hitPointsWith('Humanoid'), bodies: dod },
        });
        made.type('Kentaur');
        expect(made.root.textContent).not.toContain('Left out'); // it comes along
        made.add();
        await made.settle();
        await made.settle();
        expect(made.addHitLocationTables).toHaveBeenCalledWith([
          expect.objectContaining({ id: null, name: 'Kentaurer' }),
        ]);
        expect(made.addHitLocationTables.mock.invocationCallOrder[0]).toBeLessThan(
          providedBoardActions().addToken.mock.invocationCallOrder[0],
        );
        expect(made.emitted[0].rolled![0].sheet.hp.table).toBe('Kentaurer');
        expect(added(made)).toBe(
          'Added Kentaur 1 · HP 20 · with the hit location table Kentaurer (from Drakar & Demoner).',
        );

        // The campaign has it now: the next ones bring nothing.
        made.add();
        await made.settle();
        await made.settle();
        expect(made.addHitLocationTables).toHaveBeenCalledTimes(1);
        expect(added(made)).toBe('Added Kentaur 1 · HP 20.');
      });

      it('copies it for a form of a table project too', async () => {
        const projects: CampaignTableProject[] = [
          {
            id: 'p1',
            name: 'Drakar & Demoner',
            tables: [],
            forms: [
              {
                name: 'kentaur.yaml',
                content: 'type: NPC\nname: Kentaur\nhp:\n  table: Kentaurer\n  total: 22\n',
              },
            ],
          },
        ];
        const made = adding([], {
          projects,
          rolls: () => 'type: NPC\nname: Kentaur\nhp:\n  table: Kentaurer\n  total: 22\n',
          tables: { hitPoints: hitPointsWith('Humanoid'), bodies: dod },
        });
        made.openBook();
        made.root.querySelector<HTMLElement>('li[role=option]')!.click();
        made.fixture.detectChanges();
        await made.settle();
        made.add();
        await made.settle();
        await made.settle();
        expect(made.addHitLocationTables).toHaveBeenCalledTimes(1);
        expect(added(made)).toBe(
          'Added Kentaur 1 · HP 22 · with the hit location table Kentaurer (from Drakar & Demoner).',
        );
      });

      it('copies nothing when the campaign has it', async () => {
        const made = await addKentaur(hitPointsWith('Humanoid', 'Kentaurer'));
        expect(made.addHitLocationTables).not.toHaveBeenCalled();
        expect(added(made)).toBe('Added Kentaur 1 · HP 20.');
      });

      it('says the NPCs use the first table when the campaign has no room for it', async () => {
        const twelve = Array.from({ length: 12 }, (_, i) => `T${i + 1}`);
        const made = await addKentaur(hitPointsWith(...twelve));
        expect(made.addHitLocationTables).not.toHaveBeenCalled();
        expect(made.emitted).toHaveLength(1);
        expect(added(made)).toBe(
          'Added Kentaur 1 · HP 20 · no room for the hit location table Kentaurer (the campaign has 12), so the first table, T1, is used.',
        );
      });

      it('adds them all the same when it could not be copied, and says why', async () => {
        const made = adding([kentaur], {
          tables: { hitPoints: hitPointsWith('Humanoid'), bodies: dod },
        });
        made.addHitLocationTables.mockRejectedValueOnce(new Error('offline'));
        made.type('Kentaur');
        made.add();
        await made.settle();
        await made.settle();
        expect(made.emitted).toHaveLength(1);
        expect(added(made)).toBe(
          'Added Kentaur 1 · HP 20 · without the hit location table Kentaurer (Could not reach the server).',
        );
      });

      it('leaves it out when no table project has it, and says so before adding', async () => {
        const made = await addKentaur(hitPointsWith('Humanoid'), []);
        expect(made.root.textContent).toContain(
          'Left out: table Kentaurer (no table project of this campaign has it).',
        );
        expect(made.addHitLocationTables).not.toHaveBeenCalled();
        expect(added(made)).toBe('Added Kentaur 1 · HP 20.');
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
    providedBoardActions().addToken.mockImplementation(keepIn(emitted));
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
