import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { NOTICE_ACTION_MS } from '../../core/notice-time';
import { AddToMap } from '../../board/add-to-map';
import { NoticeService } from '../../ui/notices';
import { placedText } from './board-placing';
import { newNpc, setupBoardCommands as setup } from '../../../testing/board-commands';

describe('placedText', () => {
  it('names one thing, and counts several of one kind or of more', () => {
    expect(placedText({ pc: 1, npc: 0, object: 0 }, 'Aria')).toBe('Aria is in the PC area.');
    expect(placedText({ pc: 0, npc: 0, object: 1 }, null)).toBe(
      'A new object is in the object area.',
    );
    expect(placedText({ pc: 0, npc: 3, object: 0 }, null)).toBe('3 new NPCs are in the NPC area.');
    expect(placedText({ pc: 0, npc: 3, object: 1 }, null)).toBe(
      '3 new NPCs and 1 new object are in their placement areas.',
    );
    expect(placedText({ pc: 1, npc: 2, object: 4 }, null)).toBe(
      '1 new PC, 2 new NPCs and 4 new objects are in their placement areas.',
    );
    expect(placedText({ party: 1 }, 'Aria')).toBe('Aria is beside the party.');
    expect(placedText({ party: 2 }, null)).toBe('2 new PCs are beside the party.');
    expect(placedText({ party: 1, npc: 2 }, null)).toBe(
      '1 new PC beside the party and 2 new NPCs are on the map.',
    );
  });
});

describe('BoardPlacing', () => {
  /** The notice saying where new things went, if it shows. */
  const placedNotice = () =>
    TestBed.inject(NoticeService)
      .notices()
      .find((n) => n.action?.label === 'Show');
  /** Presses the notice's Show. */
  const showPlaced = () => TestBed.inject(NoticeService).act(placedNotice()!.id);

  it('says where new tokens went when that is out of view, and shows them on request', async () => {
    const { tokens, view, viewRect } = setup();

    await tokens.addToken({ ...newNpc, image: null });

    expect(placedNotice()).toMatchObject({ kind: 'info', text: '2 new NPCs are in the NPC area.' });
    showPlaced();
    expect(view.centerOn).toHaveBeenCalledWith(35, 18 * 70 + 35);
    expect(placedNotice()).toBeUndefined();

    // In view, there is nothing to say.
    viewRect.set({ x: 0, y: 0, width: 30 * 70, height: 20 * 70 });
    await tokens.addToken({ ...newNpc, label: 'Rat', image: null });
    expect(placedNotice()).toBeUndefined();
  });

  it('counts what is added out of view one after the other in the one notice, and starts over once it is gone', async () => {
    const { tokens, view } = setup();

    await tokens.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null });
    expect(placedNotice()?.text).toBe('Aria is in the PC area.');
    await tokens.addToken({ ...newNpc, type: 'PC', label: 'Bram', image: null });
    expect(placedNotice()?.text).toBe('2 new PCs are in the PC area.');
    await tokens.addToken({ ...newNpc, image: null });
    expect(
      TestBed.inject(NoticeService)
        .notices()
        .map((n) => n.text),
    ).toEqual(['2 new PCs and 2 new NPCs are in their placement areas.']);
    showPlaced();
    expect(view.centerOn).toHaveBeenCalledWith(35, 18 * 70 + 35); // the latest: the first new NPC

    await tokens.addToken({ ...newNpc, label: 'Rat', image: null });
    expect(placedNotice()?.text).toBe('Rat is in the NPC area.');
  });

  it('keeps the notice for the time of one with a button, its full time again when more is added', async () => {
    vi.useFakeTimers();
    try {
      const { tokens } = setup();
      await tokens.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null });
      vi.advanceTimersByTime(NOTICE_ACTION_MS - 1);

      await tokens.addToken({ ...newNpc, type: 'PC', label: 'Bram', image: null });
      vi.advanceTimersByTime(NOTICE_ACTION_MS - 1);
      expect(placedNotice()?.text).toBe('2 new PCs are in the PC area.');
      vi.advanceTimersByTime(1);
      expect(placedNotice()).toBeUndefined();

      await tokens.addToken({ ...newNpc, type: 'PC', label: 'Cy', image: null });
      expect(placedNotice()?.text).toBe('Cy is in the PC area.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes the notice away when the board is left, as its Show works there only', async () => {
    const { tokens } = setup();
    const notices = TestBed.inject(NoticeService);
    await tokens.addToken({ ...newNpc, image: null });
    expect(notices.notices()).toHaveLength(1);

    TestBed.resetTestingModule();

    expect(notices.notices()).toEqual([]);
  });

  it('adds what a form made, and tells where it went when that is out of view', async () => {
    const { placing, store, undo } = setup();
    const bringing = vi.spyOn(TestBed.inject(AddToMap), 'addBringing');
    const texts = [
      { kind: 'NPC', text: 'type: NPC\nname: Grak\n', fallbackName: 'orc' },
      { kind: 'OBJECT', text: 'type: Object\nname: Chest\n', fallbackName: 'chest' },
    ] as const;

    const added = await placing.addMade(texts, 'p1');
    // With the hit location tables they name, from the project they were rolled on too.
    expect(bringing).toHaveBeenCalledWith(texts, 'p1', expect.any(Function));

    expect(added?.names).toEqual(['Grak', 'Chest']);
    // One step to undo, on the map they went onto.
    expect(undo.adding).toHaveBeenCalledExactlyOnceWith('m1');
    expect(store.addToken).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'm1', 'r-token');
    expect(store.addObject).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'm1', 'r-object');
    expect(placedNotice()?.text).toBe('1 new NPC and 1 new object are in their placement areas.');
  });

  it("stores a moved placement area, keeping the map's other areas as they are", () => {
    const { placing, store, maps } = setup();
    const own = { x: 0, y: 0, width: 140, height: 140 };
    maps.update(([first, second]) => [{ ...first, objectArea: own }, second]);

    placing.setPlacementArea('pc', { x: 70, y: 70, width: 280, height: 140 });
    placing.setPlacementArea('object', null);

    expect(store.setPlacementAreas.mock.calls).toEqual([
      [{ pcArea: { x: 70, y: 70, width: 280, height: 140 }, npcArea: null, objectArea: own }],
      [{ pcArea: null, npcArea: null, objectArea: null }],
    ]);
  });
});
