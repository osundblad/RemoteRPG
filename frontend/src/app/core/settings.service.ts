import { computed, Injectable, Signal, signal, WritableSignal } from '@angular/core';
import { holdsEmoji } from './emoji';
import { isRecord } from './plain-values';
import { readJson, writeJson } from './storage';

const STORAGE_KEY = 'rrpg.settings';

/** A shortcut action; which role may use it is decided by the page that dispatches it. */
export type ActionId =
  | 'center'
  | 'move'
  | 'ruler'
  | 'acted'
  | 'draw'
  | 'fit'
  | 'gmView'
  | 'walls'
  | 'floors'
  | 'endWall'
  | 'recalculateFog'
  | 'playerView'
  | 'rotateLeft'
  | 'rotateRight'
  | 'rotateHold'
  | 'lockObject'
  | 'nextTurn'
  | 'holdTurn'
  | 'mapPicture'
  | 'raise'
  | 'lower';

/** Who an action is offered to, used by the settings page to show the right rows. */
export type ActionAudience = 'all' | 'player' | 'gm';

export interface ShortcutAction {
  id: ActionId;
  label: string;
  audience: ActionAudience;
}

/** The shortcuts, in the order they are shown on the settings page. */
export const SHORTCUT_ACTIONS: readonly ShortcutAction[] = [
  { id: 'move', label: 'Move', audience: 'all' },
  { id: 'ruler', label: 'Ruler / hold to measure in any tool', audience: 'all' },
  { id: 'draw', label: 'Draw tools (the one used last)', audience: 'all' },
  { id: 'fit', label: 'Fit to view', audience: 'all' },
  { id: 'center', label: 'Center on the selected PC/NPC or object', audience: 'all' },
  { id: 'gmView', label: 'Show GM view', audience: 'player' },
  { id: 'walls', label: 'Wall tools (the one used last)', audience: 'gm' },
  { id: 'floors', label: 'Floor tools (the one used last)', audience: 'gm' },
  {
    id: 'endWall',
    label: 'End line, wall or floor / hold to erase / waypoint while dragging a token',
    audience: 'all',
  },
  {
    id: 'rotateLeft',
    label: 'Turn object left 15° (selected walls too; Shift: a quarter turn)',
    audience: 'all',
  },
  {
    id: 'rotateRight',
    label: 'Turn object right 15° (selected walls too; Shift: a quarter turn)',
    audience: 'all',
  },
  { id: 'rotateHold', label: 'Hold to rotate objects', audience: 'all' },
  { id: 'lockObject', label: 'Lock or unlock object', audience: 'gm' },
  { id: 'acted', label: 'Mark selected PC/NPC as acted', audience: 'all' },
  { id: 'raise', label: 'Raise the selected PC/NPC a square (Shift: 5)', audience: 'all' },
  { id: 'lower', label: 'Lower the selected PC/NPC a square (Shift: 5)', audience: 'all' },
  {
    id: 'nextTurn',
    label: 'Fight: end the turn (with Shift: back one turn, GM)',
    audience: 'all',
  },
  { id: 'holdTurn', label: 'Fight: hold the turn', audience: 'all' },
  { id: 'recalculateFog', label: 'Update FoW', audience: 'gm' },
  { id: 'playerView', label: 'Switch GM / player view', audience: 'gm' },
  { id: 'mapPicture', label: 'Hand-drawn picture of the view', audience: 'gm' },
];

/**
 * Newer actions come first: a key the user already bound to an older action keeps working for that action, because
 * later entries win when keys are looked up.
 */
const DEFAULT_SHORTCUTS: Record<ActionId, string> = {
  raise: 'pageup',
  lower: 'pagedown',
  ruler: 't',
  mapPicture: 'i',
  nextTurn: 'n',
  holdTurn: 'h',
  center: 'c',
  floors: 'o',
  lockObject: 'l',
  acted: 'a',
  rotateHold: 'r',
  rotateLeft: 'q',
  rotateRight: 'e',
  move: 'm',
  draw: 'd',
  fit: 'f',
  gmView: 'g',
  walls: 'w',
  endWall: ' ',
  recalculateFog: 'u',
  playerView: 'p',
};

export const DEFAULT_PALETTE = ['#000000', '#ffffff', '#ff0000', '#008000', '#0000ff'];
/** Black, stone gray, farmhouse ocher, earth brown and iron. */
export const DEFAULT_WALL_PALETTE = ['#000000', '#8b8680', '#c19a49', '#6b4f2a', '#4a4f55'];
/** The dark gray new maps start with, black, grass, sand and deep water. */
export const DEFAULT_BACKGROUND_PALETTE = ['#2b2d36', '#000000', '#3a5f0b', '#7a6a4f', '#1f3b57'];
/** The white new maps start with, black, gray, yellow and cyan. */
export const DEFAULT_GRID_PALETTE = ['#ffffff', '#000000', '#808080', '#facc15', '#22d3ee'];
/** Blue, red, green, yellow and purple; new tokens start with the first. */
export const DEFAULT_TOKEN_PALETTE = ['#3b82f6', '#ef4444', '#22c55e', '#eab308', '#a855f7'];
/** Gray, wood, light stone, iron and ocher; new objects start with the first. */
export const DEFAULT_OBJECT_PALETTE = ['#808080', '#8b5a2b', '#a8a29e', '#4a4f55', '#c19a49'];
/**
 * The colors marking what the erasers would take: {@code whole} for drawings and walls, and with the wall part eraser
 * what a click would take; {@code part} for the parts of walls that a drag with it would take.
 */
export type EraseColorId = 'whole' | 'part';
export type EraseColors = Readonly<Record<EraseColorId, string>>;
/** Red, and a cyan that color-blind eyes tell from it and that is no color of walls, doors or selections. */
export const DEFAULT_ERASE_COLORS: EraseColors = { whole: '#ff4d4d', part: '#00e5ff' };
const DEFAULT_MAX_PEN_WIDTH = 100;
/**
 * How strongly the name of a PC/NPC that runs into a name shown shows behind it, from 0 (left out) to 1 (as strongly as
 * the names shown), unless the user chose otherwise.
 */
export const DEFAULT_FADED_NAME_OPACITY = 0.3;
/** The widest the pen can be set to; the server takes no wider stroke (BoardValidation.MAX_STROKE_WIDTH). */
export const MAX_PEN_WIDTH = 1000;
/** The most dice buttons the GM can add to the Dice section. */
export const MAX_CUSTOM_DICE = 20;
/** The longest dice text a button may hold, as the server accepts. */
const MAX_DICE_LENGTH = 200;

/**
 * The keys with names a shortcut may be besides a single character, as the browser names them; Fn+↑ and Fn+↓ on a Mac
 * keyboard without them.
 */
export const NAMED_SHORTCUT_KEYS: Readonly<Record<string, string>> = {
  pageup: 'Page Up',
  pagedown: 'Page Down',
};

/** How a shortcut key is shown: "Space" for the space bar, "Page Up", other keys in capitals, "Unset" for none. */
export function keyLabel(key: string): string {
  if (key === ' ') {
    return 'Space';
  }
  return NAMED_SHORTCUT_KEYS[key] ?? (key ? key.toUpperCase() : 'Unset');
}

/** The palettes of five colors each, offered in the color pickers. */
export type PaletteId = 'draw' | 'wall' | 'background' | 'grid' | 'token' | 'object';

/**
 * The palettes that may hold see-through colors (#rrggbbaa): drawings, walls (down to not drawn at all, though they
 * still block the view), tokens and objects. The map background and the grid are always solid.
 */
export const ALPHA_PALETTES: ReadonlySet<PaletteId> = new Set<PaletteId>([
  'draw',
  'wall',
  'token',
  'object',
]);

export const DEFAULT_PALETTES: Record<PaletteId, readonly string[]> = {
  draw: DEFAULT_PALETTE,
  wall: DEFAULT_WALL_PALETTE,
  background: DEFAULT_BACKGROUND_PALETTE,
  grid: DEFAULT_GRID_PALETTE,
  token: DEFAULT_TOKEN_PALETTE,
  object: DEFAULT_OBJECT_PALETTE,
};

/** Where each palette is kept in the stored settings. */
const STORED_PALETTE: Record<PaletteId, keyof StoredSettings> = {
  draw: 'paletteColors',
  wall: 'wallPaletteColors',
  background: 'backgroundPaletteColors',
  grid: 'gridPaletteColors',
  token: 'tokenPaletteColors',
  object: 'objectPaletteColors',
};

/**
 * What selecting a PC/NPC or object on the board does to the side panel: show its section, opening the panel when it
 * is hidden ({@code open}); show it only while the panel is open ({@code ifOpen}); or nothing ({@code never}).
 */
export type SelectionFollow = 'open' | 'ifOpen' | 'never';
const SELECTION_FOLLOWS: readonly SelectionFollow[] = ['open', 'ifOpen', 'never'];

/**
 * Which dragged PCs/NPCs show how far they went on this screen (a dot where each started, a line and the distance):
 * none, the viewer's own drags, or every drag the viewer sees.
 */
export type MoveDistances = 'NONE' | 'OWN' | 'ALL';
export const MOVE_DISTANCES: readonly MoveDistances[] = ['NONE', 'OWN', 'ALL'];

interface StoredSettings {
  shortcuts?: Partial<Record<ActionId, string>>;
  selectionFollow?: SelectionFollow;
  pingOnHold?: boolean;
  pictureToolAtUploads?: boolean;
  moveDistances?: MoveDistances;
  wallsStopMyDrags?: boolean;
  paletteColors?: string[];
  wallPaletteColors?: string[];
  backgroundPaletteColors?: string[];
  gridPaletteColors?: string[];
  tokenPaletteColors?: string[];
  objectPaletteColors?: string[];
  eraseColors?: Partial<EraseColors>;
  maxPenWidth?: number;
  fadedNameOpacity?: number;
  /** The GM's own dice buttons, e.g. "3d6" or "d20 d20". */
  customDice?: string[];
}

/** The stored settings; none when there are none or they are not an object (e.g. a stored `null`). */
function load(): StoredSettings {
  return readJson(STORAGE_KEY, isRecord, {}) as StoredSettings;
}

/** The stored keys of the known actions, leaving out what is not a key (e.g. edited by hand). */
function storedShortcuts(stored: unknown): Partial<Record<ActionId, string>> {
  if (!isRecord(stored)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(stored).filter(
      ([action, key]) => action in DEFAULT_SHORTCUTS && typeof key === 'string',
    ),
  );
}

/** The stored eraser colors, the default for each that is not a solid color. */
function storedEraseColors(stored: unknown): EraseColors {
  const colors = isRecord(stored) ? stored : {};
  const read = (id: EraseColorId): string => {
    const color = colors[id];
    return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)
      ? color.toLowerCase()
      : DEFAULT_ERASE_COLORS[id];
  };
  return { whole: read('whole'), part: read('part') };
}

/**
 * Remembers the user's keyboard shortcuts, palette colors, eraser colors, pencil width, what selecting on the board does to the side
 * panel, whether a long click pings and how strongly partly covered PC/NPC names show, across page loads.
 */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly stored = load();

  private readonly shortcutState = signal<Record<ActionId, string>>({
    ...DEFAULT_SHORTCUTS,
    ...storedShortcuts(this.stored.shortcuts),
  });
  private readonly paletteStates = Object.fromEntries(
    (Object.keys(DEFAULT_PALETTES) as PaletteId[]).map((id) => {
      const stored: unknown = this.stored[STORED_PALETTE[id]];
      const colors = Array.isArray(stored) ? stored : [];
      return [
        id,
        signal<string[]>(
          DEFAULT_PALETTES[id].map((c, i) => (typeof colors[i] === 'string' ? colors[i] : c)),
        ),
      ];
    }),
  ) as Record<PaletteId, WritableSignal<string[]>>;
  private readonly eraseColorState = signal(storedEraseColors(this.stored.eraseColors));
  private readonly maxPenWidthState = signal(
    normalizeMaxPenWidth(this.stored.maxPenWidth ?? DEFAULT_MAX_PEN_WIDTH),
  );
  private readonly customDiceState = signal<readonly string[]>(
    normalizeCustomDice(this.stored.customDice),
  );
  private readonly selectionFollowState = signal<SelectionFollow>(
    SELECTION_FOLLOWS.includes(this.stored.selectionFollow as SelectionFollow)
      ? (this.stored.selectionFollow as SelectionFollow)
      : 'open',
  );
  private readonly pingOnHoldState = signal(this.stored.pingOnHold !== false);
  private readonly pictureToolAtUploadsState = signal(this.stored.pictureToolAtUploads === true);
  private readonly moveDistancesState = signal<MoveDistances>(
    MOVE_DISTANCES.includes(this.stored.moveDistances as MoveDistances)
      ? (this.stored.moveDistances as MoveDistances)
      : 'NONE',
  );
  private readonly wallsStopMyDragsState = signal(this.stored.wallsStopMyDrags === true);
  private readonly fadedNameOpacityState = signal(
    normalizeFadedNameOpacity(this.stored.fadedNameOpacity),
  );

  readonly shortcuts = this.shortcutState.asReadonly();
  readonly paletteColors = this.paletteStates.draw.asReadonly();
  /** The GM's colors for walls, doors and secret doors. */
  readonly wallPaletteColors = this.paletteStates.wall.asReadonly();
  /** The GM's colors for the board of a map, where its picture does not cover it. */
  readonly backgroundPaletteColors = this.paletteStates.background.asReadonly();
  /** The GM's colors for the grid lines of a map. */
  readonly gridPaletteColors = this.paletteStates.grid.asReadonly();
  readonly tokenPaletteColors = this.paletteStates.token.asReadonly();
  /** The GM's colors for objects without an image. */
  readonly objectPaletteColors = this.paletteStates.object.asReadonly();
  /** The colors marking what the erasers would take. */
  readonly eraseColors = this.eraseColorState.asReadonly();
  readonly maxPenWidth = this.maxPenWidthState.asReadonly();
  readonly selectionFollow = this.selectionFollowState.asReadonly();
  /** Whether pressing and holding on the board pings; Alt+click does either way. */
  readonly pingOnHold = this.pingOnHoldState.asReadonly();
  /** Whether a picture chosen for upload is shown in the picture tool first; off until the user asks for it. */
  readonly pictureToolAtUploads = this.pictureToolAtUploadsState.asReadonly();
  /** Which dragged PCs/NPCs show how far they went on this screen; none until the user picks. */
  readonly moveDistances = this.moveDistancesState.asReadonly();
  /** The GM's choice: walls stop the PCs and NPCs they drag, as they stop the players'. */
  readonly wallsStopMyDrags = this.wallsStopMyDragsState.asReadonly();
  /** How strongly partly covered PC/NPC names show on the board (see {@link DEFAULT_FADED_NAME_OPACITY}). */
  readonly fadedNameOpacity = this.fadedNameOpacityState.asReadonly();
  /** The dice the GM added as buttons to the Dice section, in the order added. */
  readonly customDice = this.customDiceState.asReadonly();

  /** The colors of a palette. */
  palette(id: PaletteId): Signal<string[]> {
    return this.paletteStates[id];
  }

  /** Maps a pressed key (lower-cased) to the action bound to it, or null. */
  readonly actionForKey = computed<(key: string) => ActionId | null>(() => {
    const shortcuts = this.shortcutState();
    const byKey = new Map<string, ActionId>();
    for (const [action, key] of Object.entries(shortcuts)) {
      if (key) {
        byKey.set(key.toLowerCase(), action as ActionId);
      }
    }
    return (key: string) => byKey.get(key.toLowerCase()) ?? null;
  });

  /** Binds a key to an action. If the key was used by another action, the two swap. */
  setShortcut(action: ActionId, key: string): void {
    const normalized = key.toLowerCase();
    this.shortcutState.update((current) => {
      const next = { ...current };
      const previous = next[action];
      for (const id of Object.keys(next) as ActionId[]) {
        if (next[id] === normalized) {
          next[id] = previous; // the other action takes the key this one gave up
        }
      }
      next[action] = normalized;
      return next;
    });
    this.persist();
  }

  setPaletteColor(palette: PaletteId, index: number, color: string): void {
    this.paletteStates[palette].update((current) => withColor(current, index, color));
    this.persist();
  }

  resetPalette(palette: PaletteId): void {
    this.paletteStates[palette].set([...DEFAULT_PALETTES[palette]]);
    this.persist();
  }

  setEraseColor(id: EraseColorId, color: string): void {
    this.eraseColorState.update((current) => ({ ...current, [id]: color.toLowerCase() }));
    this.persist();
  }

  setMaxPenWidth(width: number): void {
    this.maxPenWidthState.set(normalizeMaxPenWidth(width));
    this.persist();
  }

  /**
   * Adds dice text, trimmed, as a button in the Dice section. Empty or overlong text, text with emoji (which the server
   * refuses to roll), text already there and more than {@link MAX_CUSTOM_DICE} buttons are left out; returns whether
   * it was added. Buttons stored with emoji before stay, and their rolls are refused.
   */
  addCustomDie(notation: string): boolean {
    const dice = notation.trim();
    const current = this.customDiceState();
    if (
      !dice ||
      dice.length > MAX_DICE_LENGTH ||
      holdsEmoji(dice) ||
      current.includes(dice) ||
      current.length >= MAX_CUSTOM_DICE
    ) {
      return false;
    }
    this.customDiceState.set([...current, dice]);
    this.persist();
    return true;
  }

  removeCustomDie(notation: string): void {
    this.customDiceState.update((current) => current.filter((d) => d !== notation));
    this.persist();
  }

  setSelectionFollow(follow: SelectionFollow): void {
    this.selectionFollowState.set(follow);
    this.persist();
  }

  setPingOnHold(ping: boolean): void {
    this.pingOnHoldState.set(ping);
    this.persist();
  }

  setPictureToolAtUploads(show: boolean): void {
    this.pictureToolAtUploadsState.set(show);
    this.persist();
  }

  setMoveDistances(shown: MoveDistances): void {
    this.moveDistancesState.set(shown);
    this.persist();
  }

  setWallsStopMyDrags(stop: boolean): void {
    this.wallsStopMyDragsState.set(stop);
    this.persist();
  }

  /** From 0 (partly covered names left out) to 1; kept within those, in hundredths. */
  setFadedNameOpacity(opacity: number): void {
    this.fadedNameOpacityState.set(normalizeFadedNameOpacity(opacity));
    this.persist();
  }

  /** Remembering preferences is a convenience only: without storage they last until the page is left. */
  private persist(): void {
    writeJson(STORAGE_KEY, {
      shortcuts: this.shortcutState(),
      ...Object.fromEntries(
        (Object.keys(this.paletteStates) as PaletteId[]).map((id) => [
          STORED_PALETTE[id],
          this.paletteStates[id](),
        ]),
      ),
      eraseColors: this.eraseColorState(),
      maxPenWidth: this.maxPenWidthState(),
      customDice: [...this.customDiceState()],
      selectionFollow: this.selectionFollowState(),
      pingOnHold: this.pingOnHoldState(),
      pictureToolAtUploads: this.pictureToolAtUploadsState(),
      moveDistances: this.moveDistancesState(),
      wallsStopMyDrags: this.wallsStopMyDragsState(),
      fadedNameOpacity: this.fadedNameOpacityState(),
    } satisfies StoredSettings);
  }
}

function withColor(colors: string[], index: number, color: string): string[] {
  const next = colors.slice();
  next[index] = color.toLowerCase();
  return next;
}

/** Stored dice buttons as far as they are usable: text only, trimmed, once each, at most {@link MAX_CUSTOM_DICE}. */
function normalizeCustomDice(stored: unknown): string[] {
  if (!Array.isArray(stored)) {
    return [];
  }
  const dice = stored
    .filter((d): d is string => typeof d === 'string')
    .map((d) => d.trim())
    .filter((d) => d && d.length <= MAX_DICE_LENGTH);
  return [...new Set(dice)].slice(0, MAX_CUSTOM_DICE);
}

/** A stored or chosen opacity within 0 to 1, in hundredths; the default for what is no number. */
function normalizeFadedNameOpacity(opacity: unknown): number {
  return typeof opacity === 'number' && Number.isFinite(opacity)
    ? Math.round(Math.min(1, Math.max(0, opacity)) * 100) / 100
    : DEFAULT_FADED_NAME_OPACITY;
}

function normalizeMaxPenWidth(width: number): number {
  return Number.isFinite(width)
    ? Math.min(MAX_PEN_WIDTH, Math.max(1, Math.round(width)))
    : DEFAULT_MAX_PEN_WIDTH;
}
