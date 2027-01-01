import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession, GM } from '../../../testing/board-session';
import { CampaignStat, DerivedValue, HitPoints, Participant } from '../models';
import { RejoinKeysService } from '../rejoin-keys.service';
import { CampaignCommands } from './campaign-commands';

describe('CampaignCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('changes a rule, the players’ roles, the owner, and removes a player', async () => {
    const { sent } = await boardSession();
    const campaign = TestBed.inject(CampaignCommands);

    campaign.updateSettings({ playersDraw: true });
    campaign.setParticipantRole('p-cara', 'GM');
    campaign.offerOwnership('p-cara');
    campaign.withdrawOffer();
    campaign.removeParticipant('p-cara');

    expect(sent).toEqual([
      { destination: 'settings', body: { playersDraw: true } },
      { destination: 'participant/p-cara/role', body: { role: 'GM' } },
      { destination: 'participant/p-cara/offer', body: undefined },
      { destination: 'offer/withdraw', body: undefined },
      { destination: 'participant/p-cara/remove', body: undefined },
    ]);
  });

  it('shows the name the server saved for the campaign', async () => {
    const renameSession = vi.fn(() => of({ name: 'Dark Woods' }));
    const { store } = await boardSession({ api: { renameSession } });

    await TestBed.inject(CampaignCommands).renameCampaign(' Dark Woods ');

    expect(renameSession).toHaveBeenCalledWith('s1', ' Dark Woods ');
    expect(store.board()?.sessionName).toBe('Dark Woods');
    expect(store.me()?.sessionName).toBe('Dark Woods');
  });

  it('shows the states, hit points, skills and gear as the server saved them', async () => {
    const api = {
      saveCampaignStates: vi.fn(() => of([{ id: 'st1', name: 'Prone' }])),
      saveHitPoints: vi.fn(() => of({ enabled: true })),
      saveCampaignSkills: vi.fn(() => of([{ name: 'Dodge' }])),
      saveCampaignGear: vi.fn(() => of([{ id: 'g1', name: 'Rope' }])),
    };
    const { store } = await boardSession({ api });
    const campaign = TestBed.inject(CampaignCommands);

    await campaign.saveCampaignStates([]);
    await campaign.saveHitPoints({} as never);
    await campaign.saveCampaignSkills([], true);
    await campaign.saveCampaignGear([]);

    expect(store.board()).toMatchObject({
      states: [{ id: 'st1', name: 'Prone' }],
      hitPoints: { enabled: true },
      skills: [{ name: 'Dodge' }],
      trackExperience: true,
      gear: [{ id: 'g1', name: 'Rope' }],
    });
  });

  it("keeps the initiative saved in the campaign's settings, and none once turned off", async () => {
    const stored = { formula: 'd20', when: 'ONCE' };
    const api = { saveInitiative: vi.fn(() => of<object | null>(stored)) };
    const { store } = await boardSession({ api });
    const campaign = TestBed.inject(CampaignCommands);
    const settings = store.board()!.settings;

    await campaign.saveInitiative({ formula: 'd20' } as never);
    expect(api.saveInitiative).toHaveBeenCalledWith('s1', { formula: 'd20' });
    expect(store.board()!.settings).toEqual({ ...settings, initiative: stored });

    api.saveInitiative.mockReturnValue(of(null));
    await campaign.saveInitiative(null);
    expect(store.board()!.settings.initiative).toBeNull();
  });

  it("keeps the distances saved in the campaign's settings", async () => {
    const stored = { square: { size: 5, unit: 'ft' }, diagonals: 'ALTERNATE' };
    const api = { saveDistances: vi.fn(() => of(stored)) };
    const { store } = await boardSession({ api });
    const campaign = TestBed.inject(CampaignCommands);
    const settings = store.board()!.settings;

    await campaign.saveDistances(stored as never);

    expect(api.saveDistances).toHaveBeenCalledWith('s1', stored);
    expect(store.board()!.settings).toEqual({ ...settings, distances: stored });
  });

  it('rejects saving the states or the hit points once out of the campaign, sending nothing', async () => {
    const api = {
      saveCampaignStates: vi.fn(() => of([])),
      saveHitPoints: vi.fn(() => of({ enabled: true })),
    };
    const { store } = await boardSession({ api });
    store.goHome();
    const campaign = TestBed.inject(CampaignCommands);

    await expect(campaign.saveCampaignStates([])).rejects.toThrow('Not in a session');
    await expect(campaign.saveHitPoints({} as never)).rejects.toThrow('Not in a session');
    expect(api.saveCampaignStates).not.toHaveBeenCalled();
    expect(api.saveHitPoints).not.toHaveBeenCalled();
  });

  it('keeps how modified stats show and the derived values unless they are saved with the stats', async () => {
    const stats = [{ id: 'str', name: 'Strength', abbreviation: 'STR' }] as CampaignStat[];
    const derived = [{ name: 'Move' }] as DerivedValue[];
    const saveCampaignStats = vi.fn(() => of(stats));
    const { store } = await boardSession({ api: { saveCampaignStats } });
    const campaign = TestBed.inject(CampaignCommands);
    store.board.update((b) => ({
      ...b!,
      statModifierStyle: 'STRUCK',
      derivedValues: derived,
      tablesProjectIds: ['p1'],
    }));

    await campaign.saveCampaignStats(stats);
    expect(store.board()).toMatchObject({
      stats,
      statModifierStyle: 'STRUCK',
      derivedValues: derived,
      tablesProjectIds: ['p1'],
    });

    await campaign.saveCampaignStats(stats, 'DELTA', [], undefined);
    expect(store.board()).toMatchObject({
      statModifierStyle: 'DELTA',
      derivedValues: [],
      tablesProjectIds: [],
    });
    expect(saveCampaignStats).toHaveBeenLastCalledWith(
      's1',
      stats,
      'DELTA',
      [],
      undefined,
      undefined,
    );

    // the attributes likewise: kept unless given
    const fields = [{ key: 'ras', choices: ['Alv'] }];
    await campaign.saveCampaignStats(stats, undefined, undefined, undefined, fields);
    expect(store.board()?.fields).toEqual(fields);
    await campaign.saveCampaignStats(stats);
    expect(store.board()?.fields).toEqual(fields);
  });

  it('loads the stats with how many sheets use each, and adds a member by email', async () => {
    const counts = { stats: [], sheetCounts: { str: 2 } };
    const api = { campaignStats: vi.fn(() => of(counts)), addMember: vi.fn(() => of(undefined)) };
    await boardSession({ api });
    const campaign = TestBed.inject(CampaignCommands);

    expect(await campaign.loadCampaignStats()).toBe(counts);
    await campaign.addMember('dan@example.com');

    expect(api.addMember).toHaveBeenCalledWith('s1', 'dan@example.com');
  });

  it('shows the new join code everywhere', async () => {
    const { store } = await boardSession({
      api: { newJoinCode: () => of({ joinCode: 'NEWCODE9' }) },
    });

    await TestBed.inject(CampaignCommands).newJoinCode();

    expect(store.me()?.joinCode).toBe('NEWCODE9');
    expect(store.board()?.joinCode).toBe('NEWCODE9');
  });

  it('makes a link to come back as a participant, keeping the new key when it is the viewer’s own', async () => {
    const rejoinKey = vi.fn((_s: string, id: string) =>
      of({ rejoinKey: `key-${id}`, joinCode: 'CODE1234' }),
    );
    await boardSession({ api: { rejoinKey } });
    const campaign = TestBed.inject(CampaignCommands);
    const keys = TestBed.inject(RejoinKeysService);
    const cara = { id: 'p-cara', displayName: 'Cara Ann' } as Participant;
    const gwen = { id: 'p-gm', displayName: 'Gwen' } as Participant;

    const link = await campaign.rejoinLink(cara);
    expect(link).toBe(`${location.origin}/#/join/CODE1234?key=key-p-cara&name=Cara+Ann`);
    expect(keys.get('CODE1234')?.rejoinKey).not.toBe('key-p-cara');

    await campaign.rejoinLink(gwen);
    expect(keys.get('CODE1234')).toMatchObject({
      rejoinKey: 'key-p-gm',
      displayName: 'Gwen',
      role: 'GM',
      sessionId: 's1',
    });
  });

  it.each<[string, string, (c: CampaignCommands) => Promise<unknown>, object]>([
    [
      'hit location tables',
      'addHitLocationTables',
      (c) => c.addHitLocationTables([]),
      { added: [], full: [], hitPoints: { tables: ['of s1'] } },
    ],
    ['hit points', 'saveHitPoints', (c) => c.saveHitPoints({} as HitPoints), { of: 's1' }],
    ['picture', 'saveCampaignPicture', (c) => c.setCampaignPicture('of s1'), { of: 's1' }],
    ['name', 'renameSession', (c) => c.renameCampaign('Of s1'), { name: 'Of s1' }],
    ['join code', 'newJoinCode', (c) => c.newJoinCode(), { joinCode: 'OFS1' }],
  ])('shows the %s saved in a campaign in that one alone', async (_what, call, save, saved) => {
    const answer = new Subject<object>();
    const { store, reconnect } = await boardSession({ api: { [call]: () => answer } });
    const saving = save(TestBed.inject(CampaignCommands));
    store.enter({ ...GM, sessionId: 's2' });
    await reconnect(); // which loads the board of that one
    const before = [store.board(), store.me()];
    expect(before[0]).not.toBeNull();
    answer.next(saved);
    answer.complete();
    await saving;
    expect([store.board(), store.me()]).toEqual(before);
    store.goHome();
  });
});
