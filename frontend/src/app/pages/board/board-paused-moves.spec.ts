import {
  createEnvironmentInjector,
  EnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { provideBoardActions } from '../../../testing/board-actions';
import { provideBoardStore } from '../../../testing/board-store';
import { Combat, SessionSettings } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { BoardPausedMoves } from './board-paused-moves';

const fight = (current: string | null): Combat => ({
  stage: 'RUNNING' as Combat['stage'],
  current,
  cardsLeft: null,
  entries: [
    { id: 'e-orc', tokenIds: ['orc'] },
    { id: 'e-pip', tokenIds: ['pip'] },
  ] as Combat['entries'],
});

describe('BoardPausedMoves', () => {
  function setup(seesAsGm: boolean) {
    const settings = signal<Partial<SessionSettings>>({ playersFrozen: false });
    const combat = signal<Combat | null>(null);
    const store = {
      board: signal<{ settings: Partial<SessionSettings> } | null>(null),
      activeMap: signal<unknown>(null),
      seesAsGm: signal(seesAsGm),
    };
    const actions = provideBoardActions();
    TestBed.configureTestingModule({ providers: provideBoardStore(store) });
    const injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const paused = runInInjectionContext(injector, () => new BoardPausedMoves());
    const notices = TestBed.inject(NoticeService);
    const show = () => {
      store.board.set({ settings: settings() });
      store.activeMap.set({
        id: 'm1',
        combat: combat(),
        tokens: [
          { id: 'orc', type: 'NPC' },
          { id: 'pip', type: 'PC' },
        ],
      });
      TestBed.tick();
    };
    const told = () => notices.notices().map((n) => [n.kind, n.text, n.action?.label ?? null]);
    return { paused, settings, combat, show, told, notices, actions };
  }

  it('tells a player who presses their PC why it stays put, once a pause', () => {
    const { paused, settings, show, told, notices } = setup(false);
    settings.set({ playersFrozen: true });
    show();

    paused.pressed();
    paused.pressed();
    expect(told()).toEqual([
      ['info', "The GM has paused the players' moves: your PC stays where it is for now.", null],
    ]);

    notices.clear();
    settings.set({ playersFrozen: false });
    show();
    settings.set({ playersFrozen: true });
    show();
    paused.pressed();
    expect(told()).toHaveLength(1);
  });

  it("reminds the GM, once a pause, when a PC's turn comes while the moves are paused", () => {
    const { settings, combat, show, told, notices, actions } = setup(true);
    const changes: Partial<SessionSettings>[] = [];
    actions.updateSettings.mockImplementation((c) => changes.push(c));
    settings.set({ playersFrozen: true });
    show();

    combat.set(fight('e-orc'));
    show();
    expect(told()).toEqual([]); // the orc's turn: nothing for the players to do

    combat.set(fight('e-pip'));
    show();
    expect(told()).toEqual([
      ['warning', "It is a PC's turn, and the players' moves are paused.", 'Let them move'],
    ]);
    notices.notices()[0].action!.run();
    expect(changes).toEqual([{ playersFrozen: false }]);

    notices.clear();
    combat.set(fight('e-orc'));
    show();
    combat.set(fight('e-pip'));
    show();
    expect(told()).toEqual([]); // once a pause
  });

  it('reminds nobody of a fight found as it was, nor the GM in the player view, nor while not paused', () => {
    const asGm = setup(true);
    asGm.settings.set({ playersFrozen: true });
    asGm.combat.set(fight('e-pip'));
    asGm.show();
    expect(asGm.told()).toEqual([]);

    TestBed.resetTestingModule();
    const free = setup(true);
    free.show();
    free.combat.set(fight('e-pip'));
    free.show();
    expect(free.told()).toEqual([]);

    TestBed.resetTestingModule();
    const playerView = setup(false);
    playerView.settings.set({ playersFrozen: true });
    playerView.show();
    playerView.combat.set(fight('e-pip'));
    playerView.show();
    expect(playerView.told()).toEqual([]);
  });

  it('says whether the moves are paused', () => {
    const { paused, settings, show } = setup(false);
    show();
    expect(paused.paused()).toBe(false);
    settings.set({ playersFrozen: true });
    show();
    expect(paused.paused()).toBe(true);
  });
});
