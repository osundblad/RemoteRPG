import { HttpErrorResponse } from '@angular/common/http';
import { provideBoardStore } from '../../testing/board-store';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSavePicker } from '../../testing/save-picker';
import { CampaignState, HitPoints } from '../core/models';
import { UnsavedDrafts } from '../ui/unsaved-drafts';
import { CampaignSettingsFile } from './campaign-settings-file';
import { NoticeService } from '../ui/notices';

const stunned: CampaignState = {
  id: 's1',
  name: 'Stunned',
  icon: 'stunned',
  hasDuration: true,
  mayAct: false,
};
const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [
    {
      id: 'humanoid',
      name: 'Humanoid',
      rolls: [{ name: 'Melee', die: 20 }],
      locations: [{ id: 'l1', number: 1, name: 'Head', rolls: [{ from: 1, to: 20 }], box: null }],
      totalBox: null,
      rollBox: null,
    },
  ],
  locationsReduceTotal: false,
};

/** What was told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

describe('CampaignSettingsFile', () => {
  let saveCampaignStates: ReturnType<typeof vi.fn>;
  let saveHitPoints: ReturnType<typeof vi.fn>;
  let saveCampaignStats: ReturnType<typeof vi.fn>;
  let saveCampaignSkills: ReturnType<typeof vi.fn>;
  let saveCampaignGear: ReturnType<typeof vi.fn>;
  let saveSheetLayouts: ReturnType<typeof vi.fn>;
  let saveInitiative: ReturnType<typeof vi.fn>;
  let saveTests: ReturnType<typeof vi.fn>;
  let saveDistances: ReturnType<typeof vi.fn>;
  let saveResources: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveInitiative = vi.fn(async () => undefined);
    saveTests = vi.fn(async () => undefined);
    saveDistances = vi.fn(async () => undefined);
    saveResources = vi.fn(async () => undefined);
    saveCampaignStats = vi.fn(async () => undefined);
    saveCampaignSkills = vi.fn(async () => undefined);
    saveCampaignStates = vi.fn(async () => undefined);
    saveHitPoints = vi.fn(async () => undefined);
    saveCampaignGear = vi.fn(async () => undefined);
    saveSheetLayouts = vi.fn(async () => undefined);
  });

  /** The component, on a page with {@link UnsavedDrafts} when {@code onPage}. */
  function create(onPage = false) {
    TestBed.configureTestingModule({
      providers: [
        ...(onPage ? [UnsavedDrafts] : []),
        ...provideBoardStore({
          board: signal({
            sessionName: 'Sasserine',
            stats: [{ id: 't1', name: 'Strength', abbreviation: 'STR' }],
            skills: [{ id: 'k1', name: 'Listen', group: false }],
            states: [stunned],
            hitPoints,
            settings: { initiative: null },
            resources: [
              {
                id: 'mp',
                name: 'Magic points',
                max: 10,
                formula: null,
                ownMax: false,
                pcsOnly: false,
                rest: null,
                restEmpties: false,
                everyone: false,
              },
            ],
          }),
          saveInitiative,
          saveTests,
          saveDistances,
          saveResources,
          saveCampaignStats,
          saveCampaignSkills,
          saveCampaignStates,
          saveHitPoints,
          saveCampaignGear,
          saveSheetLayouts,
        }),
      ],
    });
    const fixture = TestBed.createComponent(CampaignSettingsFile);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    const upload = async (text: string) => {
      const input = root.querySelector<HTMLInputElement>('input[type=file]')!;
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [new File([text], 'rules.yaml')],
      });
      input.dispatchEvent(new Event('change'));
      await settle();
    };
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    return { root, upload, button, settle };
  }

  afterEach(() => vi.unstubAllGlobals());

  it("saves the settings through the browser's Save dialog, named after the campaign", async () => {
    const { button, settle } = create();
    const { picker, written } = fakeSavePicker();

    button('Download System').click();
    await settle();

    expect(picker.mock.calls[0][0]).toMatchObject({ suggestedName: 'Sasserine settings.yaml' });
    expect(written).toHaveLength(1);
    expect(written[0]).toContain('STR');
    expect(written[0]).toContain('Listen');
  });

  it('says when the file picked could not be written', async () => {
    const { root, button, settle } = create();
    vi.stubGlobal(
      'showSaveFilePicker',
      vi.fn(async () => ({ createWritable: async () => Promise.reject(new Error('disk full')) })),
    );

    button('Download System').click();
    await settle();

    expect(told()).toEqual(['error: Could not save Sasserine settings.yaml.']);
    expect(root.querySelector('[role=alert]')).toBeNull();
  });

  it('asks first, then replaces the stats, skills, states and hit points, emptying what the file leaves out', async () => {
    const { root, upload, button, settle } = create();
    await upload(
      'stats:\n  str: Styrka\n  SMI: Smidighet\nskills:\n  # Perception\n  - listen\nstates:\n  stunned:\n    may act: true\n  Hidden:\n    icon: hidden\nnonsense: 1\n',
    );

    expect(root.querySelector('[role=dialog]')?.textContent).toContain('rules.yaml');
    expect(root.querySelector('[role=dialog]')?.textContent).toContain(
      'Left out of the file: nonsense.',
    );
    expect(saveCampaignStates).not.toHaveBeenCalled();

    button('Replace').click();
    await settle();

    expect(saveCampaignStats).toHaveBeenCalledWith(
      [
        { id: 't1', name: 'Styrka', abbreviation: 'str' },
        { id: null, name: 'Smidighet', abbreviation: 'SMI' },
      ],
      'CHEVRON',
      [],
      [],
      [],
    );
    expect(saveCampaignSkills).toHaveBeenCalledWith(
      [
        { id: null, name: 'Perception', group: true },
        { id: 'k1', name: 'listen', group: false },
      ],
      false,
    );
    expect(saveCampaignStates).toHaveBeenCalledWith([
      { id: 's1', name: 'stunned', icon: 'stunned', hasDuration: true, mayAct: true },
      { id: null, name: 'Hidden', icon: 'hidden', hasDuration: true, mayAct: true },
    ]);
    expect(saveHitPoints).toHaveBeenCalledWith({
      enabled: false,
      totalHpUsed: false,
      hitLocationsUsed: false,
      tables: [],
      locationsReduceTotal: false,
      armorEnabled: false,
      hitRollsInLog: true,
    });
    expect(saveInitiative).toHaveBeenCalledWith(null); // the file has none: not used
    expect(saveCampaignGear).toHaveBeenCalledWith([]);
    expect(saveSheetLayouts).toHaveBeenCalledWith({ layout: null, panelLayout: null }); // the file has none
    // A warning, as something in the file was left out.
    expect(told()).toEqual([
      'warning: Replaced the campaign settings with rules.yaml; left out: nonsense.',
    ]);
  });

  it("replaces the resources and rests after the stats, which their formulas read, keeping the campaign's ids", async () => {
    const { upload, button, settle } = create();
    await upload(
      'stats:\n  POW: Power\nresources:\n  magic POINTS: { max: $POW, rest: Night }\n  Luck: { max: 3 }\nrests:\n  Night: { heals: true }\n',
    );
    button('Replace').click();
    await settle();

    expect(saveResources).toHaveBeenCalledWith(
      [
        expect.objectContaining({ id: 'mp', name: 'magic POINTS', formula: '$POW', rest: 'Night' }),
        expect.objectContaining({ id: null, name: 'Luck', max: 3, rest: null }),
      ],
      [{ name: 'Night', heals: true }],
    );
    expect(saveResources.mock.invocationCallOrder[0]).toBeGreaterThan(
      saveCampaignStats.mock.invocationCallOrder[0],
    );
  });

  it("replaces the initiative after the stats and hit points, as its formulas read the file's stats", async () => {
    const { upload, button, settle } = create();
    await upload(
      'stats:\n  SMI: Smidighet\ninitiative:\n  formula: 1T10 + $SMI\n  when: every round\n  last tie: roll again\n',
    );
    button('Replace').click();
    await settle();

    expect(saveInitiative).toHaveBeenCalledWith(
      expect.objectContaining({
        formula: '1T10 + $SMI',
        when: 'EVERY_ROUND',
        lastTie: 'ROLL_AGAIN',
      }),
    );
    expect(saveInitiative.mock.invocationCallOrder[0]).toBeGreaterThan(
      saveHitPoints.mock.invocationCallOrder[0],
    );
    expect(saveCampaignGear.mock.invocationCallOrder[0]).toBeGreaterThan(
      saveInitiative.mock.invocationCallOrder[0],
    );
  });

  it('replaces the tests after the initiative, the defaults when the file has none', async () => {
    const { upload, button, settle } = create();
    await upload(
      'stats:\n  SMI: Smidighet\ntests:\n  skill roll: 1T20\n  levels:\n    Fummel: { when: $roll == 20, success: false }\n',
    );
    button('Replace').click();
    await settle();

    expect(saveTests).toHaveBeenCalledWith(
      expect.objectContaining({
        skillRoll: '1T20',
        statRoll: 'd100',
        levels: [{ name: 'Fummel', when: '$roll == 20', success: false }],
      }),
    );
    expect(saveTests.mock.invocationCallOrder[0]).toBeGreaterThan(
      saveInitiative.mock.invocationCallOrder[0],
    );
    expect(saveCampaignGear.mock.invocationCallOrder[0]).toBeGreaterThan(
      saveTests.mock.invocationCallOrder[0],
    );
  });

  it('replaces the distances after the tests, the defaults when the file has none', async () => {
    const { upload, button, settle } = create();
    await upload(
      'stats:\n  SMI: Smidighet\ndistances:\n  square: 5 ft\n  diagonals: alternate\n  cones: 90\n',
    );
    button('Replace').click();
    await settle();

    expect(saveDistances).toHaveBeenCalledWith({
      square: { size: 5, unit: 'ft' },
      diagonals: 'ALTERNATE',
      cones: 'DEGREES_90',
    });
    expect(saveDistances.mock.invocationCallOrder[0]).toBeGreaterThan(
      saveTests.mock.invocationCallOrder[0],
    );
    expect(saveCampaignGear.mock.invocationCallOrder[0]).toBeGreaterThan(
      saveDistances.mock.invocationCallOrder[0],
    );

    await upload('stats:\n  SMI: Smidighet\n');
    button('Replace').click();
    await settle();
    expect(saveDistances).toHaveBeenLastCalledWith({
      square: { size: 1.5, unit: 'm' },
      diagonals: 'EACH_COUNTS_ONE',
      cones: 'DEGREES_53',
    });
  });

  it('says when the initiative was refused, after the hit points were replaced', async () => {
    saveInitiative.mockRejectedValue(
      new HttpErrorResponse({
        status: 400,
        error: { message: 'The formula: there is no stat, attribute or derived value DEX' },
      }),
    );
    const { upload, button, settle } = create();
    await upload('initiative:\n  formula: d20 + $DEX\n');
    button('Replace').click();
    await settle();

    expect(told()).toEqual([
      'error: The formula: there is no stat, attribute or derived value DEX The stats, resources, skills, states and hit points were replaced already; the rest is as it was.',
    ]);
    expect(saveCampaignGear).not.toHaveBeenCalled();
  });

  it("replaces the sheet layout last, with the file's skill groups", async () => {
    const { upload, button, settle } = create();
    await upload(
      'skills:\n  # Combat\n  - Sword\nsheet layout:\n  - row: [stats, Combat]\n  - weapons\n',
    );
    button('Replace').click();
    await settle();

    const saved = saveSheetLayouts.mock.calls[0][0].layout;
    expect(saveSheetLayouts.mock.calls[0][0].panelLayout).toBeNull();
    expect(saved.orientation).toBe('column');
    expect(saved.children).toMatchObject([
      {
        kind: 'box',
        orientation: 'row',
        children: [
          { kind: 'part', part: 'stats' },
          { kind: 'part', part: 'skills:Combat' },
        ],
      },
      { kind: 'part', part: 'weapons' },
    ]);
    expect(saveSheetLayouts.mock.invocationCallOrder[0]).toBeGreaterThan(
      saveCampaignSkills.mock.invocationCallOrder[0],
    );
  });

  it('changes nothing when cancelled, or when the file is not a settings file', async () => {
    const { upload, button, settle } = create();
    await upload('states:\n');
    button('Cancel').click();
    await settle();
    await upload('- just\n- a list\n');
    expect(told().join('\n')).toContain('error: Not a settings file');
    expect(saveCampaignStats).not.toHaveBeenCalled();
    expect(saveCampaignStates).not.toHaveBeenCalled();
    expect(saveHitPoints).not.toHaveBeenCalled();
  });

  it('says why the server refused, what was replaced already, and then leaves the hit points alone', async () => {
    saveCampaignStates.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { message: 'Unknown state icon' } }),
    );
    const { upload, button, settle } = create();
    await upload('states:\n  Odd:\n');
    button('Replace').click();
    await settle();
    expect(told()).toEqual([
      'error: Unknown state icon The stats, resources and skills were replaced already; the rest is as it was.',
    ]);
    expect(saveHitPoints).not.toHaveBeenCalled();
  });

  it('says in the question that unsaved changes on the page are discarded, when there are any', async () => {
    const { root, upload, button, settle } = create(true);
    const dirty = signal(false);
    TestBed.inject(UnsavedDrafts).track(dirty);
    const question = () => root.querySelector('[role=dialog]')?.textContent ?? '';
    const warning = 'Unsaved changes in the sections below are discarded.';

    await upload('states:\n');
    expect(question()).not.toContain(warning);
    dirty.set(true);
    await settle();
    expect(question()).toContain(warning);
    button('Cancel').click();
    await settle();
  });
});
