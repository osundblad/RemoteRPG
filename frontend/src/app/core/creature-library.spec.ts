import { signal, WritableSignal } from '@angular/core';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { setupHttp } from '../../testing/http';
import { CreatureLibrary } from './creature-library';
import { Creature, SessionInfo } from './models';

describe('CreatureLibrary', () => {
  let me: WritableSignal<SessionInfo | null>;
  let board: WritableSignal<{ tablesProjectIds: string[] }>;
  const url = '/api/sessions/s1/creatures';

  /** A creature as the server sends it: what its sheet leaves out is null. */
  const sent = (id: string, name: string) => ({
    id,
    name,
    sheet: { stats: { STR: 12 }, skills: {}, hp: { total: null, locations: {} }, gear: null },
    size: 1,
    color: '#123456',
    imageId: null,
  });

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    localStorage.clear();
  });

  const setup = () => {
    me = signal({ sessionId: 's1' } as SessionInfo);
    board = signal({ tablesProjectIds: ['p1', 'p2'] });
    TestBed.configureTestingModule({
      providers: provideBoardStore({ me, board, requireSessionId: () => me()!.sessionId }),
    });
    return setupHttp(CreatureLibrary);
  };

  it("reads the campaign's library, without the nulls, and knows it only in that campaign", async () => {
    const { api, http } = setup();
    expect(api.creatures()).toEqual([]);

    const loading = api.load();
    http.expectOne({ method: 'GET', url }).flush([sent('c1', 'Orc')]);
    await loading;

    expect(api.creatures()).toEqual([
      {
        id: 'c1',
        name: 'Orc',
        sheet: { stats: { STR: 12 }, skills: {}, hp: { total: null, locations: {} } },
        size: 1,
        color: '#123456',
        imageId: null,
        form: null,
      },
    ]);
    me.set({ sessionId: 's2' } as SessionInfo);
    expect(api.creatures()).toEqual([]);
  });

  it('saves only the changes, and keeps the library as the server returns it', async () => {
    const { api, http } = setup();
    const orc = {
      ...sent('c1', 'Orc'),
      sheet: { stats: {}, skills: {}, hp: { total: null, locations: {} } },
    };

    const saving = api.save({ saved: [orc as Creature], removed: ['c2'] });
    const put = http.expectOne({ method: 'PUT', url });
    expect(put.request.body).toEqual({ saved: [orc], removed: ['c2'] });
    put.flush([sent('c1', 'Orc'), sent('c3', 'Wolf')]);

    expect((await saving).map((c) => c.name)).toEqual(['Orc', 'Wolf']);
    expect(api.creatures().map((c) => c.id)).toEqual(['c1', 'c3']);
  });

  it("rejects with the server's error and keeps what it had", async () => {
    const { api, http } = setup();
    const saving = api.save({ saved: [], removed: [] });
    http
      .expectOne({ method: 'PUT', url })
      .flush({ message: 'At most 200 creatures' }, { status: 400, statusText: 'Bad Request' });
    await expect(saving).rejects.toBeTruthy();
    expect(api.creatures()).toEqual([]);
  });

  it('remembers the creatures used lately per campaign in this browser, the last first, at most 12', () => {
    const { api } = setup();
    expect(api.recent()).toEqual([]);

    api.used('a');
    api.used('b');
    api.used('a');
    expect(api.recent()).toEqual(['a', 'b']);
    expect(JSON.parse(localStorage.getItem('rrpg.creaturesUsed.s1')!)).toEqual(['a', 'b']);

    for (let i = 0; i < 20; i++) {
      api.used(`c${i}`);
    }
    expect(api.recent()).toHaveLength(12);
    expect(api.recent()[0]).toBe('c19');

    me.set({ sessionId: 's2' } as SessionInfo);
    expect(api.recent()).toEqual([]);
    me.set(null);
    api.used('x');
    expect(api.recent()).toEqual([]);
  });

  it('reads what an earlier visit remembered, and ignores what is not a list of ids', () => {
    localStorage.setItem('rrpg.creaturesUsed.s1', JSON.stringify(['b', 7, 'a']));
    localStorage.setItem('rrpg.creaturesUsed.s2', '{oops');
    const { api } = setup();
    expect(api.recent()).toEqual(['b', 'a']);
    me.set({ sessionId: 's2' } as SessionInfo);
    expect(api.recent()).toEqual([]);
  });

  it("reads the campaign's table projects with their NPC forms, for as long as it links the same ones", async () => {
    const { api, http } = setup();
    expect(api.projects()).toEqual([]);
    const projects = [
      {
        id: 'p1',
        name: 'Drakar & Demoner',
        tables: ['skadebonus'],
        forms: [
          { name: 'orch normal.yaml', content: 'type: NPC\nname: Orch\n' },
          { name: 'skatt.yaml', content: 'guld: ${2T6}\n' },
        ],
      },
      { id: 'p2', name: null, tables: [], forms: [] },
    ];

    const loading = api.loadProjects();
    http.expectOne({ method: 'GET', url: '/api/sessions/s1/table-projects' }).flush(projects);
    expect(await loading).toEqual(projects);

    expect(api.projects()).toEqual(projects);
    expect(api.forms()).toEqual([
      {
        form: { projectId: 'p1', name: 'orch normal.yaml' },
        project: 'Drakar & Demoner',
        label: 'orch normal',
        rolledName: 'Orch',
      },
    ]);
    board.set({ tablesProjectIds: ['p2', 'p1'] });
    expect(api.projects()).toEqual([]);
    board.set({ tablesProjectIds: ['p1', 'p2'] });
    me.set({ sessionId: 's2' } as SessionInfo);
    expect(api.forms()).toEqual([]);
  });

  it('rolls a form of a linked project on the server, the name of the form in the path', async () => {
    const { api, http } = setup();
    const rolling = api.roll({ projectId: 'p1', name: 'orch normal.yaml' }, 3);
    const post = http.expectOne({
      method: 'POST',
      url: '/api/sessions/s1/table-projects/p1/forms/orch%20normal.yaml/roll',
    });
    expect(post.request.body).toEqual({ times: 3 });
    post.flush(['a', 'b', 'c']);
    expect(await rolling).toEqual(['a', 'b', 'c']);
  });
});
