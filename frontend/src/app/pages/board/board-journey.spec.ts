import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import { TRAVEL_TIMES, travelMap, travelSite, travelParty } from '../../../testing/travel-map';
import { Journey, JourneyCommands } from '../../core/commands/journey-commands';
import { MapCommands } from '../../core/commands/map-commands';
import { HOUR } from '../../core/game-time';
import type { Token, TravelMap } from '../../core/models';
import { LAKE, MOUNTAINS } from '../../travel/land-kinds';
import { whose } from '../../travel/parties';
import { NoticeService } from '../../ui/notices';
import { BoardJourney } from './board-journey';
import { BoardTokens } from './board-tokens';
import { BoardTravel } from './board-travel';
import { BoardUndo } from './board-undo';

const PARTY = travelParty({ hex: 0 });
const AREA = { x: 100, y: 200, width: 40, height: 60 };

const pc = (id: string, owner: string | null, fields: object = {}) => ({
  ...{ id, label: id, type: 'PC', ownerParticipantId: owner, characterId: null, x: 5, y: 6 },
  ...fields,
});

function setup(
  travel: Partial<TravelMap> = {},
  { gm = true, tokens = [] as object[], there = [] as object[], revealed = true, now = 8 } = {},
) {
  const maps = signal<object[]>([
    {
      ...{ id: 'm1', name: 'The March', gridShape: 'HEX_POINTY', revealed, tokens: [] },
      travel: { ...travelMap(), parties: [PARTY], ...travel },
    },
    { id: 'm2', name: 'The town', gridShape: 'SQUARE', revealed: true, tokens },
    {
      ...{ id: 'm3', name: 'The cave', gridShape: 'SQUARE', revealed: false, tokens: there },
      ...{ originX: 0, originY: 0, worldWidth: 2000, worldHeight: 2000, pcArea: AREA },
    },
  ]);
  const activeMapId = signal('m1');
  const store = {
    activeMapId,
    activeMap: computed(() => maps().find((m) => (m as { id: string }).id === activeMapId())),
    board: computed(() => ({
      maps: maps(),
      participants: [
        { id: 'gm', displayName: 'Gun', role: 'GM' },
        { id: 'p1', displayName: 'Alice', role: 'PLAYER' },
      ],
      settings: { time: { kept: true, now: now * HOUR } },
    })),
    me: signal({ participantId: gm ? 'gm' : 'p1' }),
    isGm: signal(gm),
    seesAsGm: signal(gm),
    viewAsPlayers: signal(false),
    sendToMap: vi.fn(),
    selectMap: vi.fn((id: string) => activeMapId.set(id)),
  };
  const commands = {
    encounters: vi.fn<JourneyCommands['encounters']>(),
    start: vi.fn<JourneyCommands['start']>(),
    on: vi.fn<JourneyCommands['on']>(),
    halt: vi.fn<JourneyCommands['halt']>(),
    suggest: vi.fn(),
    dismiss: vi.fn(),
  };
  const pickedHex = signal<number | null>(null);
  const travelShown = computed(
    () => (store.activeMap() as { travel?: TravelMap } | undefined)?.travel ?? null,
  );
  const selected = signal<string | null>(null);
  const boardTravel = {
    travel: travelShown,
    pickedHex,
    party: computed(() => {
      const parties = travelShown()?.parties ?? [];
      return parties.find((party) => party.id === selected()) ?? parties[0] ?? null;
    }),
    selectParty: vi.fn((id: string) => selected.set(id)),
    pcs: signal(
      [...new Map(([...there, ...tokens] as Token[]).map((t) => [whose(t), t])).values()].filter(
        (t) => t.type === 'PC' && t.ownerParticipantId,
      ),
    ),
  };
  const mapCommands = { setMapRevealed: vi.fn() };
  const tokenService = { importTokens: vi.fn() };
  const undo = { traveled: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      BoardJourney,
      ...provideBoardStore(store as never),
      { provide: JourneyCommands, useValue: commands },
      { provide: MapCommands, useValue: mapCommands },
      { provide: BoardTokens, useValue: tokenService },
      { provide: BoardUndo, useValue: undo },
      { provide: BoardTravel, useValue: boardTravel },
    ],
  });
  return {
    journey: TestBed.inject(BoardJourney),
    notices: TestBed.inject(NoticeService),
    ...{ store, commands, pickedHex, mapCommands, tokenService, undo, activeMapId, maps },
    boardTravel,
  };
}

describe('the way to the hex picked', () => {
  it('is the quickest there, with when the party arrives', () => {
    const { journey, pickedHex } = setup({}, { now: 13 });
    expect(journey.asked()).toBe(false);
    expect(journey.ways()).toEqual([]);
    pickedHex.set(3);
    expect(journey.route()!.hexes).toEqual([1, 2, 3]);
    expect(journey.arrival()).toBe('Day 1 · 19:00 (night)');
    expect(journey.km()).toBe(30);
    expect(journey.nightFalls()).toBe(true);
    expect(journey.untilNightfall()!.hexes).toEqual([1, 2]);
    expect(journey.ways()).toEqual([{ hexes: [0, 1, 2, 3], color: '#ffffff' }]);
    pickedHex.set(0);
    expect(journey.asked()).toBe(false);
  });

  it('is none from nowhere, or over water on foot; by boat there may be one', () => {
    const lake = travelMap({ 1: { terrain: LAKE } });
    const { journey, pickedHex } = setup({ ...lake, parties: [PARTY] });
    pickedHex.set(1);
    expect(journey.asked()).toBe(true);
    expect(journey.route()).toBeNull();
    journey.way.set('BOAT');
    expect(journey.route()!.minutes).toEqual([60]);
    TestBed.resetTestingModule();
    const nowhere = setup({ parties: [{ ...PARTY, hex: null }] });
    nowhere.pickedHex.set(1);
    expect(nowhere.journey.asked()).toBe(false);
  });
});

describe('a journey', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const at = (hexes: number, over = false): Journey => ({
    ...{ id: 'j1', hexes, of: 3, minutes: hexes * 120, over },
    to: over ? 14 * HOUR : null,
  });

  it('goes hex by hex, and is one step to undo once it is over', async () => {
    const { journey, pickedHex, commands, undo } = setup();
    pickedHex.set(3);
    commands.start.mockResolvedValue(at(1));
    commands.on.mockResolvedValueOnce(at(2)).mockResolvedValueOnce(at(3, true));
    const going = journey.go(journey.route()!);
    expect(pickedHex()).toBeNull();
    expect(commands.start).toHaveBeenCalledWith('m1', [1, 2, 3], 'FOOT', 'm1');
    await vi.advanceTimersByTimeAsync(0);
    expect(journey.underWay()).toEqual({ hexes: 1, of: 3 });
    expect(commands.on).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(650);
    expect(journey.underWay()).toEqual({ hexes: 2, of: 3 });
    await vi.advanceTimersByTimeAsync(650);
    await going;
    expect(journey.underWay()).toBeNull();
    const told = 'The party traveled 3 hexes, 6 h · Day 1 · 14:00';
    expect(undo.traveled).toHaveBeenCalledExactlyOnceWith('m1', 'j1', told);
  });

  it('halts at once, not after the pause, and begins no other meanwhile', async () => {
    const { journey, pickedHex, commands, undo } = setup();
    pickedHex.set(3);
    const route = journey.route()!;
    commands.start.mockResolvedValue(at(1));
    commands.halt.mockResolvedValue({ ...at(1, true), to: null });
    const going = journey.go(route);
    await vi.advanceTimersByTimeAsync(10);
    await journey.go(route);
    expect(commands.start).toHaveBeenCalledTimes(1);
    journey.halt();
    await going;
    expect(commands.halt).toHaveBeenCalledWith('m1', 'j1');
    expect(commands.on).not.toHaveBeenCalled();
    expect(undo.traveled.mock.lastCall![2]).toBe('The party traveled 1 hex, 2 h');
  });

  it('halts while the first hex is still asked for, too', async () => {
    const { journey, pickedHex, commands } = setup();
    pickedHex.set(3);
    commands.start.mockResolvedValue(at(1));
    commands.halt.mockResolvedValue(at(1, true));
    const going = journey.go(journey.route()!);
    journey.halt();
    await going;
    expect(commands.halt).toHaveBeenCalled();
  });

  it('halts as the page is left, telling nobody there', async () => {
    const { journey, pickedHex, commands, undo } = setup();
    pickedHex.set(3);
    commands.start.mockResolvedValue(at(1));
    commands.halt.mockResolvedValue(at(1, true));
    const going = journey.go(journey.route()!);
    await vi.advanceTimersByTimeAsync(10);
    TestBed.resetTestingModule();
    await going;
    expect(commands.halt).toHaveBeenCalled();
    expect(undo.traveled).not.toHaveBeenCalled();
  });

  it('says why when the server refuses', async () => {
    const { journey, pickedHex, commands, notices } = setup();
    const error = vi.spyOn(notices, 'error');
    pickedHex.set(3);
    commands.start.mockRejectedValue(new Error('gone'));
    await journey.go(journey.route()!);
    expect(error).toHaveBeenCalled();
    expect(journey.underWay()).toBeNull();
  });
});

describe('what is met on the way', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const row = { terrain: null, vegetation: null, percent: 50, projectId: null, table: null };
  const rules = { exploredAround: 1, times: TRAVEL_TIMES, encounters: [row] };
  const wolves = { hexes: 2, what: '5 wolves', problem: null };
  const bear = { hexes: 3, what: 'A bear', problem: null };
  const done = (hexes: number): Journey => ({
    ...{ id: 'j1', hexes, of: hexes, minutes: hexes * 120, over: true, to: null },
  });

  function underWayTo(hex: number) {
    const all = setup({ rules });
    all.pickedHex.set(hex);
    return { ...all, route: all.journey.route()! };
  }

  it('is asked about before anybody moves, and Stop there ends the journey in its hex', async () => {
    const { journey, commands, route, pickedHex, mapCommands, activeMapId, maps, tokenService } =
      underWayTo(3);
    commands.encounters.mockResolvedValue([wolves, bear]);
    await journey.go(route);
    expect(commands.encounters).toHaveBeenCalledExactlyOnceWith('m1', [1, 2, 3], 'FOOT', 'm1');
    expect(commands.start).not.toHaveBeenCalled();
    expect(pickedHex()).toBeNull();
    expect(journey.met()).toMatchObject({
      ...{ asked: true, what: '5 wolves', land: 'Plain', when: 'Day 1 · 12:00' },
    });

    commands.start.mockResolvedValue(done(2));
    await journey.stopThere();
    expect(commands.start).toHaveBeenCalledExactlyOnceWith('m1', [1, 2], 'FOOT', 'm1');
    expect(journey.met()).toMatchObject({ asked: false, what: '5 wolves' });

    // Offered as the party is now, in the hex where it stopped, with whoever is there too.
    const wolf = pc('Wolf', null, { type: 'NPC', characterId: 'wolf' });
    const pack = travelParty({ id: 'pack', kind: 'NPC', hex: 2, members: ['wolf'] });
    maps.update(([land, ...rest]) => {
      const { travel } = land as { travel: TravelMap };
      const parties = [{ ...PARTY, hex: 2 }, pack];
      return [{ ...land, tokens: [wolf], travel: { ...travel, parties } }, ...rest];
    });
    expect(journey.goingAlong('m3', 'MET').map(({ party }) => party.id)).toEqual(['pack']);

    journey.takeEveryoneToMet('m3', ['Wolf']);
    expect(tokenService.importTokens).toHaveBeenCalledWith(['Wolf'], true);
    expect(journey.met()).toBeNull();
    expect(mapCommands.setMapRevealed).toHaveBeenCalledWith('m3', true);
    expect(activeMapId()).toBe('m3');
    expect(journey.journeyMap()!.id).toBe('m1');
  });

  it('is asked about one at a time while the GM ignores them, and then the party goes all the way', async () => {
    const { journey, commands, route } = underWayTo(3);
    commands.encounters.mockResolvedValue([wolves, bear]);
    commands.start.mockResolvedValue(done(3));
    await journey.go(route);
    await journey.ignore();
    expect(journey.met()!.what).toBe('A bear');
    expect(commands.start).not.toHaveBeenCalled();
    await journey.ignore();
    expect(journey.met()).toBeNull();
    expect(commands.start).toHaveBeenCalledExactlyOnceWith('m1', [1, 2, 3], 'FOOT', 'm1');
    expect(commands.encounters).toHaveBeenCalledTimes(1);
  });

  it('is put away with Cancel, and nobody has moved', async () => {
    const { journey, commands, route } = underWayTo(3);
    commands.encounters.mockResolvedValue([wolves]);
    await journey.go(route);
    journey.leave();
    await journey.stopThere();
    await journey.ignore();
    expect(journey.met()).toBeNull();
    expect(commands.start).not.toHaveBeenCalled();
  });

  it('is not told as reached when the party halts before it', async () => {
    const { journey, commands, route } = underWayTo(3);
    commands.encounters.mockResolvedValue([wolves]);
    commands.start.mockResolvedValue({ ...done(1), of: 2 });
    await journey.go(route);
    await journey.stopThere();
    expect(journey.met()).toBeNull();
  });

  it('is nothing: the party travels at once', async () => {
    const { journey, commands, route } = underWayTo(3);
    commands.encounters.mockResolvedValue([]);
    commands.start.mockResolvedValue(done(3));
    await journey.go(route);
    expect(commands.start).toHaveBeenCalledOnce();
  });

  it('is not rolled for on a map where nothing is', async () => {
    const { journey, pickedHex, commands } = setup();
    pickedHex.set(3);
    commands.start.mockResolvedValue(done(3));
    await journey.go(journey.route()!);
    expect(commands.encounters).not.toHaveBeenCalled();
  });

  it('cannot be rolled: the GM is told, and nobody moves', async () => {
    const { journey, commands, route, notices } = underWayTo(3);
    const error = vi.spyOn(notices, 'error');
    commands.encounters.mockRejectedValue(new Error('gone'));
    await journey.go(route);
    expect(error).toHaveBeenCalled();
    expect(commands.start).not.toHaveBeenCalled();
  });
});

describe('what the players suggest', () => {
  const mine = { participantId: 'p1', partyId: 'm1', hexes: [8, 9], way: 'FOOT' as const };

  it('is drawn in their colors, without those who are gone', () => {
    const { journey } = setup({ suggestions: [mine, { ...mine, participantId: 'gone' }] });
    const [only, ...others] = journey.suggestions();
    expect(others).toEqual([]);
    expect(only).toMatchObject({ name: 'Alice', route: { minutes: [120, 120] } });
    expect(journey.ways()).toEqual([{ hexes: [0, 8, 9], color: only.color }]);
  });

  it('does not have the way to the hex picked looked for again, but a change of the land does', () => {
    const { journey, pickedHex, maps } = setup();
    const change = (travel: Partial<TravelMap>) =>
      maps.update(([first, ...rest]) => [
        { ...first, travel: { ...(first as { travel: TravelMap }).travel, ...travel } },
        ...rest,
      ]);
    pickedHex.set(3);
    const route = journey.route();
    change({ suggestions: [mine] });
    expect(journey.ways()).toHaveLength(2);
    expect(journey.route()).toBe(route);
    change({ terrain: travelMap({ 1: { terrain: LAKE } }).terrain });
    expect(journey.route()!.hexes).not.toContain(1);
  });

  it('is looked at as it was suggested, until another hex is picked', () => {
    const { journey, pickedHex } = setup({ suggestions: [mine] });
    const [suggestion] = journey.suggestions();
    journey.look(suggestion);
    expect(pickedHex()).toBe(9);
    expect(journey.route()!.hexes).toEqual([8, 9]);
    expect(journey.ways()).toEqual([{ hexes: [0, 8, 9], color: suggestion.color }]);
    pickedHex.set(2);
    expect(journey.lookedAt()).toBeNull();
    expect(journey.ways()).toHaveLength(2);
  });

  it('that cannot be gone shows with the quickest way in its place', () => {
    const land = travelMap({ 1: { terrain: LAKE } });
    const { journey } = setup({
      ...land,
      parties: [PARTY],
      suggestions: [{ ...mine, hexes: [1, 2] }],
    });
    journey.look(journey.suggestions()[0]);
    expect(journey.lookedAt()!.route).toBeNull();
    expect(journey.route()!.hexes).not.toContain(1);
  });

  it('is sent by a player, and taken away', () => {
    const { journey, pickedHex, commands, notices } = setup({ suggestions: [mine] }, { gm: false });
    const info = vi.spyOn(notices, 'info');
    expect(journey.maySuggest()).toBe(true);
    expect(journey.mySuggestion()).toMatchObject({ participantId: 'p1' });
    pickedHex.set(1);
    journey.suggest(journey.route()!);
    expect(commands.suggest).toHaveBeenCalledWith('m1', [1], 'FOOT', 'm1');
    info.mock.lastCall![1]!.run();
    expect(commands.dismiss).toHaveBeenCalledWith('m1');
    expect(pickedHex()).toBeNull();
    journey.dismiss();
    expect(commands.dismiss).toHaveBeenLastCalledWith('m1', null);
  });
});

describe('the party', () => {
  const tokens = [
    pc('Tove', 'p1', { characterId: 'c1' }),
    pc('Bosse', 'p2'),
    pc('Nobody', null),
    pc('Wolf', 'p1', { type: 'NPC' }),
  ];
  const there = [pc('Tove', 'p1', { id: 't9', characterId: 'c1', x: 70, y: 80 })];

  it('goes to a site’s map, which is shown, and those ticked are added to it', () => {
    const { journey, store, mapCommands, tokenService } = setup({}, { tokens, there });
    tokenService.importTokens.mockImplementation(() => expect(store.activeMapId()).toBe('m3'));
    journey.takeEveryone('m3', ['Bosse']);
    expect(mapCommands.setMapRevealed).toHaveBeenCalledWith('m3', true);
    expect(store.sendToMap).toHaveBeenCalledWith('ping', { x: 70, y: 80, pull: true }, 'm3');
    expect(tokenService.importTokens).toHaveBeenCalledExactlyOnceWith(['Bosse'], true);
  });

  it('goes there without anybody added when none is ticked', () => {
    const { journey, activeMapId, tokenService } = setup({}, { tokens });
    journey.takeEveryone('m3');
    expect(activeMapId()).toBe('m3');
    expect(tokenService.importTokens).not.toHaveBeenCalled();
  });

  it('can be added later, from the map itself, while somebody is missing', () => {
    const sites = [travelSite({ hex: 0, localMapId: 'm3' })];
    const { journey, activeMapId, maps } = setup({ sites }, { tokens, there });
    expect(journey.mayAddHere()).toBe(false); // the travel map itself
    const names = (when: 'SITE' | 'LATER') =>
      journey.goingAlong('m3', when).flatMap(({ people }) => people.map(({ label }) => label));
    expect(names('SITE')).toEqual(['Bosse']);
    activeMapId.set('m3');
    expect(journey.mayAddHere()).toBe(true);
    expect(names('LATER')).toEqual(['Bosse']);
    maps.update((all) => all.map((m) => ('travel' in m ? m : { ...m, tokens: tokens })));
    expect(journey.mayAddHere()).toBe(false);
  });

  it('goes to where new PCs arrive while none is there', () => {
    const { journey, store } = setup({}, { tokens });
    journey.takeEveryone('m3');
    expect(store.sendToMap).toHaveBeenCalledWith('ping', { x: 120, y: 230, pull: true }, 'm3');
    journey.takeEveryone('deleted');
    expect(store.sendToMap).toHaveBeenCalledTimes(1);
  });

  it('goes back to the journey from a map a site leads to', () => {
    const site = travelSite({ localMapId: 'm3' });
    const { journey, store, activeMapId, mapCommands } = setup({ sites: [site] });
    expect(journey.journeyMap()).toBeNull();
    activeMapId.set('m3');
    expect(journey.journeyMap()!.name).toBe('The March');
    journey.backToJourney();
    expect(store.activeMapId()).toBe('m1');
    expect(store.sendToMap.mock.lastCall!.slice(0, 1)).toEqual(['ping']);
    expect(mapCommands.setMapRevealed).not.toHaveBeenCalled();
    journey.backToJourney(); // nothing to go back to from the travel map itself
    expect(store.sendToMap).toHaveBeenCalledTimes(1);
  });
});

it('adds up what the hexes take', () => {
  const { journey, pickedHex } = setup({
    ...travelMap({ 1: { terrain: MOUNTAINS } }),
    parties: [PARTY],
  });
  expect(journey.breakdown()).toEqual([]);
  pickedHex.set(1);
  expect(journey.breakdown()).toEqual([{ land: 'Mountains', hexes: 1, minutes: 360 }]);
  expect(journey.guesses()).toBe(false);
});

describe('several parties', () => {
  const scouts = travelParty({
    ...{ id: 'scouts', name: 'Scouts', hex: 3, behind: 2 * HOUR, members: ['c1'] },
  });
  const tokens = [pc('Tove', 'p1', { characterId: 'c1' }), pc('Bosse', 'p2')];

  it('has the selected one travel, from where it is and by its own time', async () => {
    const { journey, boardTravel, pickedHex, commands, undo } = setup({ parties: [PARTY, scouts] });
    boardTravel.selectParty('scouts');
    pickedHex.set(4);
    expect(journey.ways()).toEqual([{ hexes: [3, 4], color: '#ffffff' }]);
    expect(journey.arrival()).toBe('Day 1 · 08:00');
    const over = { id: 'j1', hexes: 1, of: 1, minutes: 120, over: true, to: null };
    commands.start.mockResolvedValue(over);
    await journey.go(journey.route()!);
    expect(commands.start).toHaveBeenCalledWith('m1', [4], 'FOOT', 'scouts');
    const told = 'Scouts traveled 1 hex, 2 h · catching up with the time';
    expect(undo.traveled).toHaveBeenCalledWith('m1', 'j1', told);
  });

  it('tells a player no arrival, as they are not told who is behind', () => {
    const parties = [PARTY, scouts].map((party) => ({ ...party, behind: null }));
    const { journey, pickedHex } = setup({ parties }, { gm: false });
    pickedHex.set(1);
    expect(journey.route()).not.toBeNull();
    expect(journey.arrival()).toBeNull();
  });

  it('draws a suggestion from the party it is for, which Show selects', () => {
    const mine = { participantId: 'p1', partyId: 'scouts', hexes: [4], way: 'FOOT' as const };
    const suggestions = [mine, { ...mine, participantId: 'gm', partyId: 'gone' }];
    const { journey, boardTravel } = setup({ parties: [PARTY, scouts], suggestions });
    expect(journey.suggestions()).toHaveLength(1);
    expect(journey.ways()[0].hexes).toEqual([3, 4]);
    journey.look(journey.suggestions()[0]);
    expect(boardTravel.party()).toBe(scouts);
    expect(journey.route()!.hexes).toEqual([4]);
  });

  it('does not have NPCs travel', () => {
    const patrol = travelParty({ id: 'patrol', kind: 'NPC', hex: 5 });
    const { journey, boardTravel } = setup({ parties: [PARTY, patrol] });
    expect(journey.mayTravel()).toBe(true);
    boardTravel.selectParty('patrol');
    expect(journey.mayTravel()).toBe(false);
  });

  it('offers those at the site it is asked for, of two sites with the same map, later too', () => {
    const sites = [0, 3].map((hex) => travelSite({ id: `s${hex}`, hex, localMapId: 'm3' }));
    const all = setup({ parties: [PARTY, scouts], sites }, { tokens });
    const party = (...asked: Parameters<BoardJourney['goingAlong']>) =>
      all.journey.goingAlong(...asked)[0].party.name;
    expect(party('m3', 'SITE', 0)).toBe(PARTY.name);
    expect(party('m3', 'SITE', 3)).toBe('Scouts');
    all.journey.takeEveryone('m3', [], 3);
    expect(party('m3', 'LATER')).toBe('Scouts');
  });

  it('takes the party at the site along, with its PCs alone, and goes back to it', () => {
    const sites = [travelSite({ hex: 3, localMapId: 'm3' })];
    const all = setup({ parties: [PARTY, scouts], sites }, { tokens });
    const [along, ...others] = all.journey.goingAlong('m3', 'SITE');
    expect(others).toEqual([]);
    expect(along.party).toBe(scouts);
    expect(along.people.map(({ label }) => label)).toEqual(['Tove']);
    all.journey.takeEveryone('m3');
    all.journey.backToJourney();
    expect(all.activeMapId()).toBe('m1');
    expect(all.boardTravel.party()).toBe(scouts);
  });
});
