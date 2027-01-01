import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TRAVEL_TIMES,
  PLAIN_LAND,
  travelMap,
  travelSite,
  travelParty,
} from '../../../testing/travel-map';
import { HILLS } from '../../travel/land-kinds';
import { hexesOf, Land } from '../../travel/land';
import { LandGrid } from '../../travel/land-grid';
import { BoardState } from '../board-state';
import { BoardStore } from '../board.store';
import { AddTokenCommand, BoardSnapshot, NewTravelMap, TravelMap } from '../models';
import { boardSession, campaignSnapshot } from '../../../testing/board-session';
import { TableCommands } from './table-commands';
import { TravelCommands, TravelStep } from './travel-commands';

describe('TravelCommands', () => {
  const restoreDeleted = vi.fn();

  function setup(fields: Partial<TravelMap> = {}) {
    const travel = { ...travelMap(), ...fields };
    let board = {
      maps: [{ id: 'm1', gridShape: 'HEX_FLAT', travel }],
    } as unknown as BoardState;
    const store = {
      board: () => board,
      sendThrottled: vi.fn(),
      flushThrottled: vi.fn(),
      dropTyped: vi.fn(),
      expectNewMap: vi.fn(),
      send: vi.fn(),
      sendToMap: vi.fn(),
      updateBoard: (change: (state: BoardState) => BoardState) => (board = change(board)),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: BoardStore, useValue: store },
        { provide: TableCommands, useValue: { restoreDeleted } },
      ],
    });
    return {
      commands: TestBed.inject(TravelCommands),
      store,
      board: () => board,
      travel: () => board.maps[0].travel!,
    };
  }

  it('makes a travel map, to be shown once it is there', () => {
    const { commands, store } = setup();
    const travel: NewTravelMap = { columns: 9, rows: 7, shape: 'HEX_POINTY', terrain: 'SEA' };
    commands.addTravelMap('North', travel);
    expect(store.expectNewMap).toHaveBeenCalled();
    expect(store.send).toHaveBeenCalledWith('maps/add', { name: 'North', travel });
  });

  it('shows what is painted at once, and sends it', () => {
    const { commands, store, board } = setup();
    const hexes = hexesOf(new Map([[4, { ...PLAIN_LAND, terrain: HILLS }]]), ['terrain']);
    commands.paint('m1', hexes);
    expect(Land.of(board().maps[0].travel!).at(4).terrain).toBe(HILLS);
    expect(store.sendToMap).toHaveBeenCalledWith('travel/paint', hexes, 'm1');
  });

  const explored = (travel: TravelMap) =>
    Array.from({ length: travel.columns * travel.rows }, (_, hex) => hex).filter((hex) =>
      Land.of(travel).isExplored(hex),
    );

  it('marks hexes as explored, taking back only those that were not', () => {
    const { commands, store, travel } = setup();
    commands.do('m1', { does: 'explore', hexes: [3], explored: true });
    const back = commands.do('m1', { does: 'explore', hexes: [3, 4], explored: true });
    expect(explored(travel())).toEqual([3, 4]);
    expect(store.sendToMap).toHaveBeenLastCalledWith(
      'travel/explore',
      { hexes: [4], explored: true },
      'm1',
    );
    expect(back).toEqual({ does: 'explore', hexes: [4], explored: false });
    commands.do('m1', back!);
    expect(explored(travel())).toEqual([3]);
    expect(commands.do('m1', { does: 'explore', hexes: [3], explored: true })).toBeNull();
  });

  it('places the party, exploring around it, and puts it back with what it explored', () => {
    const { commands, store, travel } = setup();
    commands.do('m1', { does: 'explore', hexes: [19], explored: true });
    const back = commands.do('m1', { does: 'party', partyId: 'm1', hex: 19, unexplore: null });
    expect(travel().parties[0].hex).toBe(19);
    expect(explored(travel())).toHaveLength(7);
    expect(store.sendToMap).toHaveBeenLastCalledWith(
      'travel/party',
      { hex: 19, partyId: 'm1' },
      'm1',
    );

    expect(back).toMatchObject({ does: 'party', hex: null });
    const again = commands.do('m1', back!);
    expect(travel().parties[0].hex).toBeNull();
    expect(explored(travel())).toEqual([19]);
    commands.do('m1', again!);
    expect(travel().parties[0].hex).toBe(19);
    expect(explored(travel())).toHaveLength(7);
    expect(
      commands.do('m1', { does: 'party', partyId: 'm1', hex: 19, unexplore: null }),
    ).toBeNull();
  });

  it('explores as far around the party as the map says', () => {
    const { commands, travel } = setup({
      rules: { exploredAround: 0, times: TRAVEL_TIMES, encounters: [] },
    });
    commands.do('m1', { does: 'party', partyId: 'm1', hex: 19, unexplore: null });
    expect(explored(travel())).toEqual([19]);
    commands.setRules('m1', { exploredAround: 2, times: TRAVEL_TIMES, encounters: [] });
    commands.do('m1', { does: 'party', partyId: 'm1', hex: 20, unexplore: null });
    expect(explored(travel()).length).toBeGreaterThan(12);
  });

  describe('several parties', () => {
    const HOURS = 3600;
    const first = travelParty({ hex: 4, behind: 2 * HOURS });
    const scouts = travelParty({ id: 'scouts', name: 'Scouts', hex: 9, members: ['ari'] });
    const patrol = travelParty({ id: 'patrol', kind: 'NPC', name: 'Patrol', hidden: true });
    const ids = (travel: TravelMap) => travel.parties.map(({ id }) => id);

    it('deletes one, whose PCs and time the first gets, and puts it back as both were', () => {
      const { commands, store, travel } = setup({ parties: [first, scouts, patrol] });
      const back = commands.do('m1', { does: 'remove-party', partyId: 'scouts' });
      expect(ids(travel())).toEqual(['m1', 'patrol']);
      expect(travel().parties[0].behind).toBe(0);
      const sent = { partyId: 'scouts', undoId: null };
      expect(store.sendToMap).toHaveBeenLastCalledWith('travel/party/remove', sent, 'm1');
      const again = commands.do('m1', back!);
      expect(travel().parties).toEqual([first, patrol, scouts]);
      expect(store.sendToMap.mock.calls.slice(1)).toEqual([
        ['travel/party/add', scouts, 'm1'],
        ['travel/party/behind', { partyId: 'm1', behind: 2 * HOURS }, 'm1'],
      ]);
      expect(again).toEqual({ does: 'remove-party', partyId: 'scouts' });
      expect(commands.do('m1', { does: 'remove-party', partyId: 'm1' })).toBeNull();
      expect(commands.do('m1', { does: 'add-party', party: scouts })).toBeNull();
    });

    const join = (characterIds: string[], partyId: string): TravelStep => ({
      does: 'join',
      moves: [{ characterIds, partyId }],
    });

    it('moves several at once, and each back to where they were', () => {
      const orcs = { ...patrol, members: ['orc'] };
      const { commands, store, travel } = setup({ parties: [first, scouts, orcs] });
      const back = commands.do('m1', join(['ari', 'orc', 'bo'], 'm1'));
      expect(travel().parties.map(({ members }) => members)).toEqual([[], [], []]);
      expect(store.sendToMap).toHaveBeenLastCalledWith(
        'travel/party/member',
        { characterIds: ['ari', 'orc'], partyId: 'm1' }, // Bo is there already
        'm1',
      );
      commands.do('m1', back!);
      expect(travel().parties.map(({ members }) => members)).toEqual([[], ['ari'], ['orc']]);
    });

    it('deletes a party of NPCs with those in it, and puts them back with it', () => {
      const orcs = { ...patrol, members: ['orc'] };
      const { commands, store } = setup({ parties: [first, orcs] });
      const back = commands.do('m1', { does: 'remove-party', partyId: 'patrol' });
      const { undoId } = store.sendToMap.mock.lastCall![1] as { undoId: string };
      expect(undoId).toBeTruthy();
      commands.do('m1', back!);
      expect(store.sendToMap).toHaveBeenCalledWith('travel/party/add', orcs, 'm1');
      expect(restoreDeleted).toHaveBeenCalledWith(undoId);
    });

    it('asks for new PCs and NPCs in a party, and for those of other maps', () => {
      const { commands, store } = setup();
      const token = { type: 'NPC', label: 'Orc' } as AddTokenCommand;
      commands.addToParty('m1', 'patrol', token, 'r1');
      const added = { partyId: 'patrol', token };
      expect(store.sendToMap).toHaveBeenLastCalledWith(
        ...['travel/party/people/add', added, 'm1', 'r1'],
      );
      commands.bringToParty('m1', 'patrol', ['t1'], 'r2');
      const brought = { partyId: 'patrol', tokenIds: ['t1'] };
      expect(store.sendToMap).toHaveBeenLastCalledWith(
        ...['travel/party/people/bring', brought, 'm1', 'r2'],
      );
    });

    it('moves a PC to another and back, and lets one behind wait for the time', () => {
      const { commands, store, travel } = setup({ parties: [first, scouts] });
      const back = commands.do('m1', join(['ari'], 'm1'));
      expect(travel().parties[1].members).toEqual([]);
      expect(back).toEqual(join(['ari'], 'scouts'));
      commands.do('m1', back!);
      expect(travel().parties[1].members).toEqual(['ari']);
      const joined = { characterIds: ['ari'], partyId: 'scouts' };
      expect(store.sendToMap).toHaveBeenLastCalledWith('travel/party/member', joined, 'm1');
      expect(commands.do('m1', back!)).toBeNull();

      const late = commands.do('m1', { does: 'behind', partyId: 'm1', behind: 0 });
      expect(travel().parties[0].behind).toBe(0);
      expect(late).toEqual({ does: 'behind', partyId: 'm1', behind: 2 * HOURS });
      expect(commands.do('m1', { does: 'behind', partyId: 'm1', behind: 0 })).toBeNull();
      commands.do('m1', late!);
      expect(travel().parties).toEqual([first, scouts]);
    });

    it('keeps what is around another party explored as one is put back', () => {
      const { commands, store, travel } = setup({
        parties: [{ ...first, hex: null }, { ...scouts, hex: null }, patrol],
      });
      const back = commands.do('m1', { does: 'party', partyId: 'm1', hex: 19, unexplore: null });
      commands.do('m1', { does: 'party', partyId: 'scouts', hex: 20, unexplore: null });
      const around = new LandGrid('HEX_FLAT', travel().columns, travel().rows).around(20, 1);
      commands.do('m1', back!);
      expect(travel().parties[0].hex).toBeNull();
      expect(explored(travel())).toEqual([...around].sort((a, b) => a - b));
      const { unexplore } = store.sendToMap.mock.lastCall![1];
      expect(unexplore.length).toBeGreaterThan(0);
      expect(unexplore.filter((hex: number) => around.includes(hex))).toEqual([]);
    });

    it('explores nothing around NPCs, whom the players see once they are not hidden', () => {
      const { commands, store, travel } = setup({ parties: [first, patrol] });
      commands.do('m1', { does: 'party', partyId: 'patrol', hex: 19, unexplore: null });
      expect(travel().parties[1].hex).toBe(19);
      expect(explored(travel())).toEqual([]);
      commands.setPartyHidden('m1', travel().parties[1], false);
      expect(travel().parties[1]).toMatchObject({ hidden: false, hex: 19 });
      const shown = { partyId: 'patrol', hidden: false };
      expect(store.sendToMap).toHaveBeenLastCalledWith('travel/party/hidden', shown, 'm1');
    });
  });

  it('adds, moves and removes a site, each with the step back', () => {
    const { commands, store, travel } = setup();
    const site = travelSite();
    const remove = commands.do('m1', { does: 'site', id: site.id, site, isNew: true });
    expect(travel().sites).toEqual([site]);
    expect(store.sendToMap).toHaveBeenLastCalledWith('travel/site/add', site, 'm1');
    expect(remove).toEqual({ does: 'site', id: site.id, site: null });

    const back = commands.do('m1', { does: 'site', id: site.id, site: { ...site, name: 'Weiss' } });
    expect(travel().sites[0].name).toBe('Weiss');
    expect(back).toEqual({ does: 'site', id: site.id, site });

    commands.do('m1', remove!);
    expect(travel().sites).toEqual([]);
    expect(store.sendToMap).toHaveBeenCalledWith('travel/site/remove', { siteId: site.id }, 'm1');
    // What was typed last goes before the removal, not after it.
    const flushed = store.flushThrottled.mock.invocationCallOrder.at(-1)!;
    expect(flushed).toBeLessThan(store.sendToMap.mock.invocationCallOrder.at(-1)!);
    expect(commands.do('m1', remove!)).toBeNull();

    // Put back, it is not a new one: the server hides it when it does not know it any more.
    commands.do('m1', back!);
    const throttled = { item: site.id, ms: 400 };
    expect(store.sendThrottled).toHaveBeenLastCalledWith('travel/site', site, 'm1', throttled);
  });

  it('moves a site and back, the rest of it as it is by then', () => {
    const { commands, store, travel } = setup();
    const site = travelSite({ hex: 9, place: 1 });
    commands.saveSite('m1', site);
    const back = commands.do('m1', { does: 'move', id: site.id, hex: 12, place: 0 });
    expect(back).toEqual({ does: 'move', id: site.id, hex: 9, place: 1 });
    const sent = { siteId: site.id, hex: 12, place: 0, unhide: false };
    expect(store.sendToMap).toHaveBeenLastCalledWith('travel/site/move', sent, 'm1');
    commands.saveSite('m1', { ...travel().sites[0], hidden: true, playerText: 'Written since' });
    commands.do('m1', back!);
    expect(travel().sites).toEqual([{ ...site, hidden: true, playerText: 'Written since' }]);

    commands.saveSite('m1', travelSite({ id: 'other', hex: 12 }));
    expect(commands.do('m1', { does: 'move', id: site.id, hex: 12, place: 0 })).toBeNull();
    expect(commands.do('m1', { does: 'move', id: 'gone', hex: 3, place: 0 })).toBeNull();
  });

  it('never shows the players a site by moving it, back either', () => {
    const { commands, store, travel } = setup();
    const explore = (hex: number) =>
      commands.do('m1', { does: 'explore', hexes: [hex], explored: true });
    const { id } = travelSite();
    commands.saveSite('m1', travelSite({ hex: 9 }));
    explore(12);
    const back = commands.do('m1', { does: 'move', id, hex: 12, place: 0 })!;
    expect(travel().sites[0].hidden).toBe(true);
    const again = commands.do('m1', back)!;
    expect(travel().sites[0]).toMatchObject({ hex: 9, hidden: false });
    const sent = { siteId: id, hex: 9, place: 0, unhide: true };
    expect(store.sendToMap).toHaveBeenLastCalledWith('travel/site/move', sent, 'm1');

    commands.do('m1', again);
    explore(9); // where it was is explored by the time the move is taken back
    commands.do('m1', back);
    expect(travel().sites[0]).toMatchObject({ hex: 9, hidden: true });

    commands.saveSite('m1', travelSite({ hex: 9 }));
    const home = commands.do('m1', { does: 'move', id, hex: 20, place: 0 })!;
    commands.do('m1', home);
    expect(travel().sites[0]).toMatchObject({ hex: 9, hidden: true });
  });

  it('shows a changed site at once, and sends it now and then', () => {
    const { commands, store, travel } = setup();
    const site = travelSite({ name: 'Weiss' });
    commands.saveSite('m1', site);
    expect(travel().sites).toEqual([site]);
    expect(store.sendThrottled).toHaveBeenCalledWith('travel/site', site, 'm1', {
      item: 'weis',
      ms: 400,
    });
  });

  describe('typing in a site', () => {
    let load: Observable<BoardSnapshot>;
    async function typing() {
      vi.useFakeTimers();
      load = of(campaignSnapshot());
      const { store, sent, lose, reconnect } = await boardSession({ api: { board: () => load } });
      const site = travelSite({ hex: 9 });
      store.updateBoard((board) => ({
        ...board,
        maps: board.maps.map((map) => ({
          ...map,
          gridShape: 'HEX_FLAT',
          travel: { ...travelMap(), sites: [site] },
        })),
      }));
      sent.length = 0;
      const now = () => store.board()!.maps[0].travel!.sites[0];
      const commands = TestBed.inject(TravelCommands);
      return { commands, store, sent, site, now, lose, reconnect };
    }
    afterEach(() => {
      vi.useRealTimers();
      localStorage.clear();
      sessionStorage.clear();
    });

    it('saves it after a pause, or at once when asked', async () => {
      const { commands, store, sent, site, now } = await typing();
      const before = store.board();
      commands.typeSite('m1', site.id, { gmText: 'Wol' });
      commands.typeSite('m1', site.id, { gmText: 'Wolves' });
      expect(store.board()).toBe(before);
      expect(sent).toEqual([]);

      vi.advanceTimersByTime(10_000);
      expect(now().gmText).toBe('Wolves');
      const saved = { destination: 'map/m1/travel/site', body: { ...site, gmText: 'Wolves' } };
      expect(sent.filter((c) => c.destination.includes('travel'))).toEqual([saved]);

      commands.typeSite('m1', site.id, { name: 'Weiss' });
      commands.flushSites();
      expect(now()).toMatchObject({ name: 'Weiss', gmText: 'Wolves' });
    });

    it('hides a site before what was typed in it is sent, and shows it after', async () => {
      const { commands, sent, site, now } = await typing();
      const told = () =>
        sent.splice(0).map((c) => [c.destination, c.body as { playerText?: string }] as const);
      const hides = (hidden: boolean) => ['map/m1/travel/site/hidden', { siteId: site.id, hidden }];

      commands.typeSite('m1', site.id, { playerText: 'The king did it' });
      commands.setSiteHidden('m1', site.id, true);
      const text = expect.objectContaining({ playerText: 'The king did it' });
      expect(told()).toEqual([hides(true), ['map/m1/travel/site', text]]);
      expect(now()).toMatchObject({ hidden: true, playerText: 'The king did it' });

      commands.typeSite('m1', site.id, { playerText: 'A hole' });
      commands.setSiteHidden('m1', site.id, false);
      const clean = expect.objectContaining({ playerText: 'A hole' });
      expect(told()).toEqual([['map/m1/travel/site', clean], hides(false)]);
      expect(now()).toMatchObject({ hidden: false, playerText: 'A hole' });
    });

    it('hides a site without the text that could not be saved, which the GM saves or discards', async () => {
      const { commands, store, sent, site, lose, reconnect } = await typing();
      const board = store.board()!;
      lose();
      commands.typeSite('m1', site.id, { playerText: 'A trap' });
      load = of(board as unknown as BoardSnapshot);
      await reconnect();
      const ofSite = () => sent.splice(0).filter((c) => c.destination.includes('travel/site'));
      ofSite();
      commands.setSiteHidden('m1', site.id, true);
      expect(ofSite()).toEqual([
        { destination: 'map/m1/travel/site/hidden', body: { siteId: site.id, hidden: true } },
      ]);
      expect(commands.unsavedOf('m1', site.id)).toEqual({ playerText: 'A trap' });
      commands.settleUnsaved('m1', site.id, 'save');
      expect(ofSite()).toEqual([
        {
          destination: 'map/m1/travel/site',
          body: expect.objectContaining({ playerText: 'A trap', hidden: true }) as unknown,
        },
      ]);
    });

    it('changes a site as it is by then, with what was typed in it', async () => {
      const { commands, sent, site, now } = await typing();
      commands.typeSite('m1', site.id, { gmText: 'Wolves' });
      commands.do('m1', { does: 'move', id: site.id, hex: 11, place: 0 });
      commands.typeSite('m1', site.id, { playerText: 'A hole' });
      sent.length = 0;
      commands.editSite('m1', site.id, { name: 'Weiss' });
      expect(now()).toMatchObject({
        ...{ hex: 11, name: 'Weiss', gmText: 'Wolves', playerText: 'A hole' },
      });
      vi.advanceTimersByTime(400);
      const last = sent.filter((c) => c.destination === 'map/m1/travel/site').at(-1)!;
      expect(last.body).toMatchObject({ name: 'Weiss', gmText: 'Wolves', playerText: 'A hole' });
    });

    it('keeps the text as the site is moved, hidden, or deleted and put back', async () => {
      const { commands, site, now } = await typing();
      commands.typeSite('m1', site.id, { gmText: 'Wolves' });
      commands.do('m1', { does: 'move', id: site.id, hex: 12, place: 0 });
      expect(now()).toMatchObject({ hex: 12, gmText: 'Wolves' });

      commands.typeSite('m1', site.id, { playerText: 'A hole' });
      commands.setSiteHidden('m1', site.id, true);
      expect(now()).toMatchObject({ hex: 12, hidden: true, playerText: 'A hole' });

      commands.typeSite('m1', site.id, { name: 'Wolf cave' });
      const back = commands.do('m1', { does: 'site', id: site.id, site: null })!;
      commands.typeSite('m1', site.id, { name: 'Nobody hears' });
      commands.flushSite(site.id);
      expect(now()).toBeUndefined();
      commands.do('m1', back);
      expect(now()).toMatchObject({ name: 'Wolf cave', playerText: 'A hole' });
    });
  });

  it('does nothing on a map that is gone, or is no travel map', () => {
    const { commands } = setup();
    expect(commands.do('m2', { does: 'explore', hexes: [1], explored: true })).toBeNull();
  });

  it('leaves what the party looks like to the server', () => {
    const { commands, store } = setup();
    const look = { name: 'The Lucky Few', imageId: 'pic' };
    commands.setPartyLook('m1', { id: 'scouts', ...look });
    expect(store.sendToMap).toHaveBeenCalledWith(
      'travel/party-look',
      { ...look, partyId: 'scouts' },
      'm1',
    );
  });

  it('puts a picture under the map, moves it and takes it away', () => {
    const { commands, store, travel } = setup();
    const picture = { imageId: 'pic', scale: 2, x: 1, y: -3 };
    commands.setPicture('m1', picture);
    expect(travel().picture).toEqual(picture);
    expect(store.sendToMap).toHaveBeenLastCalledWith('travel/picture', picture, 'm1');
    const sent = store.sendToMap.mock.calls.length;
    expect(commands.swapPicture('another', 'original')).toBe(false);
    expect(store.sendToMap).toHaveBeenCalledTimes(sent);
    expect(commands.swapPicture(picture.imageId!, 'original')).toBe(true); // lies as it did
    expect(travel().picture).toEqual({ ...picture, imageId: 'original' });
    commands.setPicture('m1', { ...picture, imageId: null });
    expect(travel().picture).toBeNull();
  });
});
