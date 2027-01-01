import { PICTURE_SHRINKER } from '../../uploads/picture-uploads.service';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import { stubPictureSizes } from '../../../testing/picture-sizes';
import { TRAVEL_TIMES, travelMap, travelSite, travelParty } from '../../../testing/travel-map';
import { CampaignImages } from '../../core/commands/campaign-images';
import { TravelCommands, TravelStep } from '../../core/commands/travel-commands';
import type { MapState, TravelMap } from '../../core/models';
import { ToolSwitch } from '../../core/tool-switch';
import { Land } from '../../travel/land';
import { NoticeService } from '../../ui/notices';
import { BoardTravel } from './board-travel';
import { BoardUndo } from './board-undo';
import { BoardView } from './board-view';

function setup(
  fields: Partial<TravelMap> = {},
  { gm = true, on = true, tokens = [] as object[], kept = [] as object[] } = {},
) {
  const travelOf = (more: Partial<TravelMap>) => ({ ...travelMap(), ...more });
  const map = (id: string) =>
    ({
      ...{ id, gridShape: 'HEX_FLAT', travel: travelOf(fields) },
      tokens: id === 'm1' ? kept : [],
    }) as unknown as MapState;
  const maps = signal([map('m1'), map('m2')]);
  const activeMapId = signal('m1');
  const seesAsGm = signal(gm);
  const me = signal({ participantId: 'p1', sessionId: 's1' });
  const store = {
    activeMapId,
    activeMap: computed(() => maps().find((m) => m.id === activeMapId())),
    board: computed(() => ({ maps: [...maps(), { id: 'm3', name: 'The cave', tokens }] })),
    seesAsGm,
    isGm: seesAsGm,
    me,
    requireSessionId: () => me().sessionId,
    viewAsPlayers: signal(false),
    boardIsCurrent: signal(true),
    showError: vi.fn(),
    imageUrl: (id: string) => id,
  };
  const commands = {
    saveSite: vi.fn(),
    editSite: vi.fn(),
    flushSite: vi.fn(),
    flushSites: vi.fn(),
    typeSite: vi.fn(),
    unsavedOf: vi.fn(() => ({ gmText: 'Wolves' })),
    heldOf: vi.fn(() => ({ gmText: 'Wolves' })),
    settleUnsaved: vi.fn(),
    allSaved: vi.fn(() => true),
    setSiteHidden: vi.fn(),
    setRules: vi.fn(),
    setPartyLook: vi.fn(),
    setPartyHidden: vi.fn(),
    setPicture: vi.fn(),
    bringToParty: vi.fn(),
  };
  const undo = {
    adding: vi.fn(() => () => 'request'),
    travel: vi.fn<(mapId: string, step: TravelStep, told?: string) => void>(),
  };
  const view = { centerOn: vi.fn() };
  const images = { uploadImage: vi.fn(async () => 'up-1') };
  const shrink = vi.fn(async (): Promise<File | null> => null);
  TestBed.configureTestingModule({
    providers: [
      BoardTravel,
      ...provideBoardStore(store),
      { provide: TravelCommands, useValue: commands },
      { provide: BoardUndo, useValue: undo },
      { provide: BoardView, useValue: view },
      { provide: CampaignImages, useValue: images },
      { provide: PICTURE_SHRINKER, useValue: shrink },
      { provide: ToolSwitch, useValue: { has: () => on } },
    ],
  });
  const change = (more: Partial<TravelMap>) =>
    maps.update((all) => all.map((m) => ({ ...m, travel: { ...m.travel!, ...more } })));
  return {
    travel: TestBed.inject(BoardTravel),
    notices: TestBed.inject(NoticeService),
    ...{ view, store, commands, undo, images, shrink, change, activeMapId },
  };
}

describe('BoardTravel', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('tells about the hex picked, or else the one the party is in', () => {
    const parties = [travelParty({ hex: 5 })];
    const { travel } = setup({ parties, sites: [travelSite({ hex: 9 })] });
    expect(travel.here()).toMatchObject({ hex: 5, parties, site: null });
    travel.pickedHex.set(9);
    expect(travel.here()).toMatchObject({ hex: 9, parties: [], site: { name: 'Weis' } });
  });

  it('forgets what is picked, placed and open when another map is shown', () => {
    const { travel, activeMapId } = setup({ sites: [travelSite()] });
    travel.open('weis');
    travel.startPlacing('weis');
    activeMapId.set('m2');
    expect(travel.pickedHex()).toBeNull();
    expect(travel.placing()).toBeNull();
    expect(travel.openSites()).toEqual([]);
  });

  it('says that the party was placed, at first and later', () => {
    const { travel, undo, change } = setup();
    travel.pickedHex.set(4);
    travel.placeParty(4);
    const step = { does: 'party', partyId: 'm1', hex: 4, unexplore: null };
    expect(undo.travel).toHaveBeenLastCalledWith('m1', step, 'The party placed here');
    expect(travel.pickedHex()).toBeNull();

    change({ parties: [travelParty({ hex: 4 })] });
    travel.placeParty(6);
    expect(undo.travel.mock.lastCall![2]).toBe('The party placed here');
  });

  it.each([
    [[3], true, '1 hex marked as explored'],
    [[3, 4], false, '2 hexes marked as unexplored'],
  ])('tells how many hexes were marked', (hexes, explored, told) => {
    const { travel, undo } = setup();
    travel.explore('m1', hexes, explored);
    expect(undo.travel).toHaveBeenCalledWith('m1', { does: 'explore', hexes, explored }, told);
  });

  describe('a new site', () => {
    it('opens, and is hidden only where the players have been', () => {
      const land = Land.changed(travelMap(), { explored: [7] });
      const { travel, undo } = setup({ explored: land.explored });
      travel.placeSite(7);
      const placed = () => undo.travel.mock.lastCall![1] as Extract<TravelStep, { does: 'site' }>;
      expect(placed().site).toMatchObject({ hex: 7, hidden: true, name: '' });
      expect(undo.travel.mock.lastCall![2]).toBeUndefined();
      expect(travel.newSiteId()).toBe(placed().id);
      expect(travel.placing()).toBeNull();

      travel.placeSite(8);
      expect(placed().site).toMatchObject({ hex: 8, hidden: false });
    });

    it('is not put where there is one already', () => {
      const { travel, undo, notices } = setup({ sites: [travelSite({ hex: 7 })] });
      travel.placeSite(7);
      expect(undo.travel).not.toHaveBeenCalled();
      expect(notices.notices().at(-1)?.text).toContain('Weis is in that hex already');
    });

    it('is the GM’s alone to add, while the campaign has travel maps', () => {
      const { travel, undo } = setup({}, { on: false });
      travel.placeSite(7);
      expect(undo.travel).not.toHaveBeenCalled();
    });
  });

  it('shows a site in the middle of the view, its hex picked unless the land is painted or a site moved', () => {
    const { travel, view } = setup({ sites: [travelSite({ hex: 9 })] });
    const { x, y } = travel.centerOf(9)!;
    travel.showSite('weis');
    expect(view.centerOn).toHaveBeenCalledExactlyOnceWith(x, y);
    expect(travel.pickedHex()).toBe(9);

    travel.pickedHex.set(null);
    travel.painting.set(true);
    travel.showSite('weis');
    expect(travel.pickedHex()).toBeNull();
    travel.painting.set(false);
    travel.startPlacing('weis');
    travel.showSite('weis');
    expect(travel.pickedHex()).toBeNull();
    expect(view.centerOn).toHaveBeenCalledTimes(3);

    travel.showSite('gone');
    expect(view.centerOn).toHaveBeenCalledTimes(3);
  });

  it('moves a site to the next hex clicked, or leaves it in its own', () => {
    const site = travelSite({ hex: 7 });
    const { travel, undo } = setup({ sites: [site] });
    travel.startPlacing('weis');
    travel.placeSite(7);
    expect(undo.travel).not.toHaveBeenCalled();
    travel.startPlacing('weis');
    travel.placeSite(8);
    const step = { does: 'move', id: 'weis', hex: 8, place: 0 };
    expect(undo.travel).toHaveBeenCalledWith('m1', step, 'Weis moved');
  });

  it('opens the site of a hex double-clicked, and nothing where there is none', () => {
    const { travel, commands, undo } = setup({ sites: [travelSite({ hex: 7 })] });
    travel.openHex(8);
    expect(travel.openSites()).toEqual([]);
    travel.pickedHex.set(7);
    travel.openHex(7);
    expect(travel.openSites().map((s) => s.id)).toEqual(['weis']);
    expect(travel.pickedHex()).toBeNull();
    expect(undo.travel).not.toHaveBeenCalled();
    travel.close('weis');
    expect(commands.flushSite).toHaveBeenCalledWith('weis');
    expect(travel.openSites()).toEqual([]);
  });

  it('brings the window used last to the front', () => {
    const sites = [travelSite(), travelSite({ id: 'cave', hex: 3 })];
    const { travel } = setup({ sites });
    travel.open('weis');
    travel.open('cave');
    expect(travel.depthOf('cave')).toBeGreaterThan(travel.depthOf('weis'));
    travel.bringToFront('weis');
    expect(travel.depthOf('weis')).toBeGreaterThan(travel.depthOf('cave'));
    expect(travel.openSites().map((s) => s.id)).toEqual(['weis', 'cave']); // the windows stay put
  });

  it('hands on what is typed in a site, and has it saved when another map is shown', () => {
    const { travel, commands, activeMapId } = setup({ sites: [travelSite()] });
    travel.typeSite('weis', { gmText: 'Wolves' });
    expect(commands.typeSite).toHaveBeenCalledWith('m1', 'weis', { gmText: 'Wolves' });
    expect(travel.unsavedOf('weis')).toEqual({ gmText: 'Wolves' });
    expect(commands.unsavedOf).toHaveBeenCalledWith('m1', 'weis');
    expect(travel.heldOf('weis')).toEqual({ gmText: 'Wolves' });
    expect(commands.heldOf).toHaveBeenCalledWith('m1', 'weis');
    commands.allSaved.mockReturnValueOnce(false);
    travel.setSiteHidden('weis', false);
    expect(commands.setSiteHidden).not.toHaveBeenCalled();
    travel.settleUnsaved('weis', 'save');
    expect(commands.settleUnsaved).toHaveBeenCalledWith('m1', 'weis', 'save');
    TestBed.tick();
    commands.flushSites.mockClear();
    activeMapId.set('m2');
    TestBed.tick();
    expect(commands.flushSites).toHaveBeenCalledOnce();
  });

  it('hands on what is changed of a site, and deletes it with Undo', () => {
    const { travel, commands, undo } = setup({ sites: [travelSite()] });
    travel.editSite('weis', { name: 'Weiss' });
    expect(commands.editSite).toHaveBeenCalledWith('m1', 'weis', { name: 'Weiss' });
    travel.setSiteHidden('weis', true);
    expect(commands.setSiteHidden).toHaveBeenCalledWith('m1', 'weis', true);
    travel.deleteSite('weis');
    const step = { does: 'site', id: 'weis', site: null };
    expect(undo.travel).toHaveBeenCalledWith('m1', step, 'Weis deleted');
  });

  it('lets go of the site to place, then of the hex picked', () => {
    const { travel } = setup({ sites: [travelSite()] });
    travel.startPlacing('weis');
    expect(travel.escape()).toBe(true);
    travel.pickedHex.set(3);
    expect(travel.escape()).toBe(true);
    expect(travel.escape()).toBe(false);
  });

  it('puts the tool away when it is asked for again', () => {
    const { travel } = setup({ sites: [travelSite()] });
    travel.startPlacing('weis');
    expect(travel.placing()).toEqual({ siteId: 'weis' });
    travel.startPlacing('weis');
    expect(travel.placing()).toBeNull();
  });

  it('changes the party’s name or picture and keeps the other', async () => {
    const { travel, commands, images, store } = setup({
      parties: [travelParty({ hex: 1, name: 'The Few', imageId: 'old' })],
    });
    travel.setPartyLook('m1', { imageId: null });
    expect(commands.setPartyLook).toHaveBeenLastCalledWith('m1', {
      id: 'm1',
      name: 'The Few',
      imageId: null,
    });
    await travel.setPartyPicture('m1', new File([], 'few.png'));
    expect(commands.setPartyLook).toHaveBeenLastCalledWith('m1', {
      id: 'm1',
      name: 'The Few',
      imageId: 'up-1',
    });
    images.uploadImage.mockRejectedValueOnce(new Error('too large'));
    await travel.setPartyPicture('m1', new File([], 'few.png'));
    expect(store.showError).toHaveBeenCalledOnce();
  });

  it.each([
    ['still has the smaller one', 'small', 1],
    ['has another picture since', 'other', 0],
  ])('gives the party its original picture when asked, if it %s', async (_when, now, times) => {
    const { travel, commands, images, shrink, notices, change } = setup({
      parties: [travelParty({ id: 'm1' })],
    });
    shrink.mockResolvedValueOnce(new File(['x'], 'few.webp'));
    images.uploadImage.mockResolvedValueOnce('small').mockResolvedValueOnce('original');
    await travel.setPartyPicture('m1', new File(['xxx'], 'few.png'));
    change({ parties: [travelParty({ id: 'm1', imageId: now })] });
    commands.setPartyLook.mockClear();
    notices.act(notices.notices()[0].id);
    await new Promise((resolve) => setTimeout(resolve));
    expect(commands.setPartyLook).toHaveBeenCalledTimes(times);
  });

  it('leaves what was chosen for a party while another was uploaded, and keeps its new name', async () => {
    const { travel, commands, images, change } = setup({ parties: [travelParty({ id: 'm1' })] });
    let uploaded!: (id: string) => void;
    const slowly = () => new Promise<string>((resolve) => (uploaded = resolve));
    images.uploadImage.mockImplementationOnce(slowly);
    const first = travel.setPartyPicture('m1', new File([], 'spoiler.png'));
    await vi.waitFor(() => expect(images.uploadImage).toHaveBeenCalled());
    travel.setPartyLook('m1', { imageId: null });
    uploaded('spoiler');
    await first;
    expect(commands.setPartyLook.mock.calls.map(([, look]) => look.imageId)).toEqual([null]);

    images.uploadImage.mockImplementationOnce(slowly);
    const second = travel.setPartyPicture('m1', new File([], 'few.png'));
    await vi.waitFor(() => expect(images.uploadImage).toHaveBeenCalledTimes(2));
    travel.setPartyLook('m1', { name: 'The Many' }); // no choice of a picture
    change({ parties: [travelParty({ id: 'm1', name: 'The Many' })] });
    uploaded('few');
    await second;
    expect(commands.setPartyLook).toHaveBeenLastCalledWith('m1', {
      id: 'm1',
      name: 'The Many',
      imageId: 'few',
    });
  });

  it('changes how far is explored and how long hexes take, one without the other', () => {
    const { travel, commands } = setup();
    travel.setExploredAround(3);
    expect(commands.setRules).toHaveBeenLastCalledWith('m1', {
      exploredAround: 3,
      times: TRAVEL_TIMES,
      encounters: [],
    });
    travel.setTimes({ hexKm: 5 });
    expect(commands.setRules).toHaveBeenLastCalledWith('m1', {
      exploredAround: 1,
      times: { ...TRAVEL_TIMES, hexKm: 5 },
      encounters: [],
    });
    const wolves = {
      terrain: null,
      vegetation: 'FOREST',
      percent: 20,
      projectId: null,
      table: null,
    };
    travel.setEncounters([wolves]);
    expect(commands.setRules).toHaveBeenLastCalledWith('m1', {
      exploredAround: 1,
      times: TRAVEL_TIMES,
      encounters: [wolves],
    });
  });

  describe('a site dragged', () => {
    const explored = (hexes: number[]) => {
      const { explored: bits } = Land.changed(travelMap(), { explored: hexes });
      return bits;
    };

    it('moves there, with Undo, but not onto another one', () => {
      const { travel, undo, notices } = setup({
        sites: [travelSite({ hex: 9 }), travelSite({ id: 'cave', hex: 4, name: 'Cave' })],
      });
      const { id } = travelSite();
      travel.moveSite(id, 4, 0);
      expect(undo.travel).not.toHaveBeenCalled();
      expect(notices.notices().at(-1)?.text).toContain('Cave is in that hex already');
      travel.moveSite(id, 12, 2);
      expect(undo.travel).toHaveBeenCalledExactlyOnceWith(
        'm1',
        { does: 'move', id, hex: 12, place: 2 },
        'Weis moved',
      );
    });

    it('is not shown to the players by the move, unless they had found it', () => {
      const { travel, undo, change } = setup({
        explored: explored([12]),
        sites: [travelSite({ hex: 9 })],
      });
      const { id } = travelSite();
      travel.moveSite(id, 12, 0);
      expect(undo.travel).toHaveBeenLastCalledWith(
        'm1',
        { does: 'move', id, hex: 12, place: 0 },
        'Weis moved, and hidden: the players have explored that hex.',
      );
      change({ explored: explored([9, 12]) });
      travel.moveSite(id, 12, 0);
      expect(undo.travel).toHaveBeenLastCalledWith(
        'm1',
        { does: 'move', id, hex: 12, place: 0 },
        'Weis moved',
      );
    });

    it('is the GM’s alone to move', () => {
      const { travel, undo } = setup({ sites: [travelSite({ hex: 9 })] }, { gm: false });
      travel.moveSite(travelSite().id, 12, 0);
      expect(undo.travel).not.toHaveBeenCalled();
    });
  });

  it('moves a site to another place in its hex, but nothing when it is there already', () => {
    const { travel, undo } = setup({ sites: [travelSite({ hex: 9, place: 2 })] });
    travel.startPlacing('weis');
    travel.placeSite(9, 2);
    expect(undo.travel).not.toHaveBeenCalled();
    travel.startPlacing('weis');
    travel.placeSite(9, 5);
    expect(undo.travel).toHaveBeenCalledExactlyOnceWith(
      'm1',
      { does: 'move', id: 'weis', hex: 9, place: 5 },
      'Weis moved',
    );
  });

  describe('the picture painted over', () => {
    const picture = { imageId: 'old', scale: 0.5, x: 10, y: 20 };
    beforeEach(() =>
      stubPictureSizes((what) => {
        if (what === 'broken') {
          throw new Error('broken');
        }
        return what === 'other' ? { width: 300, height: 900 } : { width: 1000, height: 800 };
      }),
    );
    afterEach(() => vi.unstubAllGlobals());

    it('is fitted to the map, uploaded or chosen', async () => {
      const { travel, commands } = setup();
      await travel.uploadPicture(new File([], 'land.png'));
      expect(commands.setPicture).toHaveBeenLastCalledWith(
        'm1',
        expect.objectContaining({ imageId: 'up-1' }),
      );
      await travel.choosePicture('other');
      const [, fitted] = commands.setPicture.mock.lastCall!;
      expect(fitted).toMatchObject({ imageId: 'other', y: 0 });
      expect(fitted.x).toBeGreaterThan(0);
    });

    it.each(['chosen', 'removed', 'brought back'])(
      'leaves what was %s while another was uploaded',
      async (what) => {
        const { travel, commands, images } = setup({ picture });
        const notices = TestBed.inject(NoticeService);
        if (what === 'brought back') {
          travel.removePicture();
        }
        let uploaded!: (id: string) => void;
        images.uploadImage.mockReturnValueOnce(new Promise((resolve) => (uploaded = resolve)));
        const first = travel.uploadPicture(new File([], 'land.png'));
        await vi.waitFor(() => expect(images.uploadImage).toHaveBeenCalled());
        if (what === 'chosen') {
          await travel.choosePicture('other');
        } else if (what === 'removed') {
          travel.removePicture();
        } else {
          notices.act(notices.notices()[0].id);
        }
        uploaded('late');
        await first;
        expect(commands.setPicture.mock.lastCall![1].imageId).toBe(
          { chosen: 'other', removed: null, 'brought back': picture.imageId }[what],
        );
      },
    );

    it('gives way to a later choice at every step', async () => {
      const { travel, commands, images } = setup({ picture });
      const first = travel.uploadPicture(new File([], 'land.png'));
      travel.removePicture(); // while the file's size is read
      await first;
      const slow = travel.choosePicture('other');
      travel.removePicture(); // while that picture is loaded
      await slow;
      expect(images.uploadImage).not.toHaveBeenCalled();
      expect(commands.setPicture.mock.calls.map(([, p]) => p.imageId)).toEqual([null, null]);
    });

    it('lies where the one before was placed meanwhile, and waits for a board being loaded', async () => {
      const { travel, commands, change, store } = setup({ picture });
      const sizes = travel.choosePicture('as-large');
      change({ picture: { ...picture, x: 77 } });
      await sizes;
      expect(commands.setPicture).toHaveBeenLastCalledWith('m1', {
        ...picture,
        x: 77,
        imageId: 'as-large',
      });
      commands.setPicture.mockClear();
      store.boardIsCurrent.set(false);
      await travel.choosePicture('as-large');
      expect(commands.setPicture).not.toHaveBeenCalled();
      expect(store.showError).toHaveBeenCalledWith(
        expect.stringContaining('Choose the picture again'),
      );
    });

    it('is not uploaded once the campaign it was chosen in has been left', async () => {
      const { travel, images, store } = setup();
      const uploading = travel.uploadPicture(new File([], 'land.png'));
      store.me.set({ participantId: 'p1', sessionId: 's2' });
      await uploading;
      expect(images.uploadImage).not.toHaveBeenCalled();
      expect(store.showError).toHaveBeenCalledWith(expect.stringContaining('no longer open'));
    });

    it('takes the place of one as large, and is fitted anew after another', async () => {
      const { travel, commands } = setup({ picture });
      await travel.choosePicture('as-large');
      expect(commands.setPicture).toHaveBeenLastCalledWith('m1', {
        ...picture,
        imageId: 'as-large',
      });
      await travel.choosePicture('other');
      expect(commands.setPicture.mock.lastCall![1].y).toBe(0);
    });

    it('is put on the map it was chosen for though another is shown meanwhile, and a failure is told', async () => {
      const { travel, commands, store, activeMapId } = setup();
      const choosing = travel.choosePicture('other');
      activeMapId.set('m2');
      await choosing;
      await travel.choosePicture('broken');
      expect(commands.setPicture).toHaveBeenCalledExactlyOnceWith(
        'm1',
        expect.objectContaining({ imageId: 'other' }),
      );
      expect(store.showError).toHaveBeenCalledOnce();
    });

    it('is moved, and removed with Undo', () => {
      const { travel, commands, notices } = setup({ picture });
      travel.placePicture({ x: 40 });
      expect(commands.setPicture).toHaveBeenLastCalledWith('m1', { ...picture, x: 40 });
      travel.removePicture();
      expect(commands.setPicture).toHaveBeenLastCalledWith('m1', { ...picture, imageId: null });
      notices.act(notices.notices()[0].id);
      expect(commands.setPicture).toHaveBeenLastCalledWith('m1', picture);
    });
  });

  describe('with several parties', () => {
    const token = (id: string, owner: string | null, type = 'PC') => ({
      ...{ id, label: id, type, ownerParticipantId: owner, characterId: `c-${id}` },
    });
    const tokens = [token('Tove', 'p1'), token('Bo', 'p2'), token('Tove', 'p1')];
    /** A token as the players have it. */
    const told = (one: (typeof tokens)[number]) => ({ ...one, characterId: null });
    const first = travelParty({ hex: 5 });
    const scouts = travelParty({
      ...{ id: 'scouts', name: 'Scouts', hex: 9, behind: 7200, members: ['c-Tove'] },
    });
    const parties = [first, scouts];

    it('knows the PCs players have, each once, and which of them are the viewer’s', () => {
      const others = [token('Nobody', null), token('Wolf', 'p1', 'NPC')];
      const gm = setup({}, { tokens: [...tokens, ...others] }).travel;
      expect(gm.pcs().map((pc) => pc.id)).toEqual(['Bo', 'Tove']);
      expect(gm.ownPcs()).toHaveLength(2);
      TestBed.resetTestingModule();
      const player = setup({}, { tokens: tokens.map(told), gm: false }).travel;
      expect(player.ownPcs().map((pc) => pc.id)).toEqual(['Tove']);
    });

    it('is about the first until the GM selects another, and for a player about the one their PC is in', () => {
      const { travel, view, change, activeMapId } = setup({ parties }, { tokens });
      expect(travel.severalParties()).toBe(true);
      expect(travel.party()).toBe(first);
      travel.selectParty('scouts', true);
      expect(travel.here()!.hex).toBe(9);
      expect(view.centerOn).toHaveBeenCalledOnce();
      change({ parties: [first] });
      expect(travel.party()).toBe(first); // the one selected is gone
      change({ parties });
      activeMapId.set('m2');
      expect(travel.party()).toBe(first);
      TestBed.resetTestingModule();
      const theirs = { ...scouts, members: [], players: ['p1'] };
      const known = { tokens: tokens.map(told), gm: false };
      expect(setup({ parties: [first, theirs] }, known).travel.party()).toBe(theirs);
    });

    it('has those kept there too: a PC nobody controls, and NPCs, whom players know by their tokens', () => {
      const bo = { ...token('Bo', null), id: 'kept-bo' };
      const orcs = [10, 2].map((n) => ({ ...token(`Orc ${n}`, null, 'NPC'), id: `orc${n}` }));
      const patrol = travelParty({
        ...{ id: 'patrol', kind: 'NPC', name: 'Patrol', members: ['c-Orc 2', 'c-Orc 10'] },
      });
      const { travel } = setup(
        { parties: [...parties, patrol] },
        { tokens, kept: [orcs[0], bo, orcs[1]] },
      );
      expect(travel.pcs().map(({ id }) => id)).toEqual(['kept-bo', 'Tove']);
      expect(travel.peopleIn(patrol).map(({ label }) => label)).toEqual(['Orc 2', 'Orc 10']);
      expect(travel.peopleIn(first).map(({ label }) => label)).toEqual(['Bo']);
      expect(travel.mapsOf(travel.pcs()[0])).toEqual(['The cave']);
      expect(travel.mapsOf(travel.peopleIn(patrol)[0])).toEqual([]);
      expect(travel.ownPeople()).toHaveLength(4);

      TestBed.resetTestingModule();
      const theirs = { ...scouts, members: [], players: ['p1'], tokens: ['kept-bo'] };
      const known = setup(
        { parties: [first, theirs] },
        { tokens: [told(tokens[0])], kept: [told(bo)], gm: false },
      ).travel;
      expect(known.peopleIn(theirs).map(({ label }) => label)).toEqual(['Bo', 'Tove']);
      expect(known.ownPeople().map(({ label }) => label)).toEqual(['Tove']);
    });

    it('offers who is on other maps and in other parties, and has those picked come or move', () => {
      const rat = token('Rat', null, 'NPC');
      const orc = { ...token('Orc', null, 'NPC'), id: 'kept-orc' };
      const { travel, undo, commands } = setup(
        { parties },
        { tokens: [...tokens, rat], kept: [orc] },
      );
      const offered = travel.addableTo(scouts);
      expect(offered.map(({ id, mapName, note, here }) => [id, mapName, note, here])).toEqual([
        ['Tove', 'The cave', 'already here', true],
        ['Bo', 'The cave', 'in The party, moves here', undefined],
        ['Rat', 'The cave', undefined, undefined],
        ['kept-orc', 'Only in the parties here', 'in The party, moves here', undefined],
      ]);
      const patrol = travelParty({ id: 'patrol', kind: 'NPC' });
      expect(travel.addableTo(patrol).map(({ id }) => id)).toEqual(['Rat', 'kept-orc']);

      travel.addFromMaps(scouts, ['Bo', 'Rat', 'kept-orc']);
      const moved = {
        does: 'join',
        moves: [{ characterIds: ['c-Bo', 'c-Orc'], partyId: 'scouts' }],
      };
      expect(undo.travel).toHaveBeenCalledWith('m1', moved, 'Bo and Orc joined Scouts');
      expect(commands.bringToParty).toHaveBeenCalledWith('m1', 'scouts', ['Rat'], 'request');
    });

    it('adds one where the first is, and NPCs nowhere yet, hidden; what is new is selected', () => {
      const { travel, undo } = setup({ parties });
      travel.addParty('PLAYERS', 'Rear guard', ['c-Bo']);
      const [, step, told] = undo.travel.mock.lastCall!;
      expect(told).toBe('Rear guard added');
      expect(step).toMatchObject({
        does: 'add-party',
        party: { name: 'Rear guard', hex: 5, hidden: false, members: ['c-Bo'] },
      });
      travel.addParty('NPC', 'Patrol');
      expect(undo.travel.mock.lastCall![1]).toMatchObject({
        party: { kind: 'NPC', hex: null, hidden: true, members: [] },
      });
    });

    it('places, waits, joins and deletes, each telling whom', () => {
      const { travel, undo, commands } = setup({ parties }, { tokens });
      travel.selectParty('scouts');
      travel.placeParty(12);
      const placed = { does: 'party', partyId: 'scouts', hex: 12, unexplore: null };
      expect(undo.travel).toHaveBeenLastCalledWith('m1', placed, 'Scouts placed here');
      travel.waitForTime(scouts);
      const waited = { does: 'behind', partyId: 'scouts', behind: 0 };
      expect(undo.travel).toHaveBeenLastCalledWith('m1', waited, 'Scouts waited 2 hours');
      travel.joinParty([travel.pcs()[0]], scouts);
      const joined = {
        does: 'join',
        moves: [{ characterIds: ['c-Bo'], partyId: 'scouts' }],
      };
      expect(undo.travel).toHaveBeenLastCalledWith('m1', joined, 'Bo joined Scouts');
      travel.removeParty(scouts);
      const gone = { does: 'remove-party', partyId: 'scouts' };
      expect(undo.travel).toHaveBeenLastCalledWith('m1', gone, 'Scouts deleted');
      travel.setPartyHidden(scouts, true);
      expect(commands.setPartyHidden).toHaveBeenCalledWith('m1', scouts, true);
    });
  });
});
