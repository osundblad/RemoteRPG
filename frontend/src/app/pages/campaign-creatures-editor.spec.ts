import { PICTURE_SHRINKER } from '../uploads/picture-uploads.service';
import dragonbaneSettings from '../../../../src/test/resources/data/Drakar & Demoner/campaign settings.yaml' with {
  loader: 'text',
};
import { HttpErrorResponse } from '@angular/common/http';
import { computed, signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { provideBoardStore } from '../../testing/board-store';
import { addingTables, bodyForm, hitPointsWith } from '../../testing/hit-location-bodies';
import { campaignSettingsFromYaml } from '../core/campaign-settings-yaml';
import { FORMULA_LOCK, hasDice } from '../core/creature-form';
import { CreatureLibrary } from '../core/creature-library';
import { CreatureSpread, npcForms, spreadOf } from '../core/creatures';
import { libraryBodies } from '../core/library-bodies';
import { readZipBytes } from '../core/zip-reader';
import {
  CampaignStat,
  CampaignTableProject,
  Creature,
  CreatureChanges,
  HitPoints,
  TableForm,
} from '../core/models';
import { SettingsService } from '../core/settings.service';
import { zip } from '../objects/zip-writer';
import { STATE_ICONS } from '../ui/icons';
import { NoticeService } from '../ui/notices';
import { CampaignCreaturesEditor } from './campaign-creatures-editor';
import { bundledBodies, DRAGONBANE_CREATURES, playsSystem } from './creatures/bundled-creatures';

const stats: CampaignStat[] = [{ id: 's1', name: 'Strength', abbreviation: 'STR' }];
const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: false,
  tables: [],
  locationsReduceTotal: false,
};
const orc: Creature = {
  id: 'c1',
  name: 'Orc',
  form: 'stats:\n  STR: 12\n  LUCK: 1\nskills:\n  Axe: 40\nhp:\n  total: 11\n',
  description: 'Smelly',
  size: 2,
  color: '#556b2f',
  imageId: 'img-orc',
  source: null,
};
const wolf: Creature = {
  id: 'c2',
  name: 'Wolf',
  form: '',
  description: null,
  size: 1,
  color: '#777777',
  imageId: null,
  source: null,
};
const utf8 = new TextEncoder();

/** The newest notice, kind and words. */
function told(): string | undefined {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`)
    .at(-1);
}

describe('CampaignCreaturesEditor', () => {
  afterEach(() => vi.restoreAllMocks());

  async function create(
    creatures: Creature[] = [orc, wolf],
    campaignStats = stats,
    loadError: unknown = null,
    campaignHitPoints = hitPoints,
    tables: {
      projects?: CampaignTableProject[];
      /** What a table project's form rolls. */
      rolls?: (form: TableForm) => string;
      /** What a creature's form with dice rolls, or why it can't be rolled. */
      creatureRolls?: ((form: string) => string) | { problem: string };
      /** The spreads of creatures with dice, once rolled. */
      spreads?: Record<string, CreatureSpread>;
      /** The page's address, as + NPC's Edit on Campaign page link opens it. */
      url?: string;
    } = {},
  ) {
    const stored = signal(creatures);
    const projects = signal(tables.projects ?? []);
    const board = signal({
      sessionName: 'Dragons',
      stats: campaignStats,
      skills: [],
      hitPoints: campaignHitPoints,
      fields: [],
      gear: [],
      settings: {},
      tablesProjectIds: (tables.projects ?? []).map((p) => p.id),
    });
    // As the library has them: the linked projects', then those of the bundled creatures of the system played.
    const bodies = computed(() => [
      ...libraryBodies(projects()),
      ...(playsSystem(DRAGONBANE_CREATURES, campaignStats)
        ? bundledBodies(DRAGONBANE_CREATURES)
        : []),
    ]);
    const context = computed(() => ({
      stats: campaignStats,
      hitPoints: board().hitPoints,
      fields: [],
      bodies: bodies(),
    }));
    const creatureRolls = tables.creatureRolls;
    let nextId = 0;
    const library = {
      creatures: stored,
      projects,
      projectsLoaded: signal(true),
      bodies,
      forms: computed(() => npcForms(projects())),
      loadProjects: vi.fn(async () => projects()),
      spread: (form: string) =>
        hasDice(form) ? tables.spreads?.[form] : spreadOf([form], context()),
      measure: vi.fn(async () => undefined),
      rollForms: vi.fn(async (forms: string[], times: number) =>
        forms.map((form) =>
          !creatureRolls
            ? { rolls: null, problem: 'No rolls' }
            : 'problem' in creatureRolls
              ? { rolls: null, problem: creatureRolls.problem }
              : { rolls: Array.from({ length: times }, () => creatureRolls(form)), problem: null },
        ),
      ),
      rollTable: vi.fn(async (form: TableForm, times: number) =>
        Array.from({ length: times }, () => {
          if (!tables.rolls) {
            throw new Error('No rolls');
          }
          return tables.rolls(form);
        }),
      ),
      load: vi.fn(async () => {
        if (loadError) {
          throw loadError;
        }
        return stored();
      }),
      // As the server: the changes applied, the library sorted by name.
      save: vi.fn(async ({ saved, removed }: CreatureChanges) => {
        let next = stored().filter((c) => !removed.includes(c.id!));
        for (const c of saved) {
          next = c.id
            ? next.map((n) => (n.id === c.id ? c : n))
            : [...next, { ...c, id: `n${nextId++}` }];
        }
        next.sort((a, b) => a.name.localeCompare(b.name));
        stored.set(next);
        return next;
      }),
    };
    const uploadImage = vi.fn(async (file: File) => `img-${file.name}`);
    const shrink = vi.fn(async (): Promise<File | null> => null);
    const addHitLocationTables = addingTables(board);
    const me = signal({ sessionId: 's1' });
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          board,
          me,
          requireSessionId: () => me().sessionId,
          isGm: signal(true),
          addHitLocationTables,
          imageUrl: (id: string) => `/images/${id}`,
          uploadImage,
          listTokenImages: vi.fn(async () => []),
        }),
        { provide: CreatureLibrary, useValue: library },
        { provide: PICTURE_SHRINKER, useValue: shrink },
        provideRouter([]),
      ],
    });
    if (tables.url) {
      await TestBed.inject(Router).navigateByUrl(tables.url);
    }
    const fixture = TestBed.createComponent(CampaignCreaturesEditor);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await settle();
    const button = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      );
    const type = (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const names = () =>
      [...root.querySelectorAll('ul[aria-label=Creatures] > li:not(.none) .name')].map((n) =>
        n.textContent?.trim(),
      );
    const row = (name: string) =>
      [...root.querySelectorAll<HTMLElement>('ul[aria-label=Creatures] > li')].find(
        (li) => li.querySelector('.name')?.textContent?.trim() === name,
      )!;
    const open = async (name: string) => {
      row(name).querySelector<HTMLButtonElement>('button.summary')!.click();
      await settle();
    };
    const field = (label: string) =>
      [...root.querySelectorAll<HTMLLabelElement>('.details label.field')]
        .find((l) => l.textContent?.trim().startsWith(label))!
        .querySelector('input, textarea') as HTMLInputElement;
    const upload = async (files: File[]) => {
      const input = [...root.querySelectorAll<HTMLInputElement>('input[type=file]')].find(
        (i) => i.previousElementSibling?.textContent?.trim() === 'Upload creatures',
      )!;
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
      for (let i = 0; i < 20 && !told(); i++) {
        await settle();
      }
    };
    const problem = () => root.querySelector('app-save-bar')?.textContent ?? '';
    /** The open creature's form, as its text editor has it. */
    const formText = () =>
      root.querySelector<HTMLTextAreaElement>('.details app-form-text-editor textarea')!;
    return {
      formText,
      fixture,
      root,
      library,
      board,
      addHitLocationTables,
      uploadImage,
      shrink,
      settle,
      button,
      type,
      names,
      row,
      open,
      field,
      upload,
      problem,
    };
  }

  it('lists the creatures with their picture and summary, marking one the campaign cannot fully use', async () => {
    const { names, row, library } = await create();
    expect(library.load).toHaveBeenCalled();
    expect(library.measure).toHaveBeenCalledWith([orc.form, '']);
    expect(names()).toEqual(['Orc', 'Wolf']);
    expect(row('Orc').querySelector('img')?.getAttribute('src')).toBe('/images/img-orc');
    expect(row('Orc').querySelector('.more')?.textContent?.trim()).toBe('2×2 · HP 11 · 1 skill');
    expect(row('Orc').querySelector('.badge')).toBeNull(); // no dice
    const mark = row('Orc').querySelector<HTMLElement>('.mark');
    expect(mark?.textContent?.trim()).toBe("Doesn't fit");
    expect(mark?.title).toBe('Left out: LUCK (not in this campaign)');
    expect(row('Wolf').querySelector('.mark')).toBeNull();
    expect(row('Wolf').querySelector('.more')?.textContent?.trim()).toBe('No sheet values');
    expect(row('Wolf').querySelector<HTMLElement>('span.picture')?.style.background).toBe(
      'rgb(119, 119, 119)',
    );
  });

  it('marks a creature that rolls with a die and the ranges its rolls gave, or its problem', async () => {
    const dice = 'hp:\n  total: ${2T6}\n';
    const broken = '$[nope]';
    const spreads = {
      [dice]: spreadOf(['hp:\n  total: 4\n', 'hp:\n  total: 9\n'], {
        stats,
        hitPoints,
        fields: [],
      }),
      [broken]: {
        ...spreadOf([''], { stats, hitPoints, fields: [] }),
        problem: 'Line 1: No table nope',
      },
    };
    const { row } = await create(
      [
        { ...wolf, id: 'c3', name: 'Bandit', form: dice },
        { ...wolf, id: 'c4', name: 'Ghost', form: broken },
      ],
      stats,
      null,
      hitPoints,
      { spreads },
    );
    expect(row('Bandit').querySelector('.badge')).not.toBeNull();
    expect(row('Bandit').querySelector('.more')?.textContent?.trim()).toBe('HP 4–9');
    const problem = row('Ghost').querySelector<HTMLElement>('.problem-mark');
    expect(problem?.textContent?.trim()).toBe('Problem');
    expect(problem?.title).toBe('Line 1: No table nope');
    expect(row('Ghost').querySelector('.more')?.textContent?.trim()).toBe('rolled each time');
  });

  it('shows only the creatures and forms whose name, or else form, has the text searched for', async () => {
    const { root, names, type } = await create([orc, wolf], stats, null, hitPoints, {
      projects: [
        {
          id: 'p1',
          name: 'Bestiary',
          tables: [],
          forms: [{ name: 'wolf pack.yaml', content: 'type: NPC\nname: Wolf\n' }],
        },
      ],
    });
    const search = root.querySelector('input[type=search]') as HTMLInputElement;
    type(search, 'WO');
    expect(names()).toEqual(['Wolf']);
    expect(root.querySelectorAll('ul[aria-label="Forms of the table projects"] > li')).toHaveLength(
      1,
    );
    expect(root.querySelector('.found')).toBeNull();
    type(search, 'axe');
    expect(names()).toEqual(['Orc']);
    expect(root.querySelector('.found')?.textContent).toBe('Axe: 40');
    type(search, 'label:troll');
    expect(names()).toEqual([]);
    type(search, 'dragon');
    expect(root.querySelector('li.none')?.textContent?.trim()).toBe('No creature matches that.');
    expect(root.querySelector('ul[aria-label="Forms of the table projects"]')).toBeNull();
  });

  it('says what a creature is in an empty library, and why it could not be read', async () => {
    const empty = await create([]);
    expect(empty.root.querySelector('li.none')?.textContent?.trim()).toBe(
      'No creatures yet. A creature is an NPC you add again and again, with fixed or rolled values.',
    );
    expect(empty.root.querySelector('[role=alert]')).toBeNull();
    TestBed.resetTestingModule();

    const { root } = await create(
      [],
      stats,
      new HttpErrorResponse({ status: 403, error: { message: 'Only the GM sees the library' } }),
    );
    expect(root.querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Only the GM sees the library',
    );
  });

  it('opens a creature to change its look, description and form, beside what it makes; Save sends only what changed', async () => {
    const { root, open, field, type, button, settle, library, row, formText } = await create();
    // A chevron and the title say the row opens.
    const summary = row('Orc').querySelector('button.summary')!;
    expect(summary.querySelector('app-icon.chevron')).not.toBeNull();
    expect(summary.getAttribute('title')).toBe('Open to edit');
    expect(summary.getAttribute('aria-expanded')).toBe('false');
    await open('Orc');
    expect(summary.getAttribute('title')).toBe('Close');
    expect(summary.getAttribute('aria-expanded')).toBe('true');
    expect(formText().value).toBe(orc.form);
    expect(row('Orc').querySelector('.sample app-character-sheet-panel')?.textContent).toContain(
      'Axe',
    );
    expect(library.rollForms).not.toHaveBeenCalled(); // no dice: read as it is
    expect(root.textContent).toContain('Left out: LUCK (not in this campaign).');
    expect(root.textContent).toContain(
      'Shown to the players once the NPC is revealed. Left empty, each NPC has the description its form rolls.',
    );

    type(field('Name'), 'Orc chief');
    type(field('Description'), 'Very smelly');
    type(formText(), 'stats:\n  STR: 14\n');
    root
      .querySelector<HTMLInputElement>(
        'app-segmented-control[label="Creature size"] .segment:nth-child(4) input',
      )
      ?.dispatchEvent(new Event('change'));
    await settle();
    button('Save')!.click();
    await settle();

    expect(library.save).toHaveBeenCalledTimes(1);
    const changes = library.save.mock.calls[0][0];
    expect(changes.removed).toEqual([]);
    expect(changes.saved).toEqual([
      {
        ...orc,
        name: 'Orc chief',
        size: 3,
        description: 'Very smelly',
        form: 'stats:\n  STR: 14\n',
      },
    ]);
    expect(library.measure).toHaveBeenLastCalledWith(['stats:\n  STR: 14\n', '']);
  });

  it('rolls a sample of a creature with dice, again with Ctrl+Enter in its form, and says why it cannot', async () => {
    let n = 0;
    const bandit: Creature = { ...wolf, id: 'c3', name: 'Bandit', form: 'hp:\n  total: ${2T6}\n' };
    const { root, open, library, settle, formText, row } = await create(
      [bandit],
      stats,
      null,
      hitPoints,
      { creatureRolls: () => `hp:\n  total: ${++n}\n` },
    );
    await open('Bandit');
    expect(library.rollForms).toHaveBeenCalledWith([bandit.form], 1);
    expect(row('Bandit').querySelector('.sample')?.textContent).toContain('Roll again');
    formText().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
    await settle();
    expect(library.rollForms).toHaveBeenCalledTimes(2);
    TestBed.resetTestingModule();

    const broken = await create([bandit], stats, null, hitPoints, {
      creatureRolls: { problem: 'Line 2: No table namn' },
    });
    await broken.open('Bandit');
    expect(broken.root.querySelector('.sample [role=alert]')?.textContent?.trim()).toBe(
      'Line 2: No table namn',
    );
    expect(root).toBeTruthy();
  });

  it('refuses a name that is missing, ends in a number or is taken, as the server does', async () => {
    const { open, field, type, problem, button } = await create();
    await open('Orc');
    type(field('Name'), ' ');
    expect(problem()).toContain('Every creature needs a name.');
    type(field('Name'), 'Orc 2');
    expect(problem()).toContain("Orc 2: a creature's name can't end in a number");
    type(field('Name'), 'WOLF');
    expect(problem()).toContain('There are two creatures called Wolf.');
    expect(button('Save')!.disabled).toBe(true);
  });

  it('ticks creatures to delete them, Select all ticking those shown; Revert brings them back', async () => {
    const { root, names, button, settle, library, type } = await create();
    expect(button('Delete')!.disabled).toBe(true);
    const selectAll = root.querySelector<HTMLInputElement>('.select-all input')!;
    selectAll.click();
    await settle();
    expect(
      [...root.querySelectorAll<HTMLInputElement>('.row input[type=checkbox]')].map(
        (c) => c.checked,
      ),
    ).toEqual([true, true]);
    selectAll.click();
    await settle();
    root.querySelector<HTMLInputElement>('.row input[type=checkbox]')!.click();
    await settle();
    expect(selectAll.indeterminate).toBe(true);

    button('Delete')!.click();
    await settle();
    expect(names()).toEqual(['Wolf']);
    button('Revert')!.click();
    await settle();
    expect(names()).toEqual(['Orc', 'Wolf']);

    // Only those shown are ticked and deleted.
    type(root.querySelector('input[type=search]') as HTMLInputElement, 'wolf');
    root.querySelector<HTMLInputElement>('.select-all input')!.click();
    await settle();
    button('Delete')!.click();
    await settle();
    type(root.querySelector('input[type=search]') as HTMLInputElement, '');
    expect(names()).toEqual(['Orc']);
    button('Save')!.click();
    await settle();
    expect(library.save).toHaveBeenCalledWith({ saved: [], removed: ['c2'] });
  });

  it('makes a new creature in Edit sheet, whose cells take numbers or dice', async () => {
    const { root, button, settle, field, type, library, formText } = await create([]);
    button('New creature')!.click();
    await settle();
    // Edit sheet opens at once, with the campaign's stats and HP to fill in.
    expect(root.querySelector('app-modal h2')?.textContent).toBe('Edit the new creature');
    const strength = root.querySelector(
      'app-modal input[aria-label="Strength"]',
    ) as HTMLInputElement;
    expect(strength.type).toBe('text');
    type(strength, '3T6');
    type(
      root.querySelector('app-modal input[aria-label="Max HP of Total HP"]') as HTMLInputElement,
      '4',
    );
    button('Done')!.click();
    await settle();
    expect(root.querySelector('app-modal')).toBeNull();
    expect(formText().value).toContain('STR: ${3T6}');
    expect(formText().value).toContain('total: 4');
    type(field('Name'), 'Bat');

    button('Save')!.click();
    await settle();
    expect(library.save.mock.calls[0][0].saved).toEqual([
      {
        id: null,
        name: 'Bat',
        form: expect.stringContaining('STR: ${3T6}'),
        description: null,
        size: 1,
        color: TestBed.inject(SettingsService).tokenPaletteColors()[0],
        imageId: null,
        source: null,
      },
    ]);
  });

  it('grays the cells whose value is a formula in Edit sheet, and keeps what the campaign does not track', async () => {
    const untracked = { ...hitPoints, enabled: false, totalHpUsed: false };
    const formula: Creature = {
      ...orc,
      form: 'stats:\n  STR: ${str=3T6}\nskills:\n  Axe: ${$str*3}\nhp:\n  total: 11\n',
    };
    const { root, button, settle, open, type, formText } = await create(
      [formula],
      stats,
      null,
      untracked,
    );
    await open('Orc');
    button('Edit sheet')!.click();
    await settle();
    const axe = [...root.querySelectorAll<HTMLInputElement>('app-modal input.value-field')].find(
      (i) => i.value.includes('$str'),
    );
    expect(axe?.readOnly).toBe(true);
    expect(axe?.title).toContain(FORMULA_LOCK);
    type(root.querySelector('app-modal input[aria-label="Strength"]') as HTMLInputElement, '13');
    button('Done')!.click();
    await settle();
    // The roll is kept for the formula below it.
    expect(formText().value).toBe(
      'stats:\n  STR: ${str=13}\nskills:\n  Axe: ${$str*3}\nhp:\n  total: 11\n',
    );
  });

  it('opens the creature the page was opened for', async () => {
    const { root, row } = await create([orc, wolf], stats, null, hitPoints, {
      url: '/?creature=c2',
    });
    expect(row('Wolf').classList).toContain('open');
    expect(root.querySelectorAll('li.open')).toHaveLength(1);
  });

  it('uploads sheet files and archives: a name the list has is replaced keeping its id, pictures going up too', async () => {
    const { upload, uploadImage, button, settle, library, names } = await create();
    const archive = zip([
      { path: 'Orc.yaml', data: utf8.encode('name: Orc\npicture: Orc.png\nstats:\n  STR: 15\n') },
      { path: 'Orc.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    ]);
    await upload([
      new File([archive.slice().buffer as ArrayBuffer], 'beasts.zip'),
      new File(['name: Rat 4\nsize: 0.5\nmagic: yes\n'], 'rat.yaml'),
    ]);
    expect(told()).toBe('info: 1 added and 1 replaced from beasts.zip, rat.yaml; Save keeps them.');
    expect(uploadImage).toHaveBeenCalledTimes(1);
    expect((uploadImage.mock.calls[0][0] as File).name).toBe('Orc.png');
    expect(names()).toEqual(['Orc', 'Rat', 'Wolf']);

    button('Save')!.click();
    await settle();
    const { saved } = library.save.mock.calls[0][0];
    // The file has no size, as a sheet file of 1 square has none: the 2-square Orc becomes 1.
    expect(saved.map((c: Creature) => [c.id, c.name, c.size, c.imageId, c.form])).toEqual([
      ['c1', 'Orc', 1, 'img-Orc.png', 'stats:\n  STR: 15\n'],
      [null, 'Rat', 0.5, null, 'magic: yes\n'],
    ]);
  });

  it('makes the pictures of an upload smaller, saying how many in the notice of the upload', async () => {
    const { upload, uploadImage, shrink } = await create();
    shrink.mockResolvedValueOnce(new File(['x'], 'Bat.webp'));
    const archive = zip([
      { path: 'Bat.yaml', data: utf8.encode('name: Bat\npicture: Bat.png\n') },
      { path: 'Bat.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    ]);
    await upload([new File([archive.slice().buffer as ArrayBuffer], 'bats.zip')]);
    expect((uploadImage.mock.calls[0][0] as File).name).toBe('Bat.webp');
    expect(told()).toBe(
      'info: 1 added and 0 replaced from bats.zip; Save keeps them. 1 picture was made smaller.',
    );
  });

  it('uploads no more pictures of an upload once the campaign is left', async () => {
    const { upload, uploadImage } = await create();
    const me = TestBed.inject(BoardStore).me as unknown as WritableSignal<{ sessionId: string }>;
    uploadImage.mockImplementationOnce(async () => {
      me.set({ sessionId: 's2' });
      return 'img-late';
    });
    const picture = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const archive = zip([
      { path: 'Bat.yaml', data: utf8.encode('name: Bat\npicture: Bat.png\n') },
      { path: 'Bat.png', data: picture },
      { path: 'Rat.yaml', data: utf8.encode('name: Rat\npicture: Rat.png\n') },
      { path: 'Rat.png', data: picture },
    ]);
    await upload([new File([archive.slice().buffer as ArrayBuffer], 'pets.zip')]);
    expect(uploadImage).toHaveBeenCalledTimes(1);
    expect(told()).toBe(
      'warning: No creatures were added: the campaign they are for is no longer open.',
    );
  });

  it('uploads none of it when the campaign was left while the files were read', async () => {
    const { fixture, uploadImage, names } = await create();
    const before = names();
    const me = TestBed.inject(BoardStore).me as unknown as WritableSignal<{ sessionId: string }>;
    const archive = zip([
      { path: 'Bat.yaml', data: utf8.encode('name: Bat\npicture: Bat.png\n') },
      { path: 'Bat.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    ]);
    const file = new File([archive.slice().buffer as ArrayBuffer], 'bats.zip');
    const uploading = fixture.componentInstance['upload']([file]);
    me.set({ sessionId: 's2' });
    await uploading;
    fixture.detectChanges();
    expect(uploadImage).not.toHaveBeenCalled();
    expect(names()).toEqual(before);
  });

  it('leaves the picture taken from a creature while another was uploaded', async () => {
    const { fixture, uploadImage } = await create();
    const editor = fixture.componentInstance;
    const wolf = () => editor['draft']().find((r) => r.creature.name === 'Wolf')!;
    let uploaded!: (id: string) => void;
    uploadImage.mockReturnValueOnce(new Promise((resolve) => (uploaded = resolve)));
    const uploading = editor['uploadPicture'](wolf().key, new File(['x'], 'late.png'));
    await vi.waitFor(() => expect(uploadImage).toHaveBeenCalled());
    editor['setPicture'](wolf().key, null);
    uploaded('late');
    await uploading;
    expect(wolf().creature.imageId).toBeNull();
  });

  it('gives a creature its original picture when asked', async () => {
    const { fixture, open, uploadImage, shrink, settle, button, library } = await create();
    await open('Wolf');
    shrink.mockResolvedValueOnce(new File(['x'], 'wolf.webp'));
    const key = fixture.componentInstance['draft']().find((r) => r.creature.name === 'Wolf')!.key;
    await fixture.componentInstance['uploadPicture'](key, new File(['xxx'], 'wolf.png'));
    const notices = TestBed.inject(NoticeService);
    notices.act(notices.notices()[0].id);
    await settle();
    expect(uploadImage).toHaveBeenCalledTimes(2);
    button('Save')!.click();
    await settle();
    const { saved } = library.save.mock.calls[0][0];
    expect(saved.find((c: Creature) => c.name === 'Wolf')?.imageId).toBe('img-wolf.png');
  });

  it('keeps what the GM changes while the pictures of an upload go up', async () => {
    const { root, upload, uploadImage, button, settle, names } = await create();
    let finish!: (id: string) => void;
    uploadImage.mockImplementationOnce(() => new Promise<string>((resolve) => (finish = resolve)));
    const archive = zip([
      { path: 'Bat.yaml', data: utf8.encode('name: Bat\npicture: Bat.png\n') },
      { path: 'Bat.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    ]);
    await upload([new File([archive.slice().buffer as ArrayBuffer], 'bats.zip')]);
    expect(uploadImage).toHaveBeenCalledTimes(1);
    expect(told()).toBeUndefined(); // the picture is still going up

    root.querySelector<HTMLInputElement>('.row input[type=checkbox]')!.click();
    await settle();
    button('Delete')!.click();
    await settle();
    expect(names()).toEqual(['Wolf']);

    finish('img-bat');
    for (let i = 0; i < 20 && !told(); i++) {
      await settle();
    }
    expect(names()).toEqual(['Bat', 'Wolf']);
  });

  it('offers the Drakar & Demoner monsters only to a campaign with its stats, adding those it lacks', async () => {
    const plainCampaign = await create();
    expect(plainCampaign.button('Add Drakar & Demoner creatures')).toBeUndefined();
    TestBed.resetTestingModule();

    const read = campaignSettingsFromYaml(dragonbaneSettings, STATE_ICONS);
    if (!read.ok) {
      throw new Error(read.problems.join(' '));
    }
    const { button, settle, names } = await create([], read.stats);
    button('Add Drakar & Demoner creatures')!.click();
    for (let i = 0; i < 20 && !told(); i++) {
      await settle();
    }
    expect(names()).toEqual([
      'Krokodil',
      'Kultist',
      'Orch',
      'Reptil-Elitvakt',
      'Reptil-Vakt',
      'Sra’ka',
    ]);
    expect(told()).toContain('info: 6 added and 0 replaced from Drakar & Demoner creatures');
    button('Add Drakar & Demoner creatures')!.click();
    await settle();
    await settle();
    expect(told()).toBe(
      'info: Nothing to add from Drakar & Demoner creatures. 6 already in the campaign, kept as they are.',
    );
  });

  it("brings the crocodile's hit location table, which comes with the Drakar & Demoner monsters, in their save", async () => {
    const read = campaignSettingsFromYaml(dragonbaneSettings, STATE_ICONS);
    if (!read.ok) {
      throw new Error(read.problems.join(' '));
    }
    expect(read.hitPoints.tables.map((t) => t.name)).toEqual(['Humanoid']);
    const { button, settle, library, row, addHitLocationTables } = await create(
      [],
      read.stats,
      null,
      read.hitPoints,
    );
    button('Add Drakar & Demoner creatures')!.click();
    for (let i = 0; i < 20 && !told(); i++) {
      await settle();
    }
    expect(told()).toBe(
      'info: 6 added and 0 replaced from Drakar & Demoner creatures; Save keeps them, with the hit location table Fyrbenta kräldjur (from Drakar & Demoner).',
    );
    // It comes along: the crocodile fits.
    expect(row('Krokodil').querySelector('.mark')).toBeNull();

    button('Save')!.click();
    await settle();
    const changes: CreatureChanges = library.save.mock.calls[0][0];
    expect(changes.saved).toHaveLength(6);
    expect(changes.hitLocationTables?.map((t) => [t.id, t.name, t.locations.length])).toEqual([
      [null, 'Fyrbenta kräldjur', 8],
    ]);
    expect(addHitLocationTables).not.toHaveBeenCalled(); // the save brings it
    expect(told()).toBe(
      'success: Saved, with the hit location table Fyrbenta kräldjur (from Drakar & Demoner).',
    );
  });

  it('downloads a creature as a sheet file, with its picture as an archive, and the library as an archive', async () => {
    const { button, settle, open } = await create();
    const blobs: Blob[] = [];
    const names: string[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blobs.push(b as Blob);
      return 'blob:x';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 5]);
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(
        async () => new Response(png, { headers: { 'Content-Type': 'image/png' } }),
      );

    await open('Wolf');
    button('Download creature')!.click();
    expect(names).toEqual(['Wolf.yaml']);
    expect(await blobs[0].text()).toBe('type: NPC\nname: Wolf\ncolor: "#777777"\n');

    await open('Orc');
    button('Download creature')!.click();
    for (let i = 0; i < 20 && names.length < 2; i++) {
      await settle();
    }
    expect(names[1]).toBe('Orc.zip');
    const one = await readZipBytes(new Uint8Array(await blobs[1].arrayBuffer()));
    expect([...one.keys()]).toEqual(['Orc.yaml', 'Orc.png']);
    const text = new TextDecoder().decode(one.get('Orc.yaml'));
    expect(text).toContain(
      'type: NPC\nname: Orc\nsize: 2\ncolor: "#556b2f"\npicture: Orc.png\ndescription: Smelly\n',
    );
    expect(text).toContain('LUCK: 1'); // the form as written

    button('Download creatures')!.click();
    for (let i = 0; i < 20 && names.length < 3; i++) {
      await settle();
    }
    expect(fetch).toHaveBeenCalledWith('/images/img-orc');
    expect(names[2]).toBe('Dragons creatures.zip');
    const entries = await readZipBytes(new Uint8Array(await blobs[2].arrayBuffer()));
    expect([...entries.keys()]).toEqual(['Orc.yaml', 'Orc.png', 'Wolf.yaml']);
    expect([...entries.get('Orc.png')!]).toEqual([...png]);
  });

  describe('forms of the table projects', () => {
    const orchForm = { projectId: 'p1', name: 'orch normal.yaml' };
    const orchText = 'type: NPC\nname: Orch\nsize: 2\n# Starka\nstats:\n  STR: ${3T6}\n';
    const projects: CampaignTableProject[] = [
      {
        id: 'p1',
        name: 'Drakar & Demoner',
        tables: [],
        forms: [
          { name: 'orch normal.yaml', content: orchText },
          { name: 'orch ledare.yaml', content: 'type: NPC\nname: Orchledare\n' },
        ],
      },
    ];
    let rolled = 0;
    /** The form filled in: the i-th roll has STR 10 + i. */
    const orch = () => `type: NPC\nname: Orch\nsize: 2\nstats:\n  STR: ${10 + rolled++}\n`;
    const withForms = (
      creatures: Creature[] = [orc, wolf],
      rolls: (() => string) | undefined = orch,
    ) => {
      rolled = 0;
      return create(creatures, stats, null, hitPoints, { projects, rolls });
    };
    const formRows = (root: HTMLElement) => [
      ...root.querySelectorAll<HTMLElement>('ul[aria-label="Forms of the table projects"] > li'),
    ];
    const formRow = (root: HTMLElement, label: string) =>
      formRows(root).find((li) =>
        li.querySelector('.more')?.textContent?.trim().startsWith(label),
      )!;
    const openForm = async (made: Awaited<ReturnType<typeof withForms>>, label: string) => {
      formRow(made.root, label).querySelector<HTMLButtonElement>('button.summary')!.click();
      await made.settle();
    };
    /** Copy to campaign on the form's row, which copies without opening the form. */
    const copyForm = async (made: Awaited<ReturnType<typeof withForms>>, label: string) => {
      formRow(made.root, label).querySelector<HTMLButtonElement>('button.copy')!.click();
      await made.settle();
    };

    it("lists the NPC forms of the campaign's table projects by the names they give, rolling a sample of one opened", async () => {
      const made = await withForms();
      const { root, library, button, settle } = made;
      expect(library.loadProjects).toHaveBeenCalled();
      expect(root.querySelector('section.rolled .hint')?.textContent).toContain(
        "The NPC forms of the campaign's table projects: roll a sample, or copy one into the campaign to change it there.",
      );
      expect(formRows(root).map((li) => li.querySelector('.name')?.textContent?.trim())).toEqual([
        'Orch',
        'Orchledare',
      ]);
      expect(formRows(root).map((li) => li.querySelector('.more')?.textContent?.trim())).toEqual([
        'orch normal · Drakar & Demoner',
        'orch ledare · Drakar & Demoner',
      ]);

      const summary = formRow(root, 'orch normal').querySelector('button.summary')!;
      expect(summary.getAttribute('title')).toBe('Open to see what it makes');
      await openForm(made, 'orch normal');
      expect(library.rollTable).toHaveBeenCalledWith(orchForm, 1);
      const row = formRow(root, 'orch normal');
      expect(summary.getAttribute('title')).toBe('Close');
      expect(summary.getAttribute('aria-expanded')).toBe('true');
      expect(row.querySelector('.details .hint')?.textContent).toContain(
        'Edit in Tables changes it for every campaign that links Drakar & Demoner.',
      );
      expect(row.querySelector('app-character-sheet-panel')).not.toBeNull();
      // Opens the form itself on the Tables page, not the project's first table.
      expect(row.querySelector('a')?.getAttribute('href')).toBe(
        '/generator/p1?open=orch%20normal.yaml',
      );
      button('Roll again')!.click();
      await settle();
      expect(library.rollTable).toHaveBeenCalledTimes(2);
    });

    it('copies a form into the campaign as a creature of its own, its look apart and where it came from kept', async () => {
      const made = await withForms();
      const { root, library, names, button, settle, formText } = made;
      await copyForm(made, 'orch normal');
      expect(names()).toEqual(['Orc', 'Wolf', 'Orch']);
      // The copy opens, to be changed, with the cursor in its name; the table project's form stays shut.
      expect(formRow(root, 'orch normal').classList.contains('open')).toBe(false);
      const copy = root.querySelector('ul[aria-label="Creatures"] > li.open')!;
      expect(document.activeElement).toBe(copy.querySelector('.details input'));
      expect((document.activeElement as HTMLInputElement).value).toBe('Orch');
      expect(formText().value).toBe('# Starka\nstats:\n  STR: ${3T6}\n');
      expect(told()).toBe(
        "info: Copied as Orch. Later changes to orch normal don't change this copy.",
      );
      expect(root.querySelector('.details')?.textContent).toContain(
        'Copied from orch normal · Drakar & Demoner.',
      );
      expect(formRow(root, 'orch normal').querySelector('.more')?.textContent).toContain(
        'in campaign as Orch',
      );

      button('Save')!.click();
      await settle();
      expect(library.save.mock.calls[0][0].saved).toEqual([
        expect.objectContaining({
          id: null,
          name: 'Orch',
          form: '# Starka\nstats:\n  STR: ${3T6}\n',
          description: null,
          size: 2,
          source: orchForm,
        }),
      ]);
    });

    it('asks before copying under a name the library has: Replace keeps its look, Copy as… takes another name', async () => {
      const chief: Creature = { ...wolf, id: 'c5', name: 'orch', imageId: 'img-chief' };
      const made = await withForms([chief]);
      const { root, library, names, button, settle, type } = made;
      await copyForm(made, 'orch normal');
      expect(root.querySelector('app-modal h2')?.textContent).toBe('Replace orch in the campaign?');
      button('Copy as…')!.click();
      await settle();
      const name = root.querySelector('app-modal input') as HTMLInputElement;
      type(name, 'Orch 2');
      button('Copy')!.click();
      await settle();
      expect(root.querySelector('app-modal [role=alert]')?.textContent).toContain(
        "can't end in a number",
      );
      type(name, 'Orch chief');
      button('Copy')!.click();
      await settle();
      expect(names()).toEqual(['orch', 'Orch chief']);

      await copyForm(made, 'orch normal');
      button('Replace')!.click();
      await settle();
      button('Save')!.click();
      await settle();
      expect(library.save.mock.calls[0][0].saved).toEqual([
        expect.objectContaining({
          id: 'c5',
          name: 'orch',
          imageId: 'img-chief',
          form: '# Starka\nstats:\n  STR: ${3T6}\n',
          size: 2,
          source: orchForm,
        }),
        expect.objectContaining({ id: null, name: 'Orch chief', source: orchForm }),
      ]);
    });

    it('saves the sample rolled as a creature with its values, the same each time', async () => {
      const made = await withForms();
      const { library, names, button, settle } = made;
      await openForm(made, 'orch normal');
      button('Roll again')!.click();
      await settle();
      button('Add this one to campaign')!.click();
      await settle();
      expect(names()).toEqual(['Orc', 'Wolf', 'Orch']);
      button('Save')!.click();
      await settle();
      // The second roll, as a form without dice; the size the form gave.
      expect(library.save.mock.calls[0][0].saved).toEqual([
        expect.objectContaining({
          name: 'Orch',
          form: 'stats:\n  STR: 11\n',
          size: 2,
          source: orchForm,
        }),
      ]);
    });

    it.each([
      ['type: NPC\nsize: 7\nstats: {}\n', ' Left out: size 7.'],
      [
        'type: NPC\nsize: 2\nstats: {[a]: 1}\n',
        ' Its size and color could not be read: A map or list is given as a name at line 3, column 9.',
      ],
    ])('tells what of a form was not copied: %j', async (content, left) => {
      const made = await create([orc, wolf], stats, null, hitPoints, {
        projects: [{ ...projects[0], forms: [{ name: 'orch normal.yaml', content }] }],
        rolls: orch,
      });
      await copyForm(made, 'orch normal');
      expect(told()).toMatch(/^warning: Copied as /);
      expect(told()).toContain(left);
    });

    it("keeps the form's labels on what is added from it, copied or rolled", async () => {
      const labeled: CampaignTableProject[] = [
        {
          ...projects[0],
          forms: [
            {
              name: 'orch normal.yaml',
              content: orchText.replace('size: 2\n', 'size: 2\nlabels: [Svartfolk]\n'),
            },
          ],
        },
      ];
      rolled = 0;
      const made = await create([orc, wolf], stats, null, hitPoints, {
        projects: labeled,
        rolls: orch,
      });
      const { library, names, button, settle, root, type } = made;
      await copyForm(made, 'orch normal');
      await openForm(made, 'orch normal');
      button('Add this one to campaign')!.click();
      await settle();

      type(root.querySelector('input[type=search]') as HTMLInputElement, 'label:svartfolk');
      expect(names()).toEqual(['Orch', 'Orch copy']);

      button('Save')!.click();
      await settle();
      expect(library.save.mock.calls[0][0].saved.map((c: Creature) => [c.name, c.form])).toEqual([
        // Copied, the form is written again as a whole, as YAML pads a list.
        ['Orch', 'labels: [ Svartfolk ]\n# Starka\nstats:\n  STR: ${3T6}\n'],
        ['Orch copy', 'labels: [Svartfolk]\nstats:\n  STR: 10\n'],
      ]);
    });

    it('says what is wrong with a form whose sample is no sheet, with a link to it in Tables', async () => {
      const made = await withForms([orc], () => '- a list');
      await openForm(made, 'orch ledare');
      const alert = formRow(made.root, 'orch ledare').querySelector('[role=alert]');
      expect(alert?.textContent).toContain('It rolls no sheet:');
      expect(alert?.querySelector('a')?.getAttribute('href')).toBe(
        '/generator/p1?open=orch%20ledare.yaml',
      );
      expect(made.button('Add this one to campaign')).toBeUndefined();
    });

    it('copies the form an uploaded file of before names, found in the linked projects by its name', async () => {
      const { upload, button, settle, library } = await withForms([orc]);
      await upload([
        new File(['type: NPC\nname: Orch\nform: "orch normal.yaml"\n'], 'orch.yaml'),
        new File(['type: NPC\nname: Chief\nform: Orch Ledare\n'], 'chief.yaml'),
        new File(['type: NPC\nname: Dragon\nform: dragon\nstats:\n  STR: 30\n'], 'dragon.yaml'),
      ]);
      expect(told()).toMatch(
        /^warning: .*Left out: Dragon: form dragon \(not in the campaign's table projects\)\./,
      );
      button('Save')!.click();
      await settle();
      expect(
        library.save.mock.calls[0][0].saved.map((c: Creature) => [
          c.name,
          c.source?.name ?? null,
          c.form,
          c.size,
        ]),
      ).toEqual([
        ['Chief', 'orch ledare.yaml', '', 1],
        ['Dragon', null, 'stats:\n  STR: 30\n', 1],
        ['Orch', 'orch normal.yaml', '# Starka\nstats:\n  STR: ${3T6}\n', 1],
      ]);
    });

    it('says to link a project, or that the linked ones have no NPC forms', async () => {
      const plain = await create([orc]);
      expect(plain.root.querySelector('section.rolled .hint')?.textContent?.trim()).toBe(
        'Link a table project under Table projects to use its NPC forms here.',
      );
      expect(plain.root.querySelector('ul[aria-label="Forms of the table projects"]')).toBeNull();
      TestBed.resetTestingModule();

      const none = await create([orc], stats, null, hitPoints, {
        projects: [{ id: 'p1', name: 'Loot', tables: [], forms: [] }],
      });
      expect(none.root.querySelector('section.rolled .hint')?.textContent?.trim()).toBe(
        'The linked projects have no NPC forms (forms whose first line is type: NPC).',
      );
    });
  });
  describe('hit location tables the creatures name', () => {
    const dod: CampaignTableProject = {
      id: 'dod',
      name: 'Drakar & Demoner',
      tables: [],
      forms: [
        {
          name: 'kentaur.yaml',
          content: 'type: NPC\nname: Kentaur\nhp:\n  table: Kentaurer\n  total: 20\n',
        },
        { name: 'Kentaurer.yaml', content: bodyForm('Kentaurer') },
      ],
    };
    const kentaur: Creature = {
      ...wolf,
      id: 'c9',
      name: 'Kentaur',
      form: 'hp:\n  table: Kentaurer\n  total: 20\n',
    };
    const inCampaign = (creatures: Creature[], hitPoints: HitPoints, projects = [dod]) =>
      create(creatures, stats, null, hitPoints, {
        projects,
        rolls: () => 'type: NPC\nname: Kentaur\nhp:\n  table: Kentaurer\n  total: 20\n',
      });
    const copyKentaur = async (made: Awaited<ReturnType<typeof inCampaign>>) => {
      made.root
        .querySelector<HTMLButtonElement>('button[aria-label="Copy kentaur to campaign"]')!
        .click();
      await made.settle();
    };

    it('refuses to copy a form too long for a creature', async () => {
      const long = `type: NPC\nname: Kentaur\nnotes: >\n${'  \t\n'.repeat(6_000)}`;
      const project = { ...dod, forms: [{ name: 'kentaur.yaml', content: long }] };
      const made = await inCampaign([], hitPointsWith('Humanoid'), [project]);
      await copyKentaur(made);
      expect(told()).toBe(
        'error: Could not copy it. The form of Kentaur can be at most 20000 characters.',
      );
      expect(made.root.querySelector('ul[aria-label="Creatures"] > li:not(.none)')).toBeNull();
    });

    it('refuses to add what a form rolled when that is too long for a creature', async () => {
      const made = await create([], stats, null, hitPointsWith('Humanoid'), {
        projects: [dod],
        rolls: () => `type: NPC\nname: Kentaur\n# ${'x'.repeat(30_000)}\n`,
      });
      made.root
        .querySelector<HTMLButtonElement>(
          'ul[aria-label="Forms of the table projects"] button.summary',
        )!
        .click();
      await made.settle();
      made.button('Add this one to campaign')!.click();
      await made.settle();
      expect(told()).toContain('can be at most 20000 characters');
      expect(made.root.querySelector('ul[aria-label="Creatures"] > li:not(.none)')).toBeNull();
    });

    it('come along from a table project with a copy, kept as the save brings them', async () => {
      const made = await inCampaign([], hitPointsWith('Humanoid'));
      // The form's sample says so too.
      made.root
        .querySelector<HTMLButtonElement>(
          'ul[aria-label="Forms of the table projects"] button.summary',
        )!
        .click();
      await made.settle();
      expect(
        made.root.querySelector('ul[aria-label="Forms of the table projects"] .brings')
          ?.textContent,
      ).toContain('The hit location table Kentaurer comes from Drakar & Demoner.');
      await copyKentaur(made);
      expect(told()).toBe(
        "info: Copied as Kentaur. Later changes to kentaur don't change this copy. Save keeps it, with the hit location table Kentaurer (from Drakar & Demoner).",
      );
      expect(made.row('Kentaur').querySelector('.mark')).toBeNull();
      expect(made.root.textContent).toContain(
        'The hit location table Kentaurer comes from Drakar & Demoner: Save copies it into the campaign.',
      );

      made.button('Save')!.click();
      await made.settle();
      const changes: CreatureChanges = made.library.save.mock.calls[0][0];
      expect(changes.hitLocationTables).toEqual([
        expect.objectContaining({
          id: null,
          name: 'Kentaurer',
          locations: [expect.objectContaining({ id: null, name: 'Hästkropp' })],
          totalBox: { x: 0, y: 0, w: 2, h: 2 }, // the campaign tracks Total HP
        }),
      ]);
      expect(told()).toBe(
        'success: Saved, with the hit location table Kentaurer (from Drakar & Demoner).',
      );
    });

    it('come along also when Save is pressed before the table projects were read', async () => {
      const made = await inCampaign([], hitPointsWith('Humanoid'));
      await made.upload([new File(['name: Kentaur\nhp:\n  table: kentaurer\n'], 'kentaur.yaml')]);
      const linked = made.library.projects();
      made.library.projects.set([]);
      made.library.projectsLoaded.set(false);
      made.library.loadProjects.mockImplementation(async () => {
        made.library.projects.set(linked);
        made.library.projectsLoaded.set(true);
        return linked;
      });

      made.button('Save')!.click();
      await made.settle();
      expect(made.library.loadProjects).toHaveBeenCalled();
      const changes: CreatureChanges = made.library.save.mock.calls[0][0];
      expect(changes.hitLocationTables?.map((t) => t.name)).toEqual(['Kentaurer']);
    });

    it('are not saved when the campaign was left while the table projects were read', async () => {
      const made = await inCampaign([], hitPointsWith('Humanoid'));
      await made.upload([new File(['name: Kentaur\nhp:\n  table: kentaurer\n'], 'kentaur.yaml')]);
      const me = TestBed.inject(BoardStore).me as unknown as WritableSignal<{ sessionId: string }>;
      made.library.projectsLoaded.set(false);
      made.library.loadProjects.mockImplementation(async () => {
        me.set({ sessionId: 's2' });
        return [];
      });
      made.button('Save')!.click();
      await made.settle();
      expect(made.library.save).not.toHaveBeenCalled();
      expect(made.problem()).toContain('Could not save');
    });

    it('come along with creatures uploaded that name them', async () => {
      const made = await inCampaign([], hitPointsWith('Humanoid'));
      await made.upload([new File(['name: Kentaur\nhp:\n  table: kentaurer\n'], 'kentaur.yaml')]);
      expect(told()).toBe(
        'info: 1 added and 0 replaced from kentaur.yaml; Save keeps them, with the hit location table Kentaurer (from Drakar & Demoner).',
      );
    });

    it('bring nothing when the campaign has the table, or no table project has it', async () => {
      const made = await inCampaign([], hitPointsWith('Humanoid', 'KENTAURER'));
      await copyKentaur(made);
      expect(told()).toBe(
        "info: Copied as Kentaur. Later changes to kentaur don't change this copy.",
      );
      made.button('Save')!.click();
      await made.settle();
      expect(made.library.save.mock.calls[0][0]).not.toHaveProperty('hitLocationTables');
      expect(told()).toBe(
        "info: Copied as Kentaur. Later changes to kentaur don't change this copy.",
      );
      TestBed.resetTestingModule();

      const without = { ...dod, forms: dod.forms.slice(0, 1) };
      const none = await inCampaign([kentaur], hitPointsWith('Humanoid'), [without]);
      const mark = none.row('Kentaur').querySelector<HTMLElement>('.mark');
      expect(mark?.textContent?.trim()).toBe("Doesn't fit");
      expect(mark?.title).toBe(
        'Left out: table Kentaurer (no table project of this campaign has it)',
      );
      await none.open('Kentaur');
      expect(none.root.textContent).toContain(
        'Left out: table Kentaurer (no table project of this campaign has it).',
      );
      expect(none.button('Copy Kentaurer from Drakar & Demoner')).toBeUndefined();
    });

    it('find no room in a campaign with 12 tables: its creatures use the first', async () => {
      const twelve = Array.from({ length: 12 }, (_, i) => `T${i + 1}`);
      const made = await inCampaign([], hitPointsWith(...twelve));
      await copyKentaur(made);
      expect(made.row('Kentaur').querySelector<HTMLElement>('.mark')?.title).toBe(
        'Left out: table Kentaurer (the campaign has 12 hit location tables)',
      );
      made.button('Save')!.click();
      await made.settle();
      expect(made.library.save.mock.calls[0][0]).not.toHaveProperty('hitLocationTables');
      expect(told()).toBe(
        'warning: Saved, no room for the hit location table Kentaurer (the campaign has 12), so the first table, T1, is used.',
      );
    });

    it("a saved creature's is copied at once with its Copy, rather than as its NPCs are added", async () => {
      const made = await inCampaign([kentaur], hitPointsWith('Humanoid'));
      // It fits, as the table comes along: no mark.
      expect(made.row('Kentaur').querySelector('.mark')).toBeNull();
      await made.open('Kentaur');
      expect(made.root.textContent).toContain(
        'The hit location table Kentaurer comes from Drakar & Demoner as NPCs are added.',
      );
      made.button('Copy Kentaurer from Drakar & Demoner')!.click();
      await made.settle();

      expect(made.addHitLocationTables).toHaveBeenCalledWith([
        expect.objectContaining({ id: null, name: 'Kentaurer' }),
      ]);
      expect(made.board().hitPoints.tables.map((t) => t.name)).toEqual(['Humanoid', 'Kentaurer']);
      expect(told()).toBe(
        'success: Copied the hit location table Kentaurer from Drakar & Demoner.',
      );
      expect(made.button('Copy Kentaurer from Drakar & Demoner')).toBeUndefined();
      expect(made.root.textContent).not.toContain('comes from');
    });

    it('are told on the mark of a saved creature that has other misfits too', async () => {
      const made = await inCampaign(
        [{ ...kentaur, form: 'stats:\n  LUCK: 3\nhp:\n  table: Kentaurer\n' }],
        hitPointsWith('Humanoid'),
      );
      expect(made.row('Kentaur').querySelector<HTMLElement>('.mark')?.title).toBe(
        'Left out: LUCK (not in this campaign). The hit location table Kentaurer comes from Drakar & Demoner.',
      );
    });

    it("are told when a saved creature's could not be copied, and why", async () => {
      const made = await inCampaign([kentaur], hitPointsWith('Humanoid'));
      made.addHitLocationTables.mockRejectedValueOnce(
        new HttpErrorResponse({ status: 400, error: { message: 'Too many locations' } }),
      );
      await made.open('Kentaur');
      made.button('Copy Kentaurer from Drakar & Demoner')!.click();
      await made.settle();
      expect(told()).toBe(
        'error: Could not copy the hit location table Kentaurer: Too many locations',
      );
    });
  });
});
