import { Type, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { travelMap, travelSite } from '../../testing/travel-map';
import { BoardStore } from '../core/board.store';
import type { TravelMap, TravelSite } from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
import { BoardTravel } from '../pages/board/board-travel';
import { HexCard } from './hex-card';
import { hexFacts } from './hex-facts';
import { PartyPanel } from './party-panel';
import { SiteList } from './site-list';
import { SiteWindow } from './site-window';
import { SiteWindows } from './site-windows';
import { TravelPanel } from './travel-panel';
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

function setup(fields: Partial<TravelMap> = {}, { gm = true } = {}) {
  const map = signal<TravelMap>({ ...travelMap(), sites: [travelSite(), cave], ...fields });
  const pickedHex = signal<number | null>(null);
  const facts = (hex: number | null) => (hex === null ? null : hexFacts(map(), hex));
  const picked = computed(() => facts(pickedHex()));
  const travel = {
    travel: map,
    pickedHex,
    picked,
    isGm: signal(gm),
    mayChange: signal(gm),
    here: computed(() => picked() ?? facts(map().party.hex)),
    placing: signal<{ siteId: string | null } | null>(null),
    openSites: signal<TravelSite[]>([]),
    newSiteId: signal<string | null>(null),
    depthOf: () => 0,
    centerOf: () => ({ x: 200, y: 200 }),
    placeParty: vi.fn(),
    placeSite: vi.fn(),
    startPlacing: vi.fn(),
    open: vi.fn(),
    close: vi.fn(),
    flush: vi.fn(),
    bringToFront: vi.fn(),
    editSite: vi.fn(),
    deleteSite: vi.fn(),
    setExploredAround: vi.fn(),
    setPartyLook: vi.fn(),
    setPartyPicture: vi.fn(),
  };
  const store = {
    board: signal({
      maps: [
        { id: 'm1', name: 'Land' },
        { id: 'm2', name: 'The cave' },
      ],
    }),
    activeMapId: signal('m1'),
    selectMap: vi.fn(),
  };
  const actions = { loadTokenImages: async () => [], imageUrl: (id: string) => id };
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardTravel, useValue: travel },
      { provide: BoardStore, useValue: store },
      { provide: BoardActions, useValue: actions },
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
  return { travel, store, show };
}

const BOARD = { view: { x: 0, y: 0, scale: 1, width: 800, height: 600 } };

describe('TravelPanel', () => {
  it('gives the GM the tools, and says how to begin', () => {
    const { show } = setup();
    const { fixture, host, button } = show(TravelPanel, { tool: 'select' });
    expect(host.textContent).toContain('click where the party starts');
    expect(button('Travel')!.getAttribute('aria-pressed')).toBe('true');
    button('Mark as explored')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.tool()).toBe('explore');
    expect(host.querySelector('.tool-caption')!.textContent).toContain('show them to the players');
  });

  it('shows where the party is, with the GM’s notes on its site', () => {
    const party = { hex: 9, name: 'The Few', imageId: null };
    const { host } = setup({ party }).show(TravelPanel, { tool: 'select' });
    const here = host.querySelector('.here')!.textContent;
    expect(here).toContain('Bear cave');
    expect(here).toContain('The Few is here');
    expect(here).toContain('Three bears');
  });

  it('gives a player no tools', () => {
    const { host, button } = setup({}, { gm: false }).show(TravelPanel, { tool: 'select' });
    expect(host.textContent).toContain('Click a hex to read about it');
    expect(button('Mark as explored')).toBeUndefined();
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
    const { travel, show } = setup({ party: { hex: 1, name: '', imageId: null } });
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
    rows[0].dispatchEvent(new MouseEvent('dblclick'));
    expect(travel.open).toHaveBeenCalledExactlyOnceWith('cave');
    button('Stop hiding Bear cave')!.click();
    expect(travel.editSite).toHaveBeenCalledWith('cave', { hidden: false });
    button('Hide Weis')!.click();
    expect(travel.editSite).toHaveBeenCalledWith('weis', { hidden: true });
    button('Delete Weis')!.click();
    expect(travel.deleteSite).toHaveBeenCalledWith('weis');
  });

  it('says what the next click does while a site is to be placed', () => {
    const { travel, show } = setup();
    const { fixture, host, button } = show(SiteList);
    button('+ Site')!.click();
    expect(travel.startPlacing).toHaveBeenCalled();
    travel.placing.set({ siteId: null });
    fixture.detectChanges();
    expect(button('+ Site')!.getAttribute('aria-pressed')).toBe('true');
    expect(host.textContent).toContain('put the site in');
    travel.placing.set({ siteId: 'weis' });
    fixture.detectChanges();
    expect(host.textContent).toContain('move the site to');
  });

  it('gives a player the sites alone', () => {
    const { show } = setup({ sites: [] }, { gm: false });
    const { host } = show(SiteList);
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(host.textContent).toContain('No sites found yet');
  });
});

describe('SiteWindow', () => {
  function open(editable: boolean, site = cave) {
    const { show } = setup();
    const maps = [{ id: 'm2', name: 'The cave' }];
    const shown = show(SiteWindow, { site, editable, maps });
    const changed = vi.fn();
    shown.fixture.componentInstance.changed.subscribe(changed);
    return { ...shown, changed };
  }

  it('lets the GM change everything about the site', () => {
    const { host, button, changed } = open(true);
    const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string) => {
      field.value = text;
      field.dispatchEvent(new Event('input'));
    };
    type(host.querySelector<HTMLInputElement>('input[type=text]')!, 'Wolf cave');
    expect(changed).toHaveBeenLastCalledWith({ name: 'Wolf cave' });
    const [players, gm] = host.querySelectorAll('textarea');
    type(players, 'A hole');
    expect(changed).toHaveBeenLastCalledWith({ playerText: 'A hole' });
    type(gm, 'Wolves');
    expect(changed).toHaveBeenLastCalledWith({ gmText: 'Wolves' });
    button('Ruin')!.click();
    expect(changed).toHaveBeenLastCalledWith({ type: 'RUIN' });
    host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    expect(changed).toHaveBeenLastCalledWith({ hidden: false });
    const select = host.querySelector('select')!;
    select.value = 'm2';
    select.dispatchEvent(new Event('change'));
    expect(changed).toHaveBeenLastCalledWith({ localMapId: 'm2' });
  });

  it('keeps what is being typed when the server answers with what it was', () => {
    const { fixture, host } = open(true);
    const name = host.querySelector<HTMLInputElement>('input[type=text]')!;
    name.value = 'Wolf';
    name.dispatchEvent(new Event('input'));
    fixture.componentRef.setInput('site', { ...cave, name: 'Wo' });
    fixture.detectChanges();
    expect(name.value).toBe('Wolf');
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
    button('Move')!.click();
    expect(travel.startPlacing).toHaveBeenCalledWith('cave');
    button('Delete site')!.click();
    expect(travel.deleteSite).toHaveBeenCalledWith('cave');
    button('Close site')!.click();
    expect(travel.close).toHaveBeenCalledWith('cave');
  });
});

describe('PartyPanel', () => {
  it('sets how far around the party is explored, and its name', () => {
    const { travel, show } = setup({ rules: { exploredAround: 2 } });
    const { host } = show(PartyPanel);
    const radios = [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(radios.findIndex((r) => r.checked)).toBe(2);
    radios[3].click();
    expect(travel.setExploredAround).toHaveBeenCalledWith(3);
    const name = host.querySelector<HTMLInputElement>('input[maxlength="60"]')!;
    name.value = 'The Few';
    name.dispatchEvent(new Event('change'));
    expect(travel.setPartyLook).toHaveBeenCalledWith({ name: 'The Few' });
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
    expect(after.party).toBe(before.party);
    expect(Land.of(Land.changed(after, { unexplored: [9] })).isExplored(9)).toBe(false);
    expect(Land.changed(before, {})).toBe(before);
  });
});
