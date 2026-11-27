import { describe, expect, it, vi } from 'vitest';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from '../../board/notice-time';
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
  });
});

describe('BoardPlacing', () => {
  it('says where new tokens went when that is out of view, and shows them on request', async () => {
    const { placing, tokens, view, viewRect } = setup();

    await tokens.addToken({ ...newNpc, image: null });

    expect(placing.placedNotice()).toEqual({
      text: '2 new NPCs are in the NPC area.',
      x: 35,
      y: 18 * 70 + 35,
    });
    placing.showPlaced();
    expect(view.centerOn).toHaveBeenCalledWith(35, 18 * 70 + 35);
    expect(placing.placedNotice()).toBeNull();

    // In view, there is nothing to say.
    viewRect.set({ x: 0, y: 0, width: 30 * 70, height: 20 * 70 });
    await tokens.addToken({ ...newNpc, label: 'Rat', image: null });
    expect(placing.placedNotice()).toBeNull();
  });

  it('counts what is added out of view one after the other in the one notice, and starts over once it is gone', async () => {
    const { placing, tokens } = setup();

    await tokens.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null });
    expect(placing.placedNotice()?.text).toBe('Aria is in the PC area.');
    await tokens.addToken({ ...newNpc, type: 'PC', label: 'Bram', image: null });
    expect(placing.placedNotice()?.text).toBe('2 new PCs are in the PC area.');
    await tokens.addToken({ ...newNpc, image: null });
    expect(placing.placedNotice()).toMatchObject({
      text: '2 new PCs and 2 new NPCs are in their placement areas.',
      x: 35, // Show goes to the latest: the first new NPC
      y: 18 * 70 + 35,
    });

    placing.dismissPlaced();
    await tokens.addToken({ ...newNpc, label: 'Rat', image: null });
    expect(placing.placedNotice()?.text).toBe('Rat is in the NPC area.');
  });

  it('fades the notice away in the last second of its five, and gives it its full time again when more is added', async () => {
    vi.useFakeTimers();
    try {
      const { placing, tokens } = setup();
      await tokens.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null });
      vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS - 1);
      expect(placing.placedFading()).toBe(false);
      vi.advanceTimersByTime(1);
      expect(placing.placedFading()).toBe(true);

      // More added while it fades: shown in full, for its full time.
      await tokens.addToken({ ...newNpc, type: 'PC', label: 'Bram', image: null });
      expect(placing.placedFading()).toBe(false);
      vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1);
      expect(placing.placedNotice()?.text).toBe('2 new PCs are in the PC area.');
      expect(placing.placedFading()).toBe(true);
      vi.advanceTimersByTime(1);
      expect(placing.placedNotice()).toBeNull();
      expect(placing.placedFading()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('adds what a form made, and tells where it went when that is out of view', () => {
    const { placing, store } = setup();

    const added = placing.addMade([
      { kind: 'NPC', text: 'type: NPC\nname: Grak\n', fallbackName: 'orc' },
      { kind: 'OBJECT', text: 'type: Object\nname: Chest\n', fallbackName: 'chest' },
    ]);

    expect(added?.names).toEqual(['Grak', 'Chest']);
    expect(store.addToken).toHaveBeenCalledTimes(1);
    expect(store.addObject).toHaveBeenCalledTimes(1);
    expect(placing.placedNotice()?.text).toBe(
      '1 new NPC and 1 new object are in their placement areas.',
    );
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
