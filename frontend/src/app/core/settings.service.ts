import { computed, Injectable, Signal, signal, WritableSignal } from '@angular/core';

const STORAGE_KEY = 'rrpg.settings';

/** A shortcut action; which role may use it is decided by the page that dispatches it. */
export type ActionId =
  | 'move'
  | 'acted'
  | 'draw'
  | 'fit'
  | 'gmView'
  | 'walls'
  | 'endWall'
  | 'recalculateFog'
  | 'playerView'
  | 'rotateLeft'
  | 'rotateRight'
  | 'rotateHold';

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
  { id: 'draw', label: 'Draw', audience: 'all' },
  { id: 'fit', label: 'Fit to view', audience: 'all' },
  { id: 'gmView', label: 'Show GM view', audience: 'player' },
  { id: 'walls', label: 'Walls', audience: 'gm' },
  { id: 'endWall', label: 'End line or wall / hold to erase', audience: 'all' },
  { id: 'rotateLeft', label: 'Turn object left 15°', audience: 'all' },
  { id: 'rotateRight', label: 'Turn object right 15°', audience: 'all' },
  { id: 'rotateHold', label: 'Hold to rotate objects', audience: 'all' },
  { id: 'acted', label: 'Mark selected PC/NPC as acted', audience: 'all' },
  { id: 'recalculateFog', label: 'Update FoW', audience: 'gm' },
  { id: 'playerView', label: 'Switch GM / player view', audience: 'gm' },
];

/**
 * Newer actions come first: a key the user already bound to an older action keeps working for that action, because
 * later entries win when keys are looked up.
 */
const DEFAULT_SHORTCUTS: Record<ActionId, string> = {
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
/** Black, stone grey, farmhouse ochre, earth brown and iron. */
export const DEFAULT_WALL_PALETTE = ['#000000', '#8b8680', '#c19a49', '#6b4f2a', '#4a4f55'];
/** The dark grey new maps start with, black, grass, sand and deep water. */
export const DEFAULT_BACKGROUND_PALETTE = ['#2b2d36', '#000000', '#3a5f0b', '#7a6a4f', '#1f3b57'];
/** The white new maps start with, black, grey, yellow and cyan. */
export const DEFAULT_GRID_PALETTE = ['#ffffff', '#000000', '#808080', '#facc15', '#22d3ee'];
/** Blue, red, green, yellow and purple; new tokens start with the first. */
export const DEFAULT_TOKEN_PALETTE = ['#3b82f6', '#ef4444', '#22c55e', '#eab308', '#a855f7'];
/** Grey, wood, light stone, iron and ochre; new objects start with the first. */
export const DEFAULT_OBJECT_PALETTE = ['#808080', '#8b5a2b', '#a8a29e', '#4a4f55', '#c19a49'];
const DEFAULT_MAX_PEN_WIDTH = 100;

/** The palettes of five colors each, offered in the color pickers. */
export type PaletteId = 'draw' | 'wall' | 'background' | 'grid' | 'token' | 'object';

/**
 * The palettes that may hold see-through colors (#rrggbbaa): drawings, tokens and objects. Walls, the map background
 * and the grid are always solid.
 */
export const ALPHA_PALETTES: ReadonlySet<PaletteId> = new Set<PaletteId>([
  'draw',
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

interface StoredSettings {
  shortcuts?: Partial<Record<ActionId, string>>;
  selectionFollow?: SelectionFollow;
  paletteColors?: string[];
  wallPaletteColors?: string[];
  backgroundPaletteColors?: string[];
  gridPaletteColors?: string[];
  tokenPaletteColors?: string[];
  objectPaletteColors?: string[];
  maxPenWidth?: number;
}

function load(): StoredSettings {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as StoredSettings;
  } catch {
    return {};
  }
}

/**
 * Remembers the user's keyboard shortcuts, palette colors, pencil width and what selecting on the board does to the
 * side panel, across page loads.
 */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly stored = load();

  private readonly shortcutState = signal<Record<ActionId, string>>({
    ...DEFAULT_SHORTCUTS,
    ...(this.stored.shortcuts ?? {}),
  });
  private readonly paletteStates = Object.fromEntries(
    (Object.keys(DEFAULT_PALETTES) as PaletteId[]).map((id) => {
      const stored = this.stored[STORED_PALETTE[id]] as string[] | undefined;
      return [id, signal<string[]>(DEFAULT_PALETTES[id].map((c, i) => stored?.[i] ?? c))];
    }),
  ) as Record<PaletteId, WritableSignal<string[]>>;
  private readonly maxPenWidthState = signal(
    normalizeMaxPenWidth(this.stored.maxPenWidth ?? DEFAULT_MAX_PEN_WIDTH),
  );
  private readonly selectionFollowState = signal<SelectionFollow>(
    SELECTION_FOLLOWS.includes(this.stored.selectionFollow as SelectionFollow)
      ? (this.stored.selectionFollow as SelectionFollow)
      : 'open',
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
  readonly maxPenWidth = this.maxPenWidthState.asReadonly();
  readonly selectionFollow = this.selectionFollowState.asReadonly();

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

  setMaxPenWidth(width: number): void {
    this.maxPenWidthState.set(normalizeMaxPenWidth(width));
    this.persist();
  }

  setSelectionFollow(follow: SelectionFollow): void {
    this.selectionFollowState.set(follow);
    this.persist();
  }

  private persist(): void {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          shortcuts: this.shortcutState(),
          ...Object.fromEntries(
            (Object.keys(this.paletteStates) as PaletteId[]).map((id) => [
              STORED_PALETTE[id],
              this.paletteStates[id](),
            ]),
          ),
          maxPenWidth: this.maxPenWidthState(),
          selectionFollow: this.selectionFollowState(),
        } satisfies StoredSettings),
      );
    } catch {
      // Remembering preferences is a convenience only.
    }
  }
}

function withColor(colors: string[], index: number, color: string): string[] {
  const next = colors.slice();
  next[index] = color.toLowerCase();
  return next;
}

function normalizeMaxPenWidth(width: number): number {
  return Number.isFinite(width) ? Math.max(1, Math.round(width)) : DEFAULT_MAX_PEN_WIDTH;
}
