import { signal, WritableSignal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { CreatureLibrary } from '../core/creature-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { DiscordChannel } from '../core/discord-channel.service';
import { DiscordSettings, Saving, SessionInfo, SessionSettings } from '../core/models';
import { ConfirmService } from '../ui/confirm';
import { unsavedChangesGuard } from '../ui/unsaved-drafts';
import { CampaignPage } from './campaign-page';

const rules: SessionSettings = {
  playersMoveAnyPc: false,
  playersAddTokens: true,
  playersDraw: true,
  doorThickness: 16,
  tokenSnap: 'FREE',
};

describe('CampaignPage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  /** Whether the game is saved, as the server last said. */
  const saving = signal<Saving>({ unsavedSince: null, savedAgainAt: null });
  afterEach(() => saving.set({ unsavedSince: null, savedAgainAt: null }));

  /** The campaign's Discord channel as the page has heard of it; null until it has. */
  let discord: WritableSignal<DiscordSettings | null>;

  function create() {
    const navigate = vi.fn(async () => true);
    discord = signal(null);
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          isGm: signal(true),
          board: signal({ settings: rules, sessionName: 'Dragons' }),
          me: signal(null),
          saving,
          connection: signal('connected'),
        }),
        provideRouter([]),
        // Never answers: the Discord section's own spec loads it.
        {
          provide: DiscordChannel,
          useValue: { settings: discord, load: () => new Promise(() => undefined) },
        },
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate);
    const fixture = TestBed.createComponent(CampaignPage);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    // The rules' folds; the Discord channel's has a test of its own.
    const folds = () => [
      ...root.querySelectorAll<HTMLDetailsElement>('details.fold:not(.discord)'),
    ];
    return { fixture, root, folds, navigate };
  }

  it('tells at the top that the game is not saved, as the board does', () => {
    const { root, fixture } = create();
    expect(root.querySelector('app-not-saved button')).toBeNull();
    saving.set({ unsavedSince: '2026-12-25T17:42:00Z', savedAgainAt: null });
    fixture.detectChanges();
    expect(root.querySelector('app-page-header app-not-saved button')?.textContent).toContain(
      'Not saved since',
    );
  });

  it('warns over the Game System while the campaign has Sheet off, with a button that turns it on', () => {
    const { root, fixture } = create();
    expect(root.querySelector('.sheet-off')).toBeNull(); // no tools from the server: every one
    const store = TestBed.inject(BoardStore) as unknown as {
      board: WritableSignal<{ settings: SessionSettings }>;
      setTools?: ReturnType<typeof vi.fn>;
    };
    store.setTools = vi.fn();
    store.board.update((b) => ({ ...b, settings: { ...b.settings, tools: ['DRAW'] } }));
    fixture.detectChanges();
    const warning = root.querySelector('.game-system .sheet-off');
    expect(warning?.textContent).toContain('Sheet is off on the board');
    (warning?.querySelector('button') as HTMLButtonElement).click();
    expect(store.setTools).toHaveBeenCalledExactlyOnceWith({ SHEET: true });
  });

  it('has the walls and doors only while the campaign has Walls on', () => {
    const { root, fixture } = create();
    expect(root.querySelector('section.walls')).not.toBeNull();
    const store = TestBed.inject(BoardStore) as unknown as {
      board: WritableSignal<{ settings: SessionSettings }>;
    };
    store.board.update((b) => ({ ...b, settings: { ...b.settings, tools: ['DRAW'] } }));
    fixture.detectChanges();
    expect(root.querySelector('section.walls')).toBeNull();
    expect(root.querySelector('section.tools')?.nextElementSibling?.classList).toContain(
      'token-pictures',
    );
  });

  it("opens the creatures for + NPC's Edit on Campaign page link", async () => {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          isGm: signal(true),
          board: signal({ settings: rules, sessionName: 'Dragons' }),
          me: signal(null),
          saving,
          connection: signal('connected'),
        }),
        provideRouter([]),
        {
          provide: DiscordChannel,
          useValue: { settings: signal(null), load: () => new Promise(() => undefined) },
        },
        {
          provide: CreatureLibrary,
          useValue: {
            creatures: signal([]),
            projects: signal([]),
            forms: signal([]),
            load: async () => [],
            loadProjects: async () => [],
            measure: async () => undefined,
            spread: () => undefined,
          },
        },
      ],
    });
    await TestBed.inject(Router).navigateByUrl('/?creature=c1');
    const fixture = TestBed.createComponent(CampaignPage);
    fixture.detectChanges();
    const creatures = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLDetailsElement>(
        'details.fold',
      ),
    ].find((d) => d.querySelector('summary')?.textContent?.includes('Creatures'));
    expect(creatures?.open).toBe(true);
  });

  describe("opened at its Discord section (the board's People box and its notice)", () => {
    /** The elements scrolled into view, in order. */
    let scrolled: Element[] = [];
    beforeEach(() => {
      scrolled = [];
      // jsdom scrolls nothing.
      Element.prototype.scrollIntoView = function (this: Element) {
        scrolled.push(this);
      };
    });
    afterEach(() => {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    });

    async function openAt(url: string) {
      TestBed.configureTestingModule({
        providers: [
          ...provideBoardStore({
            isGm: signal(true),
            board: signal({ settings: rules, sessionName: 'Dragons' }),
            me: signal(null),
            saving,
            connection: signal('connected'),
          }),
          provideRouter([]),
          {
            provide: DiscordChannel,
            useValue: { settings: signal(null), load: () => new Promise(() => undefined) },
          },
        ],
      });
      const router = TestBed.inject(Router);
      await router.navigateByUrl(url);
      const fixture = TestBed.createComponent(CampaignPage);
      fixture.detectChanges();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      const discord = root.querySelector<HTMLDetailsElement>('details.fold.discord')!;
      return { router, discord, heading: discord.querySelector('summary')! };
    }

    it('unfolds it, scrolls to it with the keyboard on its heading, and takes the ask off the address', async () => {
      const { router, discord, heading } = await openAt('/?open=discord&tab=x');

      expect(discord.open).toBe(true);
      expect(scrolled).toEqual([heading]);
      expect(document.activeElement).toBe(heading);
      // A reload opens the page as it was left; the address keeps what else it asks.
      expect(router.url).toBe('/?tab=x');
      expect(JSON.parse(sessionStorage.getItem('rrpg.campaignView')!)).toContain('discord');
    });

    it('opens as it was left without the ask', async () => {
      const { router, discord } = await openAt('/?open=gear');

      expect(discord.open).toBe(false);
      expect(scrolled).toEqual([]);
      expect(router.url).toBe('/?open=gear');
    });
  });

  const headings = (root: Element, level: 'h2' | 'h3' | 'h4') =>
    [...root.querySelectorAll(`summary ${level}`)].map((h) => h.textContent?.trim());

  it("keeps the campaign's files together: the game system file, the whole campaign and its pictures", () => {
    const { root } = create();
    const rows = [...root.querySelectorAll('.files .file-row')];
    expect(rows.map((r) => r.querySelector('h3')?.textContent?.trim())).toEqual([
      'Game System',
      'Whole campaign',
      'Pictures',
    ]);
    const labels = (row: Element) =>
      [...row.querySelectorAll('button, a')].map((b) => b.textContent?.trim());
    expect(labels(rows[0])).toEqual(['Download System', 'Upload System']);
    expect(rows[1].querySelector('app-campaign-archive')).not.toBeNull();
    expect(rows[2].querySelector('app-campaign-pictures-link')).not.toBeNull();
  });

  it('has the name, picture, Discord and files, then the Game System, apart from the personal settings', () => {
    const { root, folds } = create();
    expect(root.querySelector('h1')?.textContent?.trim()).toBe('Campaign');
    expect(root.querySelector('app-page-header')?.textContent).toContain(
      'Set up for the whole campaign. Your own preferences are in Settings.',
    );
    expect(
      (root.querySelector('input[aria-label="Campaign name"]') as HTMLInputElement).value,
    ).toBe('Dragons');
    // The campaign's picture right after its name, before its Discord channel and files.
    const picture = root.querySelector('app-campaign-picture-editor');
    expect(picture?.previousElementSibling?.tagName).toBe('APP-CAMPAIGN-NAME-EDITOR');
    expect(picture?.querySelector('h2')?.textContent?.trim()).toBe('Picture');
    // The Game System right after the files, whose Game System file carries it: what every sheet is made of under
    // Character first, then the other parts; the campaign's creatures and table projects after it.
    const system = root.querySelector('section.game-system')!;
    expect(system.previousElementSibling?.classList).toContain('files');
    expect(system.querySelector('h2')?.textContent?.trim()).toBe('Game System');
    const character = system.querySelector('section.character')!;
    expect(character.querySelector('h3')?.textContent?.trim()).toBe('Character');
    expect(headings(character, 'h4')).toEqual([
      'Attributes',
      'Derived values',
      'Resources',
      'Skills',
      'Stats',
    ]);
    expect(headings(system, 'h3')).toEqual([
      'Distances',
      'Gear',
      'Hit points',
      'Initiative',
      'Sheet layout',
      'States',
      'Tests',
      'Time',
    ]);
    expect(headings(root, 'h2')).toEqual(['Discord', 'Creatures', 'Table projects']);
    expect(system.nextElementSibling?.querySelector('summary h2')?.textContent?.trim()).toBe(
      'Creatures',
    );
    expect(root.querySelector('.files .hint')?.textContent).toContain(
      'Everything under Game System below, as one file',
    );
    expect(root.querySelector('app-campaign-settings-file')).not.toBeNull();
    expect(folds()[0].querySelector('app-campaign-fields-editor')).not.toBeNull();
    expect(folds()[1].querySelector('app-campaign-derived-values-editor')).not.toBeNull();
    expect(folds()[2].querySelector('app-campaign-resources-editor')).not.toBeNull();
    expect(folds()[3].querySelector('app-campaign-skills-editor')).not.toBeNull();
    expect(folds()[4].querySelector('app-campaign-stats-editor')).not.toBeNull();
    expect(folds()[5].querySelector('app-campaign-distances-editor')).not.toBeNull();
    expect(folds()[6].querySelector('app-campaign-gear-editor')).not.toBeNull();
    expect(folds()[7].querySelector('app-hit-locations-editor')).not.toBeNull();
    expect(folds()[8].querySelector('app-campaign-initiative-editor')).not.toBeNull();
    expect(folds()[9].querySelector('a')?.getAttribute('href')).toBe('/campaign/sheet-designer');
    expect(folds()[10].querySelector('app-campaign-states-editor')).not.toBeNull();
    expect(folds()[11].querySelector('app-campaign-tests-editor')).not.toBeNull();
    expect(folds()[12].querySelector('app-campaign-time-editor')).not.toBeNull();
    expect(folds()[13].querySelector('app-campaign-creatures-editor')).not.toBeNull();
    expect(folds()[14].querySelector('app-campaign-table-projects-editor')).not.toBeNull();
    expect(folds()[9].querySelector('.hint + a.button')?.textContent?.trim()).toBe(
      'Sheet designer',
    );
    expect(folds().map((d) => d.open)).toEqual(Array(15).fill(false));
    (folds()[8].querySelector('summary') as HTMLElement).click();
    expect(folds().map((d) => d.open)).toEqual(Array.from({ length: 15 }, (_, i) => i === 8));
  });

  it("has the campaign's Discord channel, then its tools on the board, its walls and doors and the safety card, before its files, saying in its heading how it is", () => {
    const { fixture, root } = create();
    const fold = () => root.querySelector<HTMLDetailsElement>('details.fold.discord');
    const status = () => fold()?.querySelector('.fold-status')?.textContent?.trim();
    expect(fold()?.previousElementSibling?.tagName).toBe('APP-CAMPAIGN-PICTURE-EDITOR');
    const tools = fold()?.nextElementSibling;
    expect(tools?.classList).toContain('tools');
    expect(tools?.querySelector('h2')?.textContent).toBe('Tools on the board');
    expect(tools?.querySelector('app-campaign-tools-editor')).not.toBeNull();
    const walls = tools?.nextElementSibling;
    expect(walls?.classList).toContain('walls');
    expect(walls?.querySelector('h2')?.textContent).toBe('Walls and doors');
    expect(walls?.querySelector('app-campaign-walls-editor')).not.toBeNull();
    const tokenPictures = walls?.nextElementSibling;
    expect(tokenPictures?.querySelector('h2')?.textContent).toBe('Token pictures');
    expect(tokenPictures?.querySelector('app-campaign-token-pictures-editor')).not.toBeNull();
    const atTable = tokenPictures?.nextElementSibling;
    expect(atTable?.classList).toContain('at-table');
    expect(atTable?.querySelector('h2')?.textContent).toBe('At the table');
    expect(atTable?.querySelector('app-campaign-safety-editor')).not.toBeNull();
    expect(atTable?.nextElementSibling?.classList).toContain('files');
    expect(fold()?.querySelector('app-campaign-discord-editor')).not.toBeNull();
    expect(status()).toBe('');
    const settings = {
      available: true,
      connected: false,
      stoppedAt: null,
      options: { handouts: true, turnPings: true },
      mentioned: [],
      written: [],
    } as unknown as DiscordSettings;

    discord.set(settings);
    fixture.detectChanges();
    expect(status()).toBe('not connected');
    discord.set({ ...settings, connected: true });
    fixture.detectChanges();
    expect(status()).toBe('connected');
    discord.set({ ...settings, connected: true, stoppedAt: '2026-12-11T20:00:00Z' });
    fixture.detectChanges();
    expect(status()).toBe('⚠ stopped');
    expect(fold()?.querySelector('.fold-status')?.classList).toContain('stopped');

    discord.set({ ...settings, available: false });
    fixture.detectChanges();
    expect(fold()).toBeNull();
  });

  it('opens again with the sections it was left with, in this browser tab', () => {
    const first = create();
    for (const i of [2, 4, 6]) {
      first.folds()[i].open = true;
      first.folds()[i].dispatchEvent(new Event('toggle'));
    }
    first.fixture.detectChanges();
    TestBed.resetTestingModule();

    expect(
      create()
        .folds()
        .map((d) => d.open),
    ).toEqual(Array.from({ length: 15 }, (_, i) => [2, 4, 6].includes(i)));
    expect(localStorage.getItem('rrpg.campaignView')).toBeNull();
  });

  it('links back to the board of the campaign the tab is in', () => {
    const { fixture, root } = create();
    (TestBed.inject(BoardStore).me as WritableSignal<SessionInfo | null>).set({
      sessionId: 's',
    } as SessionInfo);
    fixture.detectChanges();
    expect(root.querySelector('a[aria-label="Back to board"]')?.getAttribute('href')).toBe(
      '/board',
    );
  });

  describe('unsaved changes', () => {
    function withUnsavedName() {
      const made = create();
      const name = made.root.querySelector('input[aria-label="Campaign name"]') as HTMLInputElement;
      name.value = 'Dragons and more';
      name.dispatchEvent(new Event('input'));
      made.fixture.detectChanges();
      return made;
    }
    const guard = (page: CampaignPage) =>
      TestBed.runInInjectionContext(() =>
        unsavedChangesGuard(page, null as never, null as never, null as never),
      );

    /** Whether the browser would ask before the tab is closed or reloaded. */
    function unloadAsks(): boolean {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }

    it('lets the GM leave freely while everything is saved', () => {
      const { fixture } = create();
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
      expect(guard(fixture.componentInstance)).toBe(true);
      expect(TestBed.inject(ConfirmService).question()).toBeNull();
      expect(unloadAsks()).toBe(false);
    });

    it('asks before leaving with a section unsaved', async () => {
      const { fixture } = withUnsavedName();
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
      const confirm = TestBed.inject(ConfirmService);
      const stay = guard(fixture.componentInstance);
      expect(confirm.question()?.heading).toBe('Leave without saving the changes?');
      confirm.answer(false);
      await expect(stay).resolves.toBe(false);
    });

    it('has the browser ask before closing the tab with a section unsaved', () => {
      const { fixture } = withUnsavedName();
      fixture.detectChanges();
      expect(unloadAsks()).toBe(true);

      fixture.destroy();
      expect(unloadAsks()).toBe(false);
    });
  });
});
