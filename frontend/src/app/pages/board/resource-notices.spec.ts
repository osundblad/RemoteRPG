import {
  createEnvironmentInjector,
  EnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import { Roll } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { ResourceNotices } from './resource-notices';

describe('ResourceNotices', () => {
  function setup() {
    const incomingNote = new Subject<Roll>();
    const store = {
      me: signal({ participantId: 'p-bo' }),
      activeMap: signal({
        tokens: [
          { id: 'hero', type: 'PC', ownerParticipantId: 'p-bo' },
          { id: 'pip', type: 'PC', ownerParticipantId: 'p-al' },
          { id: 'orc', type: 'NPC', ownerParticipantId: null },
        ],
      }),
      incomingNote,
    };
    TestBed.configureTestingModule({ providers: provideBoardStore(store) });
    const injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    runInInjectionContext(injector, () => new ResourceNotices());
    const told = () =>
      TestBed.inject(NoticeService)
        .notices()
        .map((n) => n.text);
    return { incomingNote, told, injector };
  }

  const note = (participantId: string, name: string, text: string, about: Partial<Roll>) =>
    ({
      id: text,
      participantId,
      name,
      notation: '',
      results: [],
      hidden: false,
      at: '2026-12-13T18:00:00Z',
      note: text,
      ...about,
    }) as Roll;

  it("tells a player of another's change to their PC, and of a rest their PC got, with who did it", () => {
    const { incomingNote, told } = setup();
    incomingNote.next(note('p-gm', 'Gwen', 'Hero · Bennies 2 → 3', { tokenId: 'hero' }));
    incomingNote.next(
      note('p-gm', 'Gwen', 'Long rest: Hero, Pip', {
        pcs: [
          { tokenId: 'hero', name: 'Hero', results: [] },
          { tokenId: 'pip', name: 'Pip', results: [] },
        ],
      }),
    );
    expect(told()).toEqual(['Hero · Bennies 2 → 3 (Gwen)', 'Long rest: Hero, Pip (Gwen)']);
  });

  it("tells nothing of the player's own changes, nor of others' PCs, and stops with the board", () => {
    const { incomingNote, told, injector } = setup();
    incomingNote.next(note('p-bo', 'Bo', 'Hero · Bennies 3 → 2', { tokenId: 'hero' }));
    incomingNote.next(note('p-gm', 'Gwen', 'Pip · Bennies 0 → 1', { tokenId: 'pip' }));
    incomingNote.next(
      note('p-gm', 'Gwen', 'Short rest: Pip', {
        pcs: [{ tokenId: 'pip', name: 'Pip', results: [] }],
      }),
    );
    expect(told()).toEqual([]);

    injector.destroy();
    incomingNote.next(note('p-gm', 'Gwen', 'Hero · Bennies 2 → 3', { tokenId: 'hero' }));
    expect(told()).toEqual([]);
  });
});
