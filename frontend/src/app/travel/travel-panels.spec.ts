import { Type, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { TRAVEL_TIMES, travelMap, travelSite, travelParty } from '../../testing/travel-map';
import { BoardStore } from '../core/board.store';
import { CampaignApiService } from '../core/campaign-api.service';
import { BUILT_IN_LIMITS, LimitsService } from '../core/limits';
import type {
  CampaignTableProject,
  CharacterSheet,
  ImportableToken,
  Token,
  TravelEncounter,
  TravelMap,
  TravelParty,
  TravelSite,
  TravelWay,
} from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
import { BoardJourney, Met, SuggestedWay, UnderWay } from '../pages/board/board-journey';
import { BoardTravel } from '../pages/board/board-travel';
import { EncountersPanel } from './encounters-panel';
import { ExploringPanel } from './exploring-panel';
import type { GoingAlong } from './going-along';
import { HexCard } from './hex-card';
import { hexFacts } from './hex-facts';
import { JourneyBar } from './journey-bar';
import { MetBar } from './met-bar';
import { NewTravelMapDialog } from './new-travel-map-dialog';
import { peopleIn } from './parties';
import { PartiesPanel } from './parties-panel';
import { boardActionsDouble } from '../../testing/board-actions';
import { SiteList } from './site-list';
import { SiteMovingBar } from './site-moving-bar';
import { SiteWindow } from './site-window';
import { SiteWindows } from './site-windows';
import { TravelPanel } from './travel-panel';
import { ViewTools } from './view-tools';
import { Route } from './travel-time';
import { TravelTimesPanel } from './travel-times-panel';
import { Land } from './land';

const cave = travelSite({
  id: 'cave',
  hex: 9,
  type: 'CAVE',
  name: 'Bear cave',
  playerText: 'A **dark** hole',
  gmText: 'Three bears',
  hidden: true,
});

function setup(
  fields: Partial<TravelMap> = {},
  {
    gm = true,
    projects = [] as CampaignTableProject[],
    tokens = [] as Token[],
    kept = [] as Token[],
  } = {},
) {
  const map = signal<TravelMap>({ ...travelMap(), sites: [travelSite(), cave], ...fields });
  const pickedHex = signal<number | null>(null);
  const facts = (hex: number | null) => (hex === null ? null : hexFacts(map(), hex));
  const picked = computed(() => facts(pickedHex()));
  const selected = signal<string | null>(null);
  const party = computed(
    () => map().parties.find(({ id }) => id === selected()) ?? map().parties[0],
  );
  const travel = {
    travel: map,
    pickedHex,
    picked,
    isGm: signal(gm),
    mayChange: signal(gm),
    here: computed(() => picked() ?? facts(party().hex)),
    party,
    severalParties: computed(() => map().parties.length > 1),
    pcs: signal<Token[]>(tokens),
    ownPcs: signal<Token[]>(gm ? tokens : tokens.slice(0, 1)),
    ownPeople: signal<Token[]>(gm ? [...tokens, ...kept] : tokens.slice(0, 1)),
    kept: signal<Token[]>(kept),
    peopleIn: (party: TravelParty) => peopleIn(map(), party, [...tokens, ...kept]),
    mapsOf: vi.fn((who: Token) => (who.id.startsWith('Lone') ? [] : ['Old mill'])),
    addableTo: vi.fn((_party: TravelParty): ImportableToken[] => []),
    addFromMaps: vi.fn(),
    selectParty: vi.fn((id: string) => selected.set(id)),
    addParty: vi.fn(),
    removeParty: vi.fn(),
    joinParty: vi.fn(),
    waitForTime: vi.fn(),
    setPartyHidden: vi.fn(),
    placing: signal<{ siteId: string } | null>(null),
    openSites: signal<TravelSite[]>([]),
    newSiteId: signal<string | null>(null),
    depthOf: () => 0,
    centerOf: () => ({ x: 200, y: 200 }),
    placeParty: vi.fn(),
    placeSite: vi.fn(),
    startPlacing: vi.fn(),
    showSite: vi.fn(),
    open: vi.fn(),
    close: vi.fn(),
    flush: vi.fn(),
    bringToFront: vi.fn(),
    editSite: vi.fn(),
    typeSite: vi.fn(),
    unsavedOf: () => ({ gmText: 'Four bears' }),
    heldOf: () => null,
    unsavedWhy: () => 'away',
    settleUnsaved: vi.fn(),
    setSiteHidden: vi.fn(),
    deleteSite: vi.fn(),
    setExploredAround: vi.fn(),
    setTimes: vi.fn(),
    setEncounters: vi.fn(),
    setPartyLook: vi.fn(),
    setPartyPicture: vi.fn(),
  };
  const journey = {
    way: signal<TravelWay>('FOOT'),
    asked: signal(false),
    lookedAt: signal<SuggestedWay | null>(null),
    route: signal<Route | null>(null),
    breakdown: signal<{ land: string; hexes: number; minutes: number }[]>([]),
    km: signal(20),
    guesses: signal(false),
    arrival: signal<string | null>(null),
    nightFalls: signal(false),
    untilNightfall: signal<Route | null>(null),
    shownToPlayers: signal(true),
    mayTravel: signal(true),
    maySuggest: signal(!gm),
    underWay: signal<UnderWay | null>(null),
    met: signal<Met | null>(null),
    stopThere: vi.fn(),
    ignore: vi.fn(),
    leave: vi.fn(),
    takeEveryoneToMet: vi.fn(),
    suggestions: signal<SuggestedWay[]>([]),
    mySuggestion: signal<SuggestedWay | null>(null),
    go: vi.fn(),
    halt: vi.fn(),
    suggest: vi.fn(),
    dismiss: vi.fn(),
    look: vi.fn(),
    takeEveryone: vi.fn(),
    goingAlong: vi.fn(
      (_mapId: string, _departure: string, _hex: number | null): GoingAlong[] => [],
    ),
  };
  const store = {
    maySaveTexts: () => true,
    unsavedIds: () => new Set(['cave']),
    boardOfGm: signal(true),
    isGm: signal(gm),
    me: signal({ participantId: 'p1', sessionId: 's1' }),
    board: signal<Partial<Record<'maps' | 'rests' | 'resources', unknown[]>>>({
      maps: [
        { id: 'm1', name: 'Land' },
        { id: 'm2', name: 'The cave' },
      ],
    }),
    activeMapId: signal('m1'),
    sheets: signal<Partial<CharacterSheet>[]>([]),
    selectMap: vi.fn(),
    requireSessionId: () => 's1',
  };
  const api = { tableProjects: vi.fn(() => of(projects)) };
  const actions = {
    ...boardActionsDouble(),
    openSheetWindow: vi.fn(),
    loadTokenImages: async () => [],
    imageUrl: (id: string) => id,
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardTravel, useValue: travel },
      { provide: BoardJourney, useValue: journey },
      { provide: BoardStore, useValue: store },
      { provide: BoardActions, useValue: actions },
      { provide: CampaignApiService, useValue: api },
    ],
  });
  const show = <T>(component: Type<T>, inputs: Record<string, unknown> = {}) => {
    const fixture = TestBed.createComponent(component);
    Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const button = (name: string) =>
      [...host.querySelectorAll('button')].find(
        (b) => (b.getAttribute('aria-label') ?? b.textContent)?.trim() === name,
      );
    return { fixture, host, button };
  };
  return { travel, journey, actions, api, store, show };
}

const BOARD = { view: { x: 0, y: 0, scale: 1, width: 800, height: 600 } };

describe('TravelPanel', () => {
  it('gives the GM the tools, and says how to begin', () => {
    const { show } = setup();
    const { fixture, host, button } = show(TravelPanel, { tool: 'select' });
    expect(host.textContent).toContain('click where the party starts');
    expect(host.querySelector('.tool-caption')).toBeNull();
    button('Mark as explored')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.tool()).toBe('explore');
    expect(host.querySelector('.tool-caption')!.textContent).toContain('show them to the players');
  });

  it('shows where the party is, with the GM’s notes on its site', () => {
    const parties = [travelParty({ hex: 9, name: 'The Few' })];
    const { host } = setup({ parties }).show(TravelPanel, { tool: 'select' });
    const here = host.querySelector('.here')!.textContent;
    expect(here).toContain('Bear cave');
    expect(here).toContain('In this hex: The Few');
    expect(here).toContain('Three bears');
  });

  it('gives a player no tools', () => {
    const { host, button } = setup({}, { gm: false }).show(TravelPanel, { tool: 'select' });
    expect(host.textContent).toContain('Click a hex to read about it');
    expect(button('Mark as explored')).toBeUndefined();
  });
});

describe('ViewTools', () => {
  it('has the compass, the ruler and Fit view, for everybody', () => {
    const { fixture, button } = setup({}, { gm: false }).show(ViewTools, { tool: 'ruler' });
    const fits = vi.fn();
    fixture.componentInstance.fitView.subscribe(fits);
    expect(button('Ruler')!.getAttribute('aria-pressed')).toBe('true');
    button('Travel')!.click();
    expect(fixture.componentInstance.tool()).toBe('select');
    button('Fit view')!.click();
    expect(fits).toHaveBeenCalledOnce();
  });

  it('calls it Pan while painting, as it picks no hex there', () => {
    const { button } = setup().show(ViewTools, { tool: 'land', painting: true });
    expect(button('Travel')).toBeUndefined();
    expect(button('Pan')!.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('HexCard', () => {
  it('shows nothing until a hex is picked, then lets the GM start there', () => {
    const { travel, show } = setup();
    const { fixture, host, button } = show(HexCard, BOARD);
    expect(host.querySelector('.box')).toBeNull();
    travel.pickedHex.set(3);
    fixture.detectChanges();
    expect(host.textContent).toContain('Plain');
    expect(host.textContent).toContain('have not explored it');
    button('Start here')!.click();
    expect(travel.placeParty).toHaveBeenCalledWith(3);
    button('+ Site')!.click();
    expect(travel.placeSite).toHaveBeenCalledWith(3);
    button('Close')!.click();
    expect(travel.pickedHex()).toBeNull();
  });

  it('shows a site’s text, leaving the GM’s notes to the section', () => {
    const { travel, show } = setup({ parties: [travelParty({ hex: 1 })] });
    travel.pickedHex.set(9);
    const { host, button } = show(HexCard, BOARD);
    expect(host.querySelector('.md strong')!.textContent).toBe('dark');
    expect(host.textContent).toContain('hidden from players');
    expect(host.textContent).not.toContain('Three bears');
    expect(button('Place here')).toBeDefined();
    button('Open site')!.click();
    expect(travel.open).toHaveBeenCalledWith('cave');
  });

  it('only tells a player about the hex', () => {
    const { travel, show } = setup({}, { gm: false });
    travel.pickedHex.set(3);
    const { host, button } = show(HexCard, BOARD);
    expect(button('Start here')).toBeUndefined();
    expect(button('+ Site')).toBeUndefined();
    expect(host.textContent).not.toContain('The players');
  });
});

describe('SiteList', () => {
  it('lists the sites by name, to open, hide and delete', () => {
    const { travel, show } = setup();
    const { host, button } = show(SiteList);
    const rows = [...host.querySelectorAll('li')];
    expect(rows.map((r) => r.querySelector('.name')!.textContent)).toEqual(['Bear cave', 'Weis']);
    expect(rows.map((r) => !!r.querySelector('app-unsaved-mark'))).toEqual([true, false]);
    rows[0].dispatchEvent(new MouseEvent('dblclick'));
    expect(travel.open).toHaveBeenCalledExactlyOnceWith('cave');
    button('Stop hiding Bear cave')!.click();
    expect(travel.setSiteHidden).toHaveBeenCalledWith('cave', false);
    button('Hide Weis')!.click();
    expect(travel.setSiteHidden).toHaveBeenCalledWith('weis', true);
    button('Delete Weis')!.click();
    expect(travel.deleteSite).toHaveBeenCalledWith('weis');
  });

  it('shows a site on the map with a click, which its buttons are not', () => {
    const { travel, show } = setup();
    const { host, button } = show(SiteList);
    button('Hide Weis')!.click();
    button('Delete Weis')!.click();
    expect(travel.showSite).not.toHaveBeenCalled();
    host.querySelector<HTMLElement>('li')!.click();
    expect(travel.showSite).toHaveBeenCalledExactlyOnceWith('cave');
  });

  it('tells the GM where to add a site while there is none', () => {
    const { show } = setup({ sites: [] });
    expect(show(SiteList).host.textContent).toContain('Add one with Sites in Paint');
  });

  it('gives a player the sites alone', () => {
    const { show } = setup({ sites: [] }, { gm: false });
    const { host } = show(SiteList);
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(host.textContent).toContain('No sites found yet');
  });
});

describe('SiteMovingBar', () => {
  it('says where the next click takes the site being moved, and cancels', () => {
    const { travel, show } = setup();
    const { fixture, host, button } = show(SiteMovingBar);
    expect(host.querySelector('.board-notice')).toBeNull();
    travel.placing.set({ siteId: 'cave' });
    fixture.detectChanges();
    expect(host.textContent).toContain('Click where Bear cave moves to');
    button('Cancel')!.click();
    expect(travel.placing()).toBeNull();
  });
});

describe('SiteWindow', () => {
  function open(editable: boolean, site = cave) {
    const { show } = setup();
    const maps = [{ id: 'm2', name: 'The cave' }];
    const shown = show(SiteWindow, { site, editable, maps });
    const changed = vi.fn();
    shown.fixture.componentInstance.changed.subscribe(changed);
    const hiddenChanged = vi.fn();
    shown.fixture.componentInstance.hiddenChanged.subscribe(hiddenChanged);
    const typed = vi.fn();
    shown.fixture.componentInstance.typed.subscribe(typed);
    return { ...shown, changed, typed, hiddenChanged };
  }

  it('lets the GM change everything about the site', () => {
    const { host, button, changed, typed, hiddenChanged } = open(true);
    const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string) => {
      field.value = text;
      field.dispatchEvent(new Event('input'));
    };
    type(host.querySelector<HTMLInputElement>('input[type=text]')!, 'Wolf cave');
    expect(typed).toHaveBeenLastCalledWith({ name: 'Wolf cave' });
    const [players, gm] = host.querySelectorAll('textarea');
    type(players, 'A hole');
    expect(typed).toHaveBeenLastCalledWith({ playerText: 'A hole' });
    type(gm, 'Wolves');
    expect(typed).toHaveBeenLastCalledWith({ gmText: 'Wolves' });
    button('Ruin')!.click();
    expect(changed).toHaveBeenLastCalledWith({ type: 'RUIN' });
    host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    expect(hiddenChanged).toHaveBeenCalledExactlyOnceWith(false);
    const select = host.querySelector('select')!;
    select.value = 'm2';
    select.dispatchEvent(new Event('change'));
    expect(changed).toHaveBeenLastCalledWith({ localMapId: 'm2' });
  });

  it.each(['', 'Cave'])('calls a site named "%s" by its new kind, as it has no name', (name) => {
    const { fixture, host, button, changed } = open(true, { ...cave, name });
    button('Ruin')!.click();
    expect(changed).toHaveBeenLastCalledWith({ type: 'RUIN', name: '' });
    fixture.componentRef.setInput('site', { ...cave, type: 'RUIN', name: 'Ruin' }); // the answer
    fixture.detectChanges();
    const field = host.querySelector<HTMLInputElement>('input[type=text]')!;
    expect([field.value, field.placeholder]).toEqual(['', 'Ruin']);
  });

  it('keeps the name the GM gave a site as it becomes another kind', () => {
    const { button, changed } = open(true, { ...cave, name: 'Wolf cave' });
    button('Ruin')!.click();
    expect(changed).toHaveBeenLastCalledWith({ type: 'RUIN' });
  });

  it('keeps what is being typed when the server answers with what it was', () => {
    const { fixture, host } = open(true);
    const name = host.querySelector<HTMLInputElement>('input[type=text]')!;
    name.value = 'Wolf';
    name.dispatchEvent(new Event('input'));
    fixture.componentRef.setInput('held', { name: 'Wolf' });
    fixture.componentRef.setInput('site', { ...cave, name: 'Wo' });
    fixture.detectChanges();
    expect(name.value).toBe('Wolf');
  });

  it('keeps the name another GM gave it after this one emptied it, as its kind is changed', () => {
    const { fixture, host } = open(true);
    const name = host.querySelector<HTMLInputElement>('input[type=text]')!;
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    name.value = '';
    name.dispatchEvent(new Event('input'));
    fixture.componentRef.setInput('site', { ...cave, name: 'Theirs' });
    fixture.detectChanges();
    expect(name.value).toBe('Theirs');
    host.querySelector<HTMLButtonElement>('.kinds button[aria-pressed=false]')!.click();
    expect(changed).toHaveBeenCalledExactlyOnceWith({ type: expect.any(String) });
  });

  it('keeps the name another GM gave it while the emptied one is not saved, as its kind is changed', () => {
    const { fixture, host } = open(true);
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    fixture.componentRef.setInput('unsaved', { name: '' });
    fixture.componentRef.setInput('site', { ...cave, name: 'Theirs' });
    fixture.detectChanges();
    expect(host.querySelector<HTMLInputElement>('input[type=text]')!.value).toBe('');
    host.querySelector<HTMLButtonElement>('.kinds button[aria-pressed=false]')!.click();
    expect(changed).toHaveBeenCalledExactlyOnceWith({ type: expect.any(String) });
  });

  it('goes to the site’s own map, once it has one', () => {
    expect(open(true).button('Go to map')).toBeUndefined();
    TestBed.resetTestingModule();
    const { fixture, button } = open(true, { ...cave, localMapId: 'm2' });
    const asked = vi.fn();
    fixture.componentInstance.mapRequested.subscribe(asked);
    button('Go to map')!.click();
    expect(asked).toHaveBeenCalledWith('m2');
  });

  it('is only to read for a player', () => {
    const { host } = open(false, { ...cave, gmText: undefined, hidden: false });
    expect(host.querySelector('input, textarea, select')).toBeNull();
    expect(host.textContent).toContain('Cave');
    expect(host.querySelector('.md')!.textContent).toContain('A dark hole');
    expect(host.textContent).not.toContain('Only for you');
  });
});

describe('SiteWindows', () => {
  it('shows a window for each site open, wired to the page', () => {
    const { travel, store, show } = setup();
    travel.openSites.set([{ ...cave, localMapId: 'm2' }]);
    const { host, button } = show(SiteWindows);
    expect([...host.querySelectorAll('option')].map((o) => o.textContent!.trim())).toEqual([
      'None',
      'The cave',
    ]);
    button('Go to map')!.click();
    expect(store.selectMap).toHaveBeenCalledWith('m2');
    button('Discard')!.click();
    expect(travel.settleUnsaved).toHaveBeenCalledWith('cave', 'discard');
    button('Move')!.click();
    expect(travel.startPlacing).toHaveBeenCalledWith('cave');
    button('Delete site')!.click();
    expect(travel.deleteSite).toHaveBeenCalledWith('cave');
    button('Close site')!.click();
    expect(travel.close).toHaveBeenCalledWith('cave');
  });

  it('shows no editor on the board of the players, until that of the GM is loaded', () => {
    const { travel, store, show } = setup();
    travel.openSites.set([cave]);
    store.boardOfGm.set(false);
    const { host, fixture } = show(SiteWindows);
    expect(host.querySelector('app-site-window')).toBeNull();
    store.boardOfGm.set(true);
    fixture.detectChanges();
    expect(host.querySelector('app-site-window')).not.toBeNull();
  });
});

describe('ExploringPanel', () => {
  it('sets how far around a party is explored', () => {
    const { travel, show } = setup({
      rules: { exploredAround: 2, times: TRAVEL_TIMES, encounters: [] },
    });
    const { host } = show(ExploringPanel);
    const radios = [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(radios.findIndex((r) => r.checked)).toBe(2);
    radios[3].click();
    expect(travel.setExploredAround).toHaveBeenCalledWith(3);
  });
});

/** The Parties section with the first party's name and picture open to change. */
function edited(show: ReturnType<typeof setup>['show']): HTMLElement {
  const { host, button, fixture } = show(PartiesPanel);
  button('Edit The party')!.click();
  fixture.detectChanges();
  return host;
}

describe('PartiesPanel', () => {
  const pc = (id: string) =>
    ({ id, label: id, color: '#fff', type: 'PC', characterId: `c-${id}` }) as Token;
  const tokens = [pc('Tove'), pc('Bo')];
  const scouts = travelParty({
    ...{ id: 'scouts', name: 'Scouts', hex: 3, behind: 7200, members: ['c-Bo'] },
  });
  const patrol = travelParty({ id: 'patrol', kind: 'NPC', name: 'Patrol', hidden: true });
  const alone = [travelParty({ hex: 0 })];
  const parties = [...alone, scouts, patrol];
  const nights = [{ name: 'Night', heals: true }];
  const rowOf = (host: HTMLElement, name: string) =>
    [...host.querySelectorAll('li')].find((li) =>
      li.querySelector('.name')!.textContent!.includes(name),
    )!;

  it('has one party with its PCs’ sheets and its rest, and nothing to select', () => {
    const { show, actions, store, travel } = setup({ parties: alone }, { tokens });
    store.board.update((board) => ({ ...board, rests: nights }));
    const { host, button } = show(PartiesPanel);
    button('Tove')!.click();
    expect(actions.openSheetWindow).toHaveBeenCalledWith('Tove');
    expect(button('Night')!.title).toContain('Night for Tove, Bo');
    expect(host.querySelector('.selected, select, [aria-pressed]')).toBeNull();
    expect(button('Delete The party')).toBeUndefined();
    const name = edited(show).querySelector<HTMLInputElement>('input[maxlength="60"]')!;
    name.value = 'The Few';
    name.dispatchEvent(new Event('change'));
    expect(travel.setPartyLook).toHaveBeenCalledWith('m1', { name: 'The Few' });
  });

  it('selects a party, which then rests, and lets one behind wait', () => {
    const { show, travel, store } = setup({ parties }, { tokens });
    store.board.update((board) => ({ ...board, rests: nights }));
    const { host, button, fixture } = show(PartiesPanel);
    expect(rowOf(host, 'Scouts').textContent).toContain('1 PC');
    expect(button('Bo')).toBeUndefined();
    expect(button('Night')!.title).toContain('Night for Tove:');
    button('Scouts')!.click();
    fixture.detectChanges();
    expect(travel.selectParty).toHaveBeenCalledWith('scouts', true);
    expect(rowOf(host, 'Scouts').classList).toContain('selected');
    expect(button('Night')!.title).toContain('Night for Bo:');
    expect(rowOf(host, 'Scouts').textContent).toContain('2 hours behind');
    button('Wait')!.click();
    expect(travel.waitForTime).toHaveBeenCalledWith(scouts);
  });

  it('moves a PC to another party, but not to one of NPCs', () => {
    const { show, travel } = setup({ parties }, { tokens });
    travel.selectParty('scouts');
    const { host } = show(PartiesPanel);
    const select = host.querySelector<HTMLSelectElement>('[aria-label="The party Bo is in"]')!;
    expect(select.value).toBe('scouts');
    expect([...select.options].map((option) => option.value)).toEqual(['m1', 'scouts']);
    select.value = 'm1';
    select.dispatchEvent(new Event('change'));
    expect(travel.joinParty).toHaveBeenCalledWith([tokens[1]], parties[0]);
  });

  it('shows NPCs to the players and deletes a party', () => {
    const { show, travel } = setup({ parties }, { tokens });
    const { host, button } = show(PartiesPanel);
    expect(rowOf(host, 'Patrol').textContent).toContain('Not on the map yet');
    button('Stop hiding Patrol')!.click();
    expect(travel.setPartyHidden).toHaveBeenCalledWith(patrol, false);
    expect(button('Hide Scouts')).toBeUndefined();
    button('Delete Scouts')!.click();
    expect(travel.removeParty).toHaveBeenCalledWith(scouts);
  });

  describe('with NPCs kept in them', () => {
    const npc = (id: string, more: Partial<Token> = {}) =>
      ({ ...pc(id), type: 'NPC', revealed: false, ...more }) as Token;
    const orcs = { ...patrol, members: ['c-Orc', 'c-Lone orc'] };
    const kept = [npc('Guide'), npc('Orc'), npc('Lone orc')];
    const tokensOf = (host: HTMLElement) =>
      [...host.querySelectorAll('.person .sheet')].map((name) => name.textContent!.trim());

    it('shows one in the players’ party when its eye is opened, and never one of a party of NPCs', () => {
      const { show, actions, travel } = setup({ parties: [parties[0], orcs] }, { tokens, kept });
      const { host, button, fixture } = show(PartiesPanel);
      expect(tokensOf(host)).toEqual(['Tove', 'Bo', 'Guide']);
      button('Show Guide')!.click();
      expect(actions.setTokenRevealed).toHaveBeenCalledWith('Guide', true);
      expect(rowOf(host, 'Patrol').textContent).toContain('2 NPCs');
      travel.selectParty('patrol');
      fixture.detectChanges();
      expect(tokensOf(host)).toEqual(['Orc', 'Lone orc']);
      expect(button('Show Orc')).toBeUndefined();
    });

    it('takes out who is on another map, and deletes who is not, saying which', () => {
      const { show, actions, travel } = setup({ parties: [parties[0], orcs] }, { tokens, kept });
      travel.selectParty('patrol');
      const { button } = show(PartiesPanel);
      expect(button('Take Orc out of Patrol')!.title).toContain('It stays on Old mill');
      button('Delete Lone orc and its sheet')!.click();
      expect(actions.removeToken).toHaveBeenCalledExactlyOnceWith('Lone orc');
      expect(button('Delete Patrol')!.title).toBe('Delete Patrol and the NPC that is only in it');
    });

    it('keeps a PC that a player controls in some party, and one that nobody does not', () => {
      const bo = { ...pc('Bo'), ownerParticipantId: 'p2' };
      const { show } = setup({ parties: alone }, { kept: [bo, pc('Cy')] });
      const { button } = show(PartiesPanel);
      expect(button('Edit Bo')).toBeDefined();
      expect(button('Take Bo out of The party')).toBeUndefined();
      expect(button('Take Cy out of The party')).toBeDefined();
    });

    it('edits one in its row, with its party but no height', () => {
      const { show, travel } = setup({ parties }, { tokens, kept });
      const { host, button, fixture } = show(PartiesPanel);
      button('Edit Guide')!.click();
      fixture.detectChanges();
      const editor = host.querySelector('app-selected-token-panel')!;
      expect(editor.textContent).toContain('Edit Guide (NPC)');
      expect(editor.querySelector('[name=elevation]')).toBeNull();
      const select = editor.previousElementSibling!.querySelector('select')!;
      select.value = 'patrol';
      select.dispatchEvent(new Event('change'));
      expect(travel.joinParty).toHaveBeenCalledWith([kept[0]], patrol);
    });

    it('tells their hit points and who is hurt where the campaign keeps Total HP', () => {
      const { show, store, actions, travel } = setup(
        { parties: [parties[0], orcs] },
        { tokens, kept },
      );
      const hitPoints = { enabled: true, totalHpUsed: true };
      store.board.update((board) => ({ ...board, hitPoints, settings: {} }) as typeof board);
      store.sheets.set([{ tokenIds: ['Orc'], total: { max: 8, current: 3 } }]);
      const { host, fixture } = show(PartiesPanel);
      expect(actions.ensureSheets).toHaveBeenCalled();
      expect(rowOf(host, 'Patrol').textContent).toContain('2 NPCs, 1 hurt');
      travel.selectParty('patrol');
      fixture.detectChanges();
      expect(host.textContent).toContain('HP 3/8');
    });
  });

  describe('adding to the party selected', () => {
    const rat: ImportableToken = { id: 'rat', label: 'Rat', type: 'NPC', mapName: 'Old mill' };

    it('begins with those of other maps, who come as they are picked', () => {
      const { show, travel } = setup({ parties }, { tokens });
      travel.addableTo.mockReturnValue([rat]);
      const { host, button, fixture } = show(PartiesPanel);
      button('Add to The party')!.click();
      fixture.detectChanges();
      expect(host.querySelector('app-from-map-form')!.textContent).toContain('the same sheet');
      host.querySelectorAll<HTMLInputElement>('app-from-map-form input')[1].click();
      fixture.detectChanges();
      button('Add 1')!.click();
      expect(travel.addFromMaps).toHaveBeenCalledWith(parties[0], ['rat']);
      // The party has changed, and more can be added.
      travel.travel.update((land) => ({ ...land, parties: parties.map((p) => ({ ...p })) }));
      fixture.detectChanges();
      expect(host.querySelector('app-from-map-form')).not.toBeNull();
      button('Add to The party')!.click();
      fixture.detectChanges();
      expect(host.querySelector('app-from-map-form')).toBeNull();
    });

    it('begins with a new one when nobody can come, for a party of NPCs an NPC', async () => {
      const { show, travel, actions } = setup({ parties }, { tokens });
      travel.selectParty('patrol');
      const { host, button, fixture } = show(PartiesPanel);
      button('Add to Patrol')!.click();
      fixture.detectChanges();
      expect(button('New PC')).toBeUndefined();
      expect(button('Copy from map')!.disabled).toBe(true);
      const form = host.querySelector('app-add-token-panel')!;
      expect(form.textContent).toContain('New NPC');
      expect(form.textContent).toContain('never told who is in a party of NPCs');
      actions.addToken.mockResolvedValue(['Orc']);
      const name = form.querySelector<HTMLInputElement>('input[aria-label="Name"]')!;
      name.value = 'Orc';
      name.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      form.querySelector<HTMLButtonElement>('.actions .primary')!.click();
      await fixture.whenStable();
      fixture.detectChanges();
      const added = { type: 'NPC', label: 'Orc', partyId: 'patrol' };
      expect(actions.addToken).toHaveBeenCalledWith(expect.objectContaining(added));
      expect(form.querySelector('[role=status]')!.textContent).toContain('Added Orc');
    });
  });

  it('makes a party with a name and the PCs ticked, or one of NPCs', () => {
    const { show, travel } = setup({ parties: alone }, { tokens });
    const { host, button, fixture } = show(PartiesPanel);
    const name = (value: string) => {
      const field = host.querySelector<HTMLInputElement>('input[name="name"]')!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    button('+ Party')!.click();
    fixture.detectChanges();
    expect(button('Add')!.disabled).toBe(true);
    name(' Scouts ');
    const [tove, bo] = host.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    tove.click();
    bo.click();
    tove.click();
    button('Add')!.click();
    fixture.detectChanges();
    expect(travel.addParty).toHaveBeenLastCalledWith('PLAYERS', 'Scouts', ['c-Bo']);
    button('+ NPC party')!.click();
    fixture.detectChanges();
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
    name('Patrol');
    button('Add')!.click();
    expect(travel.addParty).toHaveBeenLastCalledWith('NPC', 'Patrol', []);
  });

  it('offers no more parties than a map may have', () => {
    const many = Array.from({ length: 20 }, (_, i) => travelParty({ id: `p${i}` }));
    const { button } = setup({ parties: many }).show(PartiesPanel);
    expect(button('+ Party')!.disabled).toBe(true);
    expect(button('+ NPC party')!.title).toContain('at most 20');
  });

  it('is only to read for a player, who opens the sheet of their own PC and edits it', () => {
    const { show, store } = setup({ parties }, { tokens, gm: false });
    store.board.update((board) => ({ ...board, rests: nights }));
    const { host, button } = show(PartiesPanel);
    expect(button('Tove')).toBeDefined();
    expect(button('Bo')).toBeUndefined();
    expect(host.textContent).toContain('Bo');
    expect(button('Edit Tove')).toBeDefined();
    expect(button('Edit Bo')).toBeUndefined();
    expect(host.querySelectorAll('button')).toHaveLength(2);
    expect(host.querySelector('select')).toBeNull();
  });
});

describe('the lengths and sizes the server takes', () => {
  it('bound the party’s name and how large a map may be', () => {
    TestBed.overrideProvider(LimitsService, {
      useValue: {
        limits: signal({ ...BUILT_IN_LIMITS, partyNameLength: 7, travelMapHexes: 40 }),
      },
    });
    const { show } = setup();
    expect(edited(show).querySelector('input[maxlength="7"]')).not.toBeNull();
    const { host, button, fixture } = show(NewTravelMapDialog);
    const columns = host.querySelector<HTMLInputElement>('input[name="columns"]')!;
    expect(columns.max).toBe('40');
    expect(host.textContent).toContain('5 to 40 each way');
    columns.value = '41';
    columns.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(button('Make map')!.disabled).toBe(true);
  });
});

describe('a new travel map', () => {
  it('is suggested no larger than the server takes', () => {
    TestBed.overrideProvider(LimitsService, {
      useValue: { limits: signal({ ...BUILT_IN_LIMITS, travelMapHexes: 25 }) },
    });
    const { host, button } = setup().show(NewTravelMapDialog);
    expect(host.querySelector<HTMLInputElement>('input[name="columns"]')!.value).toBe('25');
    expect(host.querySelector<HTMLInputElement>('input[name="rows"]')!.value).toBe('20');
    expect(button('Make map')!.disabled).toBe(false);
  });
});

describe('Land.changed', () => {
  it('changes only what the event names', () => {
    const before = { ...travelMap(), sites: [travelSite(), cave] };
    const after = Land.changed(before, {
      explored: [3, 9],
      sites: [{ ...cave, hidden: false }],
      sitesGone: ['weis'],
    });
    expect(Land.of(after).isExplored(9)).toBe(true);
    expect(Land.of(before).isExplored(9)).toBe(false);
    expect(after.sites).toEqual([{ ...cave, hidden: false }]);
    expect(after.parties).toBe(before.parties);
    expect(Land.of(Land.changed(after, { unexplored: [9] })).isExplored(9)).toBe(false);
    expect(Land.changed(before, {})).toBe(before);
  });
});

/** Two hexes on foot, 4 h 30 min in all. */
const ROUTE: Route = { way: 'FOOT', from: 0, hexes: [1, 2], minutes: [120, 150] };
const ALICE: SuggestedWay = {
  participantId: 'p1',
  partyId: 'm1',
  party: travelParty({ hex: 0 }),
  hexes: [1, 2],
  way: 'FOOT',
  name: 'Alice',
  color: '#ff0000',
  route: ROUTE,
};

describe('the way to the hex picked', () => {
  function card(options: { gm?: boolean } = {}, change: (j: Journey) => void = () => undefined) {
    const all = setup({ parties: [travelParty({ hex: 0 })] }, options);
    all.travel.pickedHex.set(2);
    all.journey.asked.set(true);
    all.journey.route.set(ROUTE);
    change(all.journey);
    const shown = all.show(HexCard, BOARD);
    return { ...all, ...shown, text: () => shown.host.textContent!.replace(/\s+/g, ' ') };
  }
  type Journey = ReturnType<typeof setup>['journey'];

  it('tells the GM how long it takes, and travels it, whole or until nightfall', () => {
    const part = { ...ROUTE, hexes: [1], minutes: [120] };
    const { text, button, journey } = card({}, (j) => {
      j.arrival.set('Day 4 · 19:30 (night)');
      j.nightFalls.set(true);
      j.untilNightfall.set(part);
      j.breakdown.set([
        { land: 'Plain', hexes: 1, minutes: 120 },
        { land: 'Hills', hexes: 1, minutes: 150 },
      ]);
    });
    expect(text()).toContain('4 h 30 min · 2 hexes on foot');
    expect(text()).toContain('20 km · arrives Day 4 · 19:30 (night)');
    expect(text()).toContain('Night falls on the way.');
    expect(text()).toContain('Hills × 1 2 h 30 min');
    button('Travel')!.click();
    expect(journey.go).toHaveBeenLastCalledWith(ROUTE);
    button('Until nightfall')!.click();
    expect(journey.go).toHaveBeenLastCalledWith(part);
    expect(button('Place here')).toBeDefined();
    expect(button('Suggest this way')).toBeUndefined();
  });

  it('has no Travel on a map the players do not see, nor while the party is under way', () => {
    const hidden = card({}, (j) => j.shownToPlayers.set(false));
    expect(hidden.button('Travel')).toBeUndefined();
    expect(hidden.text()).toContain('The map is hidden from the players');
    TestBed.resetTestingModule();
    expect(card({}, (j) => j.underWay.set({ hexes: 1, of: 2 })).button('Travel')).toBeUndefined();
  });

  it('says when there is none', () => {
    expect(card({}, (j) => j.route.set(null)).text()).toContain('No way there on foot.');
    TestBed.resetTestingModule();
    const boat = card({}, (j) => {
      j.route.set(null);
      j.way.set('BOAT');
    });
    expect(boat.text()).toContain('No way there by boat.');
  });

  it('is only sent to the others when a player suggests it', () => {
    const { text, button, journey } = card({ gm: false }, (j) => j.guesses.set(true));
    expect(text()).toContain('About 4 h 30 min');
    expect(text()).toContain('Unexplored hexes are counted as plain.');
    expect(button('Travel')).toBeUndefined();
    expect(journey.suggest).not.toHaveBeenCalled();
    button('Suggest this way')!.click();
    expect(journey.suggest).toHaveBeenCalledWith(ROUTE);
  });

  it('says whose suggestion it is, and when that cannot be gone', () => {
    expect(card({}, (j) => j.lookedAt.set(ALICE)).text()).toContain('Alice suggests this way.');
    TestBed.resetTestingModule();
    const other = card({}, (j) => j.lookedAt.set({ ...ALICE, route: null }));
    expect(other.text()).toContain('It cannot be gone like that; this is the quickest.');
  });
});

describe('JourneyPanel, in the Travel section', () => {
  const parties = [travelParty({ hex: 0 })];

  it('chooses how the party travels once it is on the map', () => {
    const { show, journey } = setup({ parties });
    const { host } = show(TravelPanel, { tool: 'select' });
    host.querySelectorAll<HTMLInputElement>('app-segmented-control input')[1].click();
    expect(journey.way()).toBe('BOAT');
    TestBed.resetTestingModule();
    const none = setup().show(TravelPanel, { tool: 'select' });
    expect(none.host.querySelector('app-segmented-control')).toBeNull();
  });

  it('shows the GM what the players suggest, to look at or dismiss', () => {
    const { show, journey } = setup({ parties });
    const bo = { ...ALICE, participantId: 'p2', name: 'Bo', way: 'BOAT' as const, route: null };
    journey.suggestions.set([ALICE, bo]);
    const { host, button } = show(TravelPanel, { tool: 'select' });
    expect(host.textContent).toContain('Alice: 2 hexes, 4 h 30 min');
    expect(host.textContent).toContain('Bo: 2 hexes by boat, not possible that way');
    button('Show')!.click();
    expect(journey.look).toHaveBeenCalledWith(ALICE);
    button('Dismiss the suggestion of Bo')!.click();
    expect(journey.dismiss).toHaveBeenCalledWith('p2');
  });

  it('shows a player their own suggestion, to remove', () => {
    const { show, journey } = setup({ parties }, { gm: false });
    journey.mySuggestion.set(ALICE);
    const { button } = show(TravelPanel, { tool: 'select' });
    button('Remove my suggestion')!.click();
    expect(journey.dismiss).toHaveBeenCalledWith();
  });

  it('says whom each suggestion is for while there are several parties', () => {
    const scouts = travelParty({ id: 'scouts', name: 'Scouts', hex: 3 });
    const { show, journey } = setup({ parties: [...parties, scouts] });
    journey.suggestions.set([{ ...ALICE, partyId: 'scouts', party: scouts }]);
    const { host } = show(TravelPanel, { tool: 'select' });
    expect(host.textContent).toContain('Alice: Scouts, 2 hexes, 4 h 30 min');
  });
});

describe('the card, with several parties', () => {
  const scouts = travelParty({ id: 'scouts', name: 'Scouts', hex: 3 });
  const patrol = travelParty({ id: 'patrol', kind: 'NPC', name: 'Patrol', hex: 3, hidden: true });

  it('says whom it places, and selects a party in the hex', () => {
    const { show, travel, journey } = setup({ parties: [travelParty({ hex: 0 }), scouts, patrol] });
    travel.pickedHex.set(3);
    journey.asked.set(true);
    journey.route.set(ROUTE);
    const { host, button, fixture } = show(HexCard, BOARD);
    expect(host.textContent).toContain('In this hex: Patrol (hidden from players)');
    expect(button('Place The party here')).toBeDefined();
    button('Select Scouts')!.click();
    fixture.detectChanges();
    expect(travel.selectParty).toHaveBeenCalledWith('scouts');
    expect(button('Place Scouts here')).toBeUndefined(); // they are there
    expect(button('Travel')).toBeDefined();
    journey.mayTravel.set(false);
    fixture.detectChanges();
    expect(button('Travel')).toBeUndefined();
    expect(host.textContent).toContain('NPCs do not travel by the clock');
  });
});

describe('JourneyBar', () => {
  it('tells how far the party has come, with Halt', () => {
    const { show, journey } = setup();
    const { fixture, host, button } = show(JourneyBar);
    expect(host.textContent!.trim()).toBe('');
    journey.underWay.set({ hexes: 2, of: 4 });
    fixture.detectChanges();
    expect(host.textContent).toContain('Traveling: 2 of 4 hexes');
    button('Halt')!.click();
    expect(journey.halt).toHaveBeenCalled();
  });
});

describe('Take everyone there', () => {
  it('is on the card and in the window of a site with a map of its own, for the GM', () => {
    const site = travelSite({ localMapId: 'm2' });
    const { show, travel, journey } = setup({ sites: [site] });
    const party = travelParty({ hex: 0 });
    journey.goingAlong.mockReturnValue([
      { party, people: [{ id: 'ari', label: 'Ari' } as Token], of: 1, lights: 0 },
    ]);
    travel.pickedHex.set(0);
    const card = show(HexCard, BOARD);
    expect(card.host.textContent).toContain('Add Ari to the map');
    card.button('Take everyone there')!.click();
    expect(journey.takeEveryone).toHaveBeenLastCalledWith('m2', ['ari'], 0);
    travel.openSites.set([site]);
    show(SiteWindows).button('Take everyone there')!.click();
    expect(journey.takeEveryone.mock.calls).toEqual([
      ['m2', ['ari'], 0],
      ['m2', ['ari'], 0],
    ]);
  });

  it('is not for the players', () => {
    const { show, travel } = setup({ sites: [travelSite({ localMapId: 'm2' })] }, { gm: false });
    travel.pickedHex.set(0);
    expect(show(HexCard, BOARD).button('Take everyone there')).toBeUndefined();
  });
});

describe('TravelTimesPanel', () => {
  function type(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('change'));
  }
  function panel() {
    const all = setup();
    const { host, fixture } = all.show(TravelTimesPanel);
    host.querySelector<HTMLButtonElement>('button.fold')!.click();
    fixture.detectChanges();
    const field = (label: string) =>
      [...host.querySelectorAll('label')]
        .find((l) => l.textContent!.trim() === label)!
        .querySelector('input')!;
    return { ...all, field };
  }

  it('sets how long the hexes take', () => {
    const { travel, field } = panel();
    expect(field('A plain hex, or by road').value).toBe('2 h');
    type(field('A plain hex, or by road'), '1h30');
    expect(travel.setTimes).toHaveBeenLastCalledWith({ hexMinutes: 90 });
    type(field('A hex by boat'), '45 min');
    expect(travel.setTimes).toHaveBeenLastCalledWith({ waterMinutes: 45 });
    type(field('Kilometers across a hex'), '5');
    expect(travel.setTimes).toHaveBeenLastCalledWith({ hexKm: 5 });
    expect(field('Mountains').value).toBe('300');
    type(field('Mountains'), '250');
    expect(travel.setTimes).toHaveBeenLastCalledWith({
      terrain: { HILLS: 150, MOUNTAINS: 250, PEAKS: 400 },
    });
    type(field('Marsh'), '300');
    expect(travel.setTimes.mock.lastCall![0].vegetation).toMatchObject({ MARSH: 300, JUNGLE: 200 });
  });

  it.each([
    ['A plain hex, or by road', 'soon', '2 h'],
    ['A hex by boat', '8 days', '1 h'],
    ['Kilometers across a hex', '0', '10'],
    ['Hills', '5', '150'],
    ['Ice', '1.5', '200'],
  ])('puts back what %s was when %s is no answer', (label, typed, before) => {
    const { travel, field } = panel();
    type(field(label), typed);
    expect(travel.setTimes).not.toHaveBeenCalled();
    expect(field(label).value).toBe(before);
  });
});

describe('MetBar', () => {
  const met: Met = {
    ...{ hexes: 2, what: '5 wolves', problem: null, later: [], asked: true, mapId: 'm1' },
    party: travelParty({ hex: 0 }),
    ...{ land: 'Hills', when: 'Day 1 · 19:20 (night)' },
    route: { way: 'FOOT', from: 0, hexes: [1, 2, 3, 4], minutes: [120, 120, 120, 120] },
  };

  it('asks the GM what to do before anybody moves', () => {
    const { journey, show } = setup();
    journey.met.set(met);
    const { host, button } = show(MetBar);
    expect(host.textContent).toContain('Only you see this');
    expect(host.textContent).toContain('5 wolves');
    expect(host.textContent).toContain('Hills, after 2 of 4 hexes, Day 1 · 19:20 (night).');
    expect(button('Take everyone there')).toBeUndefined();
    button('Stop there')!.click();
    button('Ignore it')!.click();
    button('Cancel')!.click();
    expect(journey.stopThere).toHaveBeenCalledOnce();
    expect(journey.ignore).toHaveBeenCalledOnce();
    expect(journey.leave).toHaveBeenCalledOnce();
  });

  it('offers a map for it once the party has stopped there', () => {
    const { journey, show } = setup();
    journey.met.set({ ...met, asked: false });
    const { fixture, host, button } = show(MetBar);
    const select = host.querySelector('select')!;
    select.value = 'm2';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    button('Take everyone there')!.click();
    expect(journey.goingAlong).toHaveBeenLastCalledWith('m2', 'MET', null);
    expect(journey.takeEveryoneToMet).toHaveBeenCalledWith('m2', []);
    button('Close')!.click();
    expect(journey.leave).toHaveBeenCalledOnce();
  });

  it('says why a table could not be rolled, and that there is none', () => {
    const { journey, show } = setup();
    journey.met.set({ ...met, what: null, problem: 'The table wolves could not be rolled' });
    const { host, fixture } = show(MetBar);
    expect(host.textContent).toContain('The table wolves could not be rolled');
    journey.met.set({ ...met, what: null });
    fixture.detectChanges();
    expect(host.textContent).toContain('no table is chosen');
  });
});

describe('EncountersPanel', () => {
  const none = { terrain: null, vegetation: null, percent: 17, projectId: null, table: null };
  const forest = { ...none, vegetation: 'FOREST', projectId: 'p1', table: 'Forest folk' };
  const projects = [
    { id: 'p1', name: 'Monsters', tables: ['Forest folk', 'Sea beasts'], forms: [] },
    { id: 'p2', name: null, tables: [], forms: [] },
  ];

  async function panel(encounters: TravelEncounter[], linked: CampaignTableProject[] = projects) {
    localStorage.setItem('rrpg.mapSection.foldedParts.unfolded', '["travel-encounters"]');
    const all = setup(
      { rules: { exploredAround: 1, times: TRAVEL_TIMES, encounters } },
      { projects: linked },
    );
    const shown = all.show(EncountersPanel);
    await shown.fixture.whenStable();
    shown.fixture.detectChanges();
    const change = (label: string, value: string, i = 0) => {
      const field = shown.host.querySelectorAll<HTMLInputElement>(`[aria-label="${label}"]`)[i];
      field.value = value;
      field.dispatchEvent(new Event('change'));
      return field;
    };
    return { ...all, ...shown, change };
  }

  it('adds one for anywhere first, and explains the chance', async () => {
    const { travel, button, host } = await panel([]);
    expect(host.textContent).not.toContain('meet something');
    button('Add an encounter')!.click();
    expect(travel.setEncounters).toHaveBeenCalledWith([none]);
    TestBed.resetTestingModule();
    expect((await panel([none])).host.textContent).toMatch(
      /At 17% in each hex, 53% of journeys of\s+4 hexes meet something/,
    );
  });

  it('changes where, how likely and the table, and offers each place once', async () => {
    const { travel, change, host } = await panel([none, forest]);
    const places = [...host.querySelectorAll('[aria-label="Where"]')].map((select) =>
      [...select.querySelectorAll('option')].map((o) => o.textContent!.trim()),
    );
    expect(places[0]).toContain('Anywhere');
    expect(places[0]).not.toContain('Broadleaf forest');
    expect(places[1]).not.toContain('Anywhere');
    change('Where', 't-SEA');
    expect(travel.setEncounters).toHaveBeenLastCalledWith([{ ...none, terrain: 'SEA' }, forest]);
    change('Chance in each hex, in percent', '30', 1);
    expect(travel.setEncounters).toHaveBeenLastCalledWith([none, { ...forest, percent: 30 }]);
    change('Table', 'p1 Sea beasts');
    expect(travel.setEncounters).toHaveBeenLastCalledWith([
      { ...none, projectId: 'p1', table: 'Sea beasts' },
      forest,
    ]);
    change('Table', '', 1);
    expect(travel.setEncounters).toHaveBeenLastCalledWith([
      none,
      { ...forest, projectId: null, table: null },
    ]);
  });

  it('refuses a chance out of bounds, and puts back the one it was', async () => {
    const { travel, change } = await panel([none]);
    expect(change('Chance in each hex, in percent', '101').value).toBe('17');
    expect(travel.setEncounters).not.toHaveBeenCalled();
  });

  it('says so when the tables cannot be read', async () => {
    localStorage.setItem('rrpg.mapSection.foldedParts.unfolded', '["travel-encounters"]');
    const { api, show } = setup();
    api.tableProjects.mockReturnValue(throwError(() => new Error('away')));
    const { fixture, host } = show(EncountersPanel);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.textContent).toContain('could not be read');
  });

  it('removes one', async () => {
    const { travel, button } = await panel([none, forest]);
    button('Remove the encounter: Broadleaf forest')!.click();
    expect(travel.setEncounters).toHaveBeenCalledWith([none]);
  });

  it('keeps a table no longer linked, saying so, and tells how to link one', async () => {
    const { host } = await panel([forest], []);
    expect(host.textContent).toContain('Forest folk (not found)');
    expect(host.textContent).toContain('link a table project');
  });
});
