import { EnvironmentInjector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import type { LostText } from '../../core/board.store';
import { NoticeService } from '../../ui/notices';
import { LostTextNotices } from './lost-text-notices';

describe('LostTextNotices', () => {
  const CRYPT: LostText = { kind: 'note', id: 'n1', mapId: 'm2', name: 'Crypt' };
  const LETTER: LostText = { kind: 'handout', id: 'h1', mapId: null, name: 'Letter' };
  const INN: LostText = { kind: 'site', id: 's1', mapId: 'm1', name: 'Inn' };

  function setup(openId?: string) {
    const lostTexts = new Subject<readonly LostText[]>();
    const lateTexts = new Subject<LostText>();
    const activeMapId = signal('m1');
    const seesAsGm = signal(true);
    const selectMap = vi.fn((id: string) => activeMapId.set(id));
    const board = signal({ maps: [{ id: 'm2', name: 'Cave' }] });
    TestBed.configureTestingModule({
      providers: provideBoardStore({
        lostTexts,
        lateTexts,
        activeMapId,
        selectMap,
        board,
        seesAsGm,
      }),
    });
    const open = vi.fn();
    const windows = { isOpen: (id: string) => id === openId, open };
    const of = () => windows;
    runInInjectionContext(
      TestBed.inject(EnvironmentInjector),
      () => new LostTextNotices({ note: of, handout: of, site: of }),
    );
    return {
      lostTexts,
      lateTexts,
      seesAsGm,
      selectMap,
      open,
      notices: TestBed.inject(NoticeService),
    };
  }

  it('offers to open the one thing whose text was lost, on its map', () => {
    const { lostTexts, selectMap, open, notices } = setup();
    lostTexts.next([CRYPT]);
    const [notice] = notices.notices();
    expect(notice.text).toContain('Crypt (on Cave) was not saved');
    notices.act(notice.id);
    expect(selectMap).toHaveBeenCalledExactlyOnceWith('m2');
    expect(open).not.toHaveBeenCalled(); // the other map's windows close first
    TestBed.tick();
    expect(open).toHaveBeenCalledExactlyOnceWith('n1');
  });

  it('opens a handout whatever the map', () => {
    const { lostTexts, selectMap, open, notices } = setup();
    lostTexts.next([LETTER]);
    notices.act(notices.notices()[0].id);
    TestBed.tick();
    expect(selectMap).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledExactlyOnceWith('h1');
  });

  it('says that a discarded text was saved after all, without its name on the board of the players', () => {
    const { lateTexts, seesAsGm, notices } = setup('n1');
    const says = () => notices.notices().map((notice) => notice.text);
    lateTexts.next(CRYPT);
    expect(says()).toEqual([expect.stringContaining('discarded in Crypt (on Cave) was saved')]);
    seesAsGm.set(false);
    TestBed.tick();
    expect(says()).toEqual([]);
    lateTexts.next(CRYPT);
    expect(says()).toEqual([expect.stringContaining('discarded was saved after all')]);
  });

  it('names only the first of many', () => {
    const { lostTexts, notices } = setup();
    lostTexts.next([LETTER, INN, CRYPT, INN, INN]);
    expect(notices.notices()[0].text).toContain(
      '5 texts were saved: Letter, Inn, Crypt (on Cave) and 2 more.',
    );
  });

  it('takes the notice away as the GM sees the board as the players, who may not know of it', () => {
    const { lostTexts, seesAsGm, notices } = setup();
    lostTexts.next([LETTER]);
    lostTexts.next([CRYPT]);
    TestBed.tick();
    expect(notices.notices()).toHaveLength(1);
    seesAsGm.set(false);
    TestBed.tick();
    expect(notices.notices()).toEqual([]);
  });

  it('tells of several in one notice, and not of one whose window says so', () => {
    const { lostTexts, notices } = setup('s1');
    lostTexts.next([INN]);
    expect(notices.notices()).toEqual([]);
    lostTexts.next([CRYPT, LETTER, INN]);
    expect(notices.notices()).toMatchObject([
      { text: expect.stringContaining('2 texts were saved: Crypt (on Cave), Letter.') as unknown },
    ]);
  });
});
