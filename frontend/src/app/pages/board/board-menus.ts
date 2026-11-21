import { computed, inject, signal } from '@angular/core';
import { TokenHover } from '../../board/board-canvas';
import { ObjectMenuChoice, restacked } from '../../board/object-menu';
import { objectCommand } from '../../board/panels/object/object-editor';
import { StateChange } from '../../board/state-menu';
import { controllerName, shownStates } from '../../board/token-states';
import { BoardStore } from '../../core/board.store';
import { ObjectCommands } from '../../core/commands/object-commands';
import { TurnCommands } from '../../core/commands/turn-commands';
import { TokenState } from '../../core/models';
import { BoardCommands } from './board-commands';
import { BoardSelection } from './board-selection';

/** The states without the turns they have left, for a viewer who is not told them. */
export function withoutTurns(states: readonly TokenState[]): TokenState[] {
  return states.map((s) => ({ ...s, turnsLeft: null }));
}

/**
 * What opens over the board at a PC/NPC or an object: the states menu, the hit point figure, the object menu (right
 * click), and the tip beside the PC/NPC under the pointer. Each closes by itself when what it is for goes away or its
 * map is left. Made by the board page, in its injection context.
 */
export class BoardMenus {
  private readonly store = inject(BoardStore);
  private readonly objectCommands = inject(ObjectCommands);
  private readonly turnCommands = inject(TurnCommands);
  private readonly selection = inject(BoardSelection);
  private readonly commands = inject(BoardCommands);

  /** Whether the viewer is told how many turns the states have left: the GM, unless they keep it to themselves. */
  readonly showStateTurns = computed(
    () => this.store.seesAsGm() || !(this.store.activeMap()?.stateTurnsGmOnly ?? true),
  );

  /** The PC or NPC under the pointer on the board. */
  readonly tokenHover = signal<TokenHover | null>(null);
  /**
   * Its name and who controls it, then the weapons it has on, its states on a map that tracks them and its wounds
   * while the campaign tracks hit points, beside it; not while its states menu is open.
   */
  readonly hoverTip = computed(() => {
    const hover = this.tokenHover();
    const map = this.store.activeMap();
    if (!hover || !map || this.statesMenu()) {
      return null;
    }
    const token = map.tokens.find((t) => t.id === hover.tokenId);
    if (!token) {
      return null;
    }
    const states = map.statesEnabled
      ? shownStates(token, this.store.board()?.states ?? [], this.showStateTurns())
      : [];
    const wounds = this.store.board()?.hitPoints.enabled ? (token.wounds ?? []) : [];
    const owner = controllerName(token, this.store.board()?.participants ?? []);
    return {
      states,
      weapons: token.weapons ?? [],
      wounds,
      label: token.label,
      owner,
      anchor: hover,
    };
  });

  /** The object whose menu the GM opened with a right click, and where. */
  readonly objectMenu = signal<{ objectId: string; x: number; y: number } | null>(null);
  /** Closes by itself when the object goes away or its map is left. */
  readonly objectMenuTarget = computed(() => {
    const menu = this.objectMenu();
    const objects = this.store.activeMap()?.objects ?? [];
    const index = menu ? objects.findIndex((o) => o.id === menu.objectId) : -1;
    if (index < 0) {
      return null;
    }
    return { object: objects[index], atBack: index === 0, atFront: index === objects.length - 1 };
  });
  /** The PC or NPC whose states menu is open, and where. */
  readonly statesMenu = signal<{ tokenId: string; x: number; y: number } | null>(null);
  /** The PC or NPC whose hit point figure is open (Ctrl/Cmd+click), and where. */
  readonly hitPointsAt = signal<{ tokenId: string; x: number; y: number } | null>(null);
  readonly hitPointsToken = computed(() => {
    const at = this.hitPointsAt();
    const tokens = this.store.board()?.hitPoints.enabled ? this.store.activeMap()?.tokens : null;
    return (at && tokens?.find((t) => t.id === at.tokenId)) || null;
  });
  /** The token of the open states menu; it closes by itself when the token goes away, its map is left or states are
   * turned off. */
  readonly statesMenuToken = computed(() => {
    const menu = this.statesMenu();
    const map = this.store.activeMap();
    return (menu && map?.statesEnabled && map.tokens.find((t) => t.id === menu.tokenId)) || null;
  });
  /** The states the open states menu shows: without the turns they have left when the viewer is not told them. */
  readonly statesMenuStates = computed(() => {
    const states = this.statesMenuToken()?.states ?? [];
    return this.showStateTurns() ? states : withoutTurns(states);
  });

  openStates(tokenId: string, x: number, y: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token && this.store.activeMap()?.statesEnabled && this.commands.mayMark(token)) {
      this.statesMenu.set({ tokenId, x, y });
    }
  }

  openObjectMenu(objectId: string, x: number, y: number): void {
    const objects = this.store.activeMap()?.objects ?? [];
    if (this.store.seesAsGm() && objects.some((o) => o.id === objectId)) {
      this.selection.selectObject(objectId);
      this.objectMenu.set({ objectId, x, y });
    }
  }

  objectMenuChosen(objectId: string, choice: ObjectMenuChoice): void {
    if (choice === 'duplicate') {
      this.objectCommands.duplicateObject(objectId);
      return;
    }
    const objects = this.store.activeMap()?.objects ?? [];
    if (choice === 'lock') {
      const object = objects.find((o) => o.id === objectId);
      if (object) {
        this.objectCommands.updateObject(objectCommand(object, { locked: !object.locked }));
      }
      return;
    }
    this.objectCommands.reorderObjects(
      restacked(
        objects.map((o) => o.id),
        objectId,
        choice,
      ),
    );
  }

  openHitPoints(tokenId: string, x: number, y: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token && this.store.board()?.hitPoints.enabled && this.commands.mayMark(token)) {
      this.statesMenu.set(null);
      this.hitPointsAt.set({ tokenId, x, y });
    }
  }

  setTokenState(tokenId: string, change: StateChange): void {
    this.turnCommands.setTokenState(tokenId, change.stateId, change.on, change.turns);
  }
}
