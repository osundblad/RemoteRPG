import { computed, inject, signal } from '@angular/core';
import { TokenHover } from '../../board/board-canvas';
import { ObjectMenuChoice, stackEnds } from '../../board/object-menu';
import { totalHpWound, WOUND_BADGE } from '../../board/state-badges';
import { StateChange, TurnOf } from '../../board/state-menu';
import { CreatureSaving } from '../../board/creature-saving';
import { squareOf } from '../../board/distances';
import { elevationDescription, elevationOf } from '../../board/elevation';
import { TokenMenuChoice } from '../../board/token-menu';
import { controllerName, fightEntryNames, shownStates } from '../../board/token-states';
import { BoardStore } from '../../core/board.store';
import { currentEntry, entryName } from '../../core/combat';
import { TokenCommands } from '../../core/commands/token-commands';
import { TurnCommands } from '../../core/commands/turn-commands';
import { lightState, timeRunning } from '../../core/game-time';
import { TokenState } from '../../core/models';
import { BoardObjects } from './board-objects';
import { BoardTokens } from './board-tokens';
import { BoardSelection } from './board-selection';

/** The states without the turns they have left, for a viewer who is not told them. */
export function withoutTurns(states: readonly TokenState[]): TokenState[] {
  return states.map((s) => ({ ...s, turnsLeft: null }));
}

/**
 * What opens over the board at a PC/NPC or an object: the states menu, the hit point figure, the object and NPC menus
 * (right click), and the tip beside the PC/NPC under the pointer. Each closes by itself when what it is for goes away or its
 * map is left. Made by the board page, in its injection context.
 */
export class BoardMenus {
  private readonly store = inject(BoardStore);
  private readonly turnCommands = inject(TurnCommands);
  private readonly tokenCommands = inject(TokenCommands);
  private readonly creatureSaving = inject(CreatureSaving);
  private readonly selection = inject(BoardSelection);
  private readonly objects = inject(BoardObjects);
  private readonly tokens = inject(BoardTokens);

  /** Whether the viewer is told how many turns the states have left: the GM, unless they keep it to themselves. */
  readonly showStateTurns = computed(
    () => this.store.seesAsGm() || !(this.store.activeMap()?.stateTurnsGmOnly ?? true),
  );

  /** Whether the campaign tracks hit points with Total HP, so the tokens that have lost some show a blood drop. */
  readonly totalHpShown = computed(() => {
    const hitPoints = this.store.board()?.hitPoints;
    return !!hitPoints?.enabled && !!hitPoints.totalHpUsed;
  });

  /** The PC or NPC under the pointer on the board. */
  readonly tokenHover = signal<TokenHover | null>(null);
  /**
   * Its name and who controls it, then the weapons it has on, its states on a map that tracks them, its wounds
   * while the campaign tracks hit points and the resources everyone sees, beside it; not while its states menu or the NPC menu is open. With the
   * pointer on one of its badges, just what that badge means (the state, or the Total HP wound), beside the badge.
   */
  readonly hoverTip = computed(() => {
    const hover = this.tokenHover();
    const map = this.store.activeMap();
    if (!hover || !map || this.statesMenu() || this.tokenMenu()) {
      return null;
    }
    const token = map.tokens.find((t) => t.id === hover.tokenId);
    if (!token) {
      return null;
    }
    const states = map.statesEnabled
      ? shownStates(
          token,
          this.store.board()?.states ?? [],
          this.showStateTurns(),
          fightEntryNames(map.combat, map.tokens),
        )
      : [];
    const wounds = this.store.board()?.hitPoints.enabled ? (token.wounds ?? []) : [];
    const badge = hover.badge;
    if (badge) {
      const wound = badge.key === WOUND_BADGE ? totalHpWound(token, this.totalHpShown()) : null;
      const state = states.find((s) => s.id === badge.key);
      if (wound || state) {
        return {
          states: state ? [state] : [],
          weapons: [],
          wounds: wound ? [wound] : [],
          resources: [],
          label: '',
          owner: '',
          height: '',
          light: '',
          anchor: badge,
        };
      }
    }
    const owner = controllerName(token, this.store.board()?.participants ?? []);
    const time = this.store.board()?.settings?.time;
    const light = map.dark ? lightState(token.light, timeRunning(time) ? time.now : null) : null;
    const square = squareOf(map, this.store.board()?.settings?.distances);
    return {
      states,
      weapons: token.weapons ?? [],
      wounds,
      resources: token.resources ?? [],
      label: token.label,
      owner,
      height: elevationDescription(elevationOf(token), square, map.gridShape ?? 'SQUARES') ?? '',
      light: light ?? '',
      anchor: hover,
    };
  });

  /** The object whose menu the GM opened with a right click, and where. */
  readonly objectMenu = signal<{ objectId: string; x: number; y: number } | null>(null);
  /**
   * The object right-clicked and the objects the menu acts on: it, and the others selected with it. Closes by itself
   * when the object goes away or its map is left.
   */
  readonly objectMenuTarget = computed(() => {
    const menu = this.objectMenu();
    const objects = this.store.activeMap()?.objects ?? [];
    const object = menu ? objects.find((o) => o.id === menu.objectId) : undefined;
    if (!object) {
      return null;
    }
    const selected = this.selection.selectedObjects();
    const group = selected.some((o) => o.id === object.id) ? selected : [object];
    const ends = stackEnds(
      objects.map((o) => o.id),
      new Set(group.map((o) => o.id)),
    );
    return {
      object,
      group,
      label: group.length > 1 ? `${group.length} objects` : (object.name ?? ''),
      ...ends,
    };
  });
  /** The NPC whose menu the GM opened with a right click, and where. */
  readonly tokenMenu = signal<{ tokenId: string; x: number; y: number } | null>(null);
  /** The NPC of the open menu; it closes by itself when the NPC goes away or its map is left. */
  readonly tokenMenuToken = computed(() => {
    const menu = this.tokenMenu();
    return (menu && this.store.activeMap()?.tokens.find((t) => t.id === menu.tokenId)) || null;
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

  /**
   * The fight's entry whose turn it is, on whose turns the open states menu may set a state counting down: while the
   * shown map's fight runs, the viewer knows whose turn it is, and it is not one of the PC/NPC's own entries.
   */
  readonly statesMenuTurnOf = computed<TurnOf | null>(() => {
    const token = this.statesMenuToken();
    const map = this.store.activeMap();
    const combat = map?.combat;
    if (!token || !map || combat?.stage !== 'RUNNING') {
      return null;
    }
    const current = currentEntry(combat);
    if (!current || current.tokenIds.includes(token.id)) {
      return null;
    }
    return { entryId: current.id, name: entryName(current, map.tokens) };
  });

  openStates(tokenId: string, x: number, y: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token && this.store.activeMap()?.statesEnabled && this.tokens.mayMark(token)) {
      this.statesMenu.set({ tokenId, x, y });
    }
  }

  /**
   * The GM right-clicked an object: the menu acts on the objects selected with it, or, for one outside the selection,
   * selects just it first.
   */
  openObjectMenu(objectId: string, x: number, y: number): void {
    const objects = this.store.activeMap()?.objects ?? [];
    if (this.store.seesAsGm() && objects.some((o) => o.id === objectId)) {
      if (!this.selection.selectedObjectIds().has(objectId)) {
        this.selection.selectObject(objectId);
      }
      this.objectMenu.set({ objectId, x, y });
    }
  }

  /**
   * Restacks, duplicates, shows or hides, or locks or unlocks (as the object right-clicked is not) the objects of the
   * menu.
   */
  objectMenuChosen(choice: ObjectMenuChoice): void {
    const target = this.objectMenuTarget();
    if (!target) {
      return;
    }
    if (choice === 'duplicate') {
      this.objects.duplicateObjects(target.group);
    } else if (choice === 'reveal') {
      this.objects.revealObjects(target.group, !target.object.revealed);
    } else if (choice === 'lock') {
      this.objects.lockObjects(target.group, !target.object.locked);
    } else {
      this.objects.restackObjects(target.group, choice);
    }
  }

  /**
   * The GM right-clicked a PC or NPC: an NPC is selected and gets its menu. PCs get none, as the players always see
   * them.
   */
  openTokenMenu(tokenId: string, x: number, y: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (this.store.seesAsGm() && token?.type === 'NPC') {
      this.selection.selectToken(tokenId);
      this.statesMenu.set(null);
      this.tokenMenu.set({ tokenId, x, y });
    }
  }

  /** Shows the NPC of the menu to the players, or hides it from them, as it is not; or saves it to the library. */
  tokenMenuChosen(choice: TokenMenuChoice): void {
    const token = this.tokenMenuToken();
    if (token && choice === 'reveal') {
      this.tokenCommands.setTokenRevealed(token.id, !token.revealed);
    } else if (token && choice === 'library') {
      void this.creatureSaving.saveToken(token);
    }
  }

  openHitPoints(tokenId: string, x: number, y: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token && this.store.board()?.hitPoints.enabled && this.tokens.mayMark(token)) {
      this.statesMenu.set(null);
      this.hitPointsAt.set({ tokenId, x, y });
    }
  }

  setTokenState(tokenId: string, change: StateChange): void {
    this.turnCommands.setTokenState(
      tokenId,
      change.stateId,
      change.on,
      change.turns,
      change.turnOf,
    );
  }
}
