import dragonbaneSettings from '../../../../src/test/resources/data/Drakar & Demoner/campaign settings.yaml' with {
  loader: 'text',
};
import { HttpErrorResponse } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { campaignSettingsFromYaml } from '../core/campaign-settings-yaml';
import { CreatureLibrary } from '../core/creature-library';
import { npcForms } from '../core/creatures';
import { readZipBytes } from '../core/gear-files';
import {
  CampaignStat,
  CampaignTableProject,
  Creature,
  CreatureChanges,
  CreatureForm,
  HitPoints,
} from '../core/models';
import { SettingsService } from '../core/settings.service';
import { zip } from '../objects/zip-writer';
import { STATE_ICONS } from '../ui/icons';
import { CampaignCreaturesEditor } from './campaign-creatures-editor';

const stats: CampaignStat[] = [{ id: 's1', name: 'Strength', abbreviation: 'STR' }];
const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: false,
  tables: [],
  locationsReduceTotal: false,
};
const plain = { stats: {}, skills: {}, hp: { total: null, locations: {} } };
const orc: Creature = {
  id: 'c1',
  name: 'Orc',
  sheet: {
    stats: { STR: 12, LUCK: 1 },
    skills: { Axe: 40 },
    hp: { total: 11, locations: {} },
    description: 'Smelly',
  },
  size: 2,
  color: '#556b2f',
  imageId: 'img-orc',
  form: null,
};
const wolf: Creature = {
  id: 'c2',
  name: 'Wolf',
  sheet: plain,
  size: 1,
  color: '#777777',
  imageId: null,
  form: null,
};
const utf8 = new TextEncoder();

describe('CampaignCreaturesEditor', () => {
  afterEach(() => vi.restoreAllMocks());

  async function create(
    creatures: Creature[] = [orc, wolf],
    campaignStats = stats,
    loadError: unknown = null,
    campaignHitPoints = hitPoints,
    tables: { projects?: CampaignTableProject[]; rolls?: (form: CreatureForm) => string } = {},
  ) {
    const stored = signal(creatures);
    const projects = signal(tables.projects ?? []);
    let nextId = 0;
    const library = {
      creatures: stored,
      projects,
      forms: computed(() => npcForms(projects())),
      loadProjects: vi.fn(async () => projects()),
      roll: vi.fn(async (form: CreatureForm, times: number) =>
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
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          board: signal({
            sessionName: 'Dragons',
            stats: campaignStats,
            skills: [],
            hitPoints: campaignHitPoints,
            fields: [],
            gear: [],
            settings: {},
            tablesProjectIds: (tables.projects ?? []).map((p) => p.id),
          }),
          imageUrl: (id: string) => `/images/${id}`,
          uploadImage,
          listTokenImages: vi.fn(async () => []),
        }),
        { provide: CreatureLibrary, useValue: library },
        provideRouter([]),
      ],
    });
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
      for (let i = 0; i < 20 && !root.querySelector('.notice'); i++) {
        await settle();
      }
    };
    const problem = () => root.querySelector('app-save-bar')?.textContent ?? '';
    return {
      fixture,
      root,
      library,
      uploadImage,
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
    expect(names()).toEqual(['Orc', 'Wolf']);
    expect(row('Orc').querySelector('img')?.getAttribute('src')).toBe('/images/img-orc');
    expect(row('Orc').querySelector('.more')?.textContent?.trim()).toBe('2×2 · HP 11 · 1 skill');
    expect(row('Orc').querySelector<HTMLElement>('.misfit')?.title).toBe(
      'This campaign has no LUCK: left out when it is added',
    );
    expect(row('Wolf').querySelector('.misfit')).toBeNull();
    expect(row('Wolf').querySelector<HTMLElement>('span.picture')?.style.background).toBe(
      'rgb(119, 119, 119)',
    );
  });

  it('shows only the creatures whose name has the text searched for', async () => {
    const { root, names, type } = await create();
    type(root.querySelector('input[type=search]') as HTMLInputElement, 'WO');
    expect(names()).toEqual(['Wolf']);
    type(root.querySelector('input[type=search]') as HTMLInputElement, 'dragon');
    expect(root.querySelector('li.none')?.textContent?.trim()).toBe(
      'No creature has that in its name.',
    );
  });

  it('says how to fill an empty library, and why it could not be read', async () => {
    const empty = await create([]);
    expect(empty.root.querySelector('li.none')?.textContent).toContain(
      'No creatures yet. Right-click an NPC on the board and choose Save to library',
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

  it('opens a creature to change its look and description and show its sheet; Save sends only what changed', async () => {
    const { root, open, field, type, button, settle, library, row } = await create();
    await open('Orc');
    expect(row('Orc').querySelector('app-character-sheet-panel')?.textContent).toContain('Axe');
    expect(root.textContent).toContain(
      'This campaign has no LUCK: left out when the creature is added',
    );
    expect(root.textContent).toContain('Shown to the players once the NPC is revealed.');

    type(field('Name'), 'Orc chief');
    type(field('Description'), 'Very smelly');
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
      { ...orc, name: 'Orc chief', size: 3, sheet: { ...orc.sheet, description: 'Very smelly' } },
    ]);
  });

  it('refuses a name that is missing, ends in a number or is taken, as the server does', async () => {
    const { open, field, type, problem, button } = await create();
    await open('Orc');
    type(field('Name'), ' ');
    expect(problem()).toContain('Every creature needs a name.');
    type(field('Name'), 'Orc 2');
    expect(problem()).toContain("Orc 2: a creature's name can't end in a number");
    type(field('Name'), 'wolf');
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

  it('makes a new creature, its sheet filled in with Edit sheet', async () => {
    const { root, button, settle, field, type, library } = await create([]);
    button('New creature')!.click();
    await settle();
    type(field('Name'), 'Bat');
    button('Edit sheet')!.click();
    await settle();
    expect(root.querySelector('app-modal h2')?.textContent).toBe('Edit Bat');
    type(root.querySelector('app-modal input[aria-label="Strength"]') as HTMLInputElement, '5');
    type(
      root.querySelector('app-modal input[aria-label="Max HP of Total HP"]') as HTMLInputElement,
      '4',
    );
    button('Done')!.click();
    await settle();
    expect(root.querySelector('app-modal')).toBeNull();
    expect(root.querySelector('.more')?.textContent?.trim()).toBe('HP 4');

    button('Save')!.click();
    await settle();
    expect(library.save.mock.calls[0][0].saved).toEqual([
      {
        id: null,
        name: 'Bat',
        sheet: expect.objectContaining({
          stats: { STR: 5 },
          hp: expect.objectContaining({ total: 4 }),
        }),
        size: 1,
        color: TestBed.inject(SettingsService).tokenPaletteColors()[0],
        imageId: null,
        form: null,
      },
    ]);
    expect(library.save.mock.calls[0][0].saved[0].sheet).not.toHaveProperty('heldExperience');
  });

  it("keeps the HP of a sheet in Edit sheet when the campaign doesn't track hit points", async () => {
    const untracked = { ...hitPoints, enabled: false, totalHpUsed: false };
    const { root, button, settle, open, type, library } = await create(
      [orc],
      stats,
      null,
      untracked,
    );
    await open('Orc');
    button('Edit sheet')!.click();
    await settle();
    const total = root.querySelector<HTMLInputElement>(
      'app-modal input[aria-label="Max HP of Total HP"]',
    );
    expect(total?.value).toBe('11');
    type(root.querySelector('app-modal input[aria-label="Strength"]') as HTMLInputElement, '13');
    button('Done')!.click();
    await settle();
    button('Save')!.click();
    await settle();
    const sheet = library.save.mock.calls[0][0].saved[0].sheet;
    expect(sheet.stats).toEqual({ STR: 13 });
    expect(sheet.hp.total).toBe(11);
  });

  it('uploads sheet files and archives: a name the list has is replaced keeping its id, pictures going up too', async () => {
    const { root, upload, uploadImage, button, settle, library, names } = await create();
    const archive = zip([
      { path: 'Orc.yaml', data: utf8.encode('name: Orc\npicture: Orc.png\nstats:\n  STR: 15\n') },
      { path: 'Orc.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    ]);
    await upload([
      new File([archive.slice().buffer as ArrayBuffer], 'beasts.zip'),
      new File(['name: Rat 4\nsize: 0.5\nmagic: yes\n'], 'rat.yaml'),
    ]);
    expect(root.querySelector('.notice')?.textContent?.trim()).toBe(
      '1 added and 1 replaced from beasts.zip, rat.yaml; Save keeps them. Left out: Rat: magic.',
    );
    expect(uploadImage).toHaveBeenCalledTimes(1);
    expect((uploadImage.mock.calls[0][0] as File).name).toBe('Orc.png');
    expect(names()).toEqual(['Orc', 'Rat', 'Wolf']);

    button('Save')!.click();
    await settle();
    const { saved } = library.save.mock.calls[0][0];
    // The file has no size, as a sheet file of 1 square has none: the 2-square Orc becomes 1.
    expect(saved.map((c: Creature) => [c.id, c.name, c.size, c.imageId, c.sheet.stats])).toEqual([
      ['c1', 'Orc', 1, 'img-Orc.png', { STR: 15 }],
      [null, 'Rat', 0.5, null, {}],
    ]);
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
    expect(root.querySelector('.notice')).toBeNull(); // the picture is still going up

    root.querySelector<HTMLInputElement>('.row input[type=checkbox]')!.click();
    await settle();
    button('Delete')!.click();
    await settle();
    expect(names()).toEqual(['Wolf']);

    finish('img-bat');
    for (let i = 0; i < 20 && !root.querySelector('.notice'); i++) {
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
    const { root, button, settle, names } = await create([], read.stats);
    button('Add Drakar & Demoner creatures')!.click();
    for (let i = 0; i < 20 && !root.querySelector('.notice'); i++) {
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
    expect(root.querySelector('.notice')?.textContent).toContain(
      '6 added and 0 replaced from Drakar & Demoner creatures',
    );
    button('Add Drakar & Demoner creatures')!.click();
    await settle();
    await settle();
    expect(root.querySelector('.notice')?.textContent?.trim()).toBe(
      'Nothing to add from Drakar & Demoner creatures. 6 already in the library, kept as they are.',
    );
  });

  it('downloads a creature as a sheet file, and the library as an archive with the pictures', async () => {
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
      .mockResolvedValue(new Response(png, { headers: { 'Content-Type': 'image/png' } }));

    await open('Orc');
    button('Download creature')!.click();
    expect(names).toEqual(['Orc.yaml']);
    const text = await blobs[0].text();
    expect(text).toContain('type: NPC\nname: Orc\nsize: 2\ncolor: "#556b2f"\n');
    expect(text).not.toContain('LUCK'); // as the campaign has it

    button('Download library')!.click();
    for (let i = 0; i < 20 && names.length < 2; i++) {
      await settle();
    }
    expect(fetch).toHaveBeenCalledWith('/images/img-orc');
    expect(names[1]).toBe('Dragons creatures.zip');
    const entries = await readZipBytes(new Uint8Array(await blobs[1].arrayBuffer()));
    expect([...entries.keys()]).toEqual(['Orc.yaml', 'Orc.png', 'Wolf.yaml']);
    expect([...entries.get('Orc.png')!]).toEqual([...png]);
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
      ...root.querySelectorAll<HTMLElement>('ul[aria-label="Forms rolled each time"] > li'),
    ];
    const formRow = (root: HTMLElement, label: string) =>
      formRows(root).find((li) => li.querySelector('.name')?.textContent?.trim() === label)!;
    const segment = (root: HTMLElement, label: string) =>
      root.querySelector<HTMLInputElement>(`.details input[type=radio][aria-label="${label}"]`)!;
    const formSelect = (root: HTMLElement) =>
      [...root.querySelectorAll<HTMLLabelElement>('.details label.field')]
        .find((l) => l.textContent?.trim().startsWith('Form'))
        ?.querySelector('select') as HTMLSelectElement | undefined;

    it("lists the campaign's NPC forms, and keeps one in the library as a creature that rolls it", async () => {
      const { root, library, names, row, button, settle } = await withForms();
      expect(library.loadProjects).toHaveBeenCalled();
      expect(root.querySelector('section.rolled .hint')?.textContent).toContain(
        "The NPC forms of the campaign's table projects, rolled anew for each NPC added",
      );
      expect(formRows(root).map((li) => li.querySelector('.more')?.textContent?.trim())).toEqual([
        '→ Orch · Drakar & Demoner',
        '→ Orchledare · Drakar & Demoner',
      ]);

      formRow(root, 'orch normal').querySelector<HTMLButtonElement>('button.summary')!.click();
      await settle();
      expect(formRow(root, 'orch normal').querySelector('a')?.getAttribute('href')).toBe(
        '/generator/p1',
      );
      button('Keep in library')!.click();
      await settle();
      expect(names()).toEqual(['Orc', 'Wolf', 'Orch']);
      expect(row('Orch').querySelector('.more')?.textContent?.trim()).toBe('rolls orch normal');
      expect(segment(root, 'Rolls a form').checked).toBe(true);
      expect(formSelect(root)?.selectedOptions[0].textContent?.trim()).toBe('orch normal → Orch');
      expect(formRows(root).map((li) => li.querySelector('.name')?.textContent?.trim())).toEqual([
        'orch ledare',
      ]);

      button('Save')!.click();
      await settle();
      expect(library.save.mock.calls[0][0].saved).toEqual([
        expect.objectContaining({ id: null, name: 'Orch', form: orchForm, size: 1 }),
      ]);
    });

    it('rolls a sample of a form, again, and saves the one rolled as a creature of its own', async () => {
      const { root, library, names, row, button, settle } = await withForms();
      formRow(root, 'orch normal').querySelector<HTMLButtonElement>('button.summary')!.click();
      await settle();
      button('Roll a sample')!.click();
      await settle();
      expect(library.roll).toHaveBeenCalledWith(orchForm, 1);
      expect(
        formRow(root, 'orch normal').querySelector('app-character-sheet-panel'),
      ).not.toBeNull();
      button('Roll again')!.click();
      await settle();
      expect(library.roll).toHaveBeenCalledTimes(2);

      button('Save this one to library')!.click();
      await settle();
      expect(names()).toEqual(['Orc', 'Wolf', 'Orch']);
      button('Save')!.click();
      await settle();
      // The second roll, as its own sheet and not rolled again; the size the form gave.
      expect(library.save.mock.calls[0][0].saved).toEqual([
        expect.objectContaining({
          name: 'Orch',
          form: null,
          size: 2,
          sheet: expect.objectContaining({ stats: { STR: 11 } }),
        }),
      ]);
      expect(row('Orch').querySelector('.more')?.textContent?.trim()).toBe('2×2');
    });

    it('says what is wrong with a form when its sample cannot be rolled', async () => {
      const { root, button, settle } = await withForms([orc], () => '- a list');
      formRow(root, 'orch ledare').querySelector<HTMLButtonElement>('button.summary')!.click();
      await settle();
      button('Roll a sample')!.click();
      await settle();
      expect(root.querySelector('.sample [role=alert]')?.textContent).toContain(
        'The file must list',
      );
      expect(button('Save this one to library')).toBeUndefined();
    });

    it('switches a creature between its own sheet and rolling a form, keeping its sheet', async () => {
      const { root, library, open, button, settle, fixture } = await withForms();
      await open('Wolf');
      expect(segment(root, 'Its own sheet').checked).toBe(true);
      expect(root.querySelector('.details app-character-sheet-panel')).not.toBeNull();

      segment(root, 'Rolls a form').dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(formSelect(root)?.value).toBe('p1/orch normal.yaml'); // the first one
      expect(button('Edit sheet')).toBeUndefined();
      expect(button('Download creature')).toBeDefined();
      formSelect(root)!.value = 'p1/orch ledare.yaml';
      formSelect(root)!.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      button('Save')!.click();
      await settle();
      expect(library.save.mock.calls[0][0].saved).toEqual([
        expect.objectContaining({
          name: 'Wolf',
          form: { projectId: 'p1', name: 'orch ledare.yaml' },
          sheet: wolf.sheet,
        }),
      ]);

      await open('Wolf');
      segment(root, 'Its own sheet').dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(formSelect(root)).toBeUndefined();
      expect(button('Edit sheet')).toBeDefined();
    });

    it('finds the form an uploaded file names in the linked projects, by its name', async () => {
      const { root, upload, button, settle, library } = await withForms([orc]);
      await upload([
        new File(['type: NPC\nname: Orch\nform: "orch normal.yaml"\n'], 'orch.yaml'),
        new File(['type: NPC\nname: Chief\nform: Orch Ledare\n'], 'chief.yaml'),
        new File(['type: NPC\nname: Dragon\nform: dragon\nstats:\n  STR: 30\n'], 'dragon.yaml'),
      ]);
      expect(root.querySelector('.notice')?.textContent).toContain(
        "Left out: Dragon: form dragon (not in the campaign's table projects).",
      );
      button('Save')!.click();
      await settle();
      expect(
        library.save.mock.calls[0][0].saved.map((c: Creature) => [c.name, c.form?.name ?? null]),
      ).toEqual([
        ['Chief', 'orch ledare.yaml'],
        ['Dragon', null],
        ['Orch', 'orch normal.yaml'],
      ]);
    });

    it('says to link a project, and that creatures rolling a form need theirs linked again', async () => {
      const unlinked: Creature = { ...wolf, form: orchForm };
      const { root, open } = await create([orc, unlinked]);
      expect(root.querySelector('section.rolled .hint')?.textContent).toContain(
        'The creatures that roll a form need their table projects linked again under Table projects',
      );
      await open('Wolf');
      expect(formSelect(root)?.selectedOptions[0].textContent?.trim()).toBe(
        "orch normal (not in the campaign's table projects)",
      );
      TestBed.resetTestingModule();

      const plain = await create([orc]);
      expect(plain.root.querySelector('section.rolled .hint')?.textContent).toContain(
        'link a project under Table projects.',
      );
      expect(plain.root.querySelector('ul[aria-label="Forms rolled each time"]')).toBeNull();
    });
  });
});
