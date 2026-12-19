import { NgTemplateOutlet } from '@angular/common';
import { NewCampaignTools } from './new-campaign-tools';
import { AuthService } from '../core/auth.service';
import { TabPanel, Tabs } from '../ui/tabs';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ColorPicker } from '../board/color-picker';
import { PaletteEditor } from '../board/palette-editor';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import {
  ActionId,
  ALPHA_PALETTES,
  DEFAULT_ERASE_COLORS,
  DEFAULT_PALETTES,
  EraseColorId,
  keyLabel,
  PaletteId,
  MoveDistances,
  SelectionFollow,
  MAX_PEN_WIDTH,
  NAMED_SHORTCUT_KEYS,
  SettingsService,
  SHORTCUT_ACTIONS,
} from '../core/settings.service';
import { isRecord } from '../core/plain-values';
import { readJson, writeJson } from '../core/storage';
import { checkedOf, numberOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { PageHeader } from '../ui/page-header';
import { InfoTip } from '../ui/info-tip';
import { DEFAULT_WALL_WIDTHS } from '../board/pixi/wall-shapes';
import { SECTION_HEADING_STYLES } from './page-styles';

export type SettingsTab = 'shortcuts' | 'draw' | 'maps' | 'tokens' | 'campaigns' | 'misc';

/**
 * The tabs, in order; the GM-only ones are left out for players, the host-only ones for those who may not create a
 * campaign.
 */
const TABS: readonly { id: SettingsTab; label: string; gmOnly: boolean; hostOnly?: boolean }[] = [
  { id: 'shortcuts', label: 'Keyboard shortcuts', gmOnly: false },
  { id: 'draw', label: 'Draw', gmOnly: false },
  { id: 'maps', label: 'Maps', gmOnly: true },
  { id: 'tokens', label: 'Tokens', gmOnly: false },
  { id: 'campaigns', label: 'New campaigns', gmOnly: false, hostOnly: true },
  { id: 'misc', label: 'Misc', gmOnly: false },
];

/** The tab, kept for this browser tab (sessionStorage survives a reload) so the page opens as it was left. */
const VIEW_KEY = 'rrpg.settingsView';

interface StoredView {
  tab?: SettingsTab;
}

function storedView(): StoredView {
  const { tab } = readJson(VIEW_KEY, isRecord, {}, 'session');
  return { tab: TABS.find((t) => t.id === tab)?.id };
}

/** Without storage the page just opens on the first tab. */
function storeView(view: StoredView): void {
  writeJson(VIEW_KEY, view, 'session');
}

const SELECTION_FOLLOW_OPTIONS: readonly { value: SelectionFollow; label: string }[] = [
  { value: 'open', label: 'Show its section, and open the side panel if it is hidden' },
  { value: 'ifOpen', label: 'Show its section only while the side panel is open' },
  { value: 'never', label: 'Leave the side panel as it is' },
];

/** The choices of which dragged PCs/NPCs show how far they went, as the Tokens tab says them. */
const MOVE_DISTANCE_OPTIONS: readonly { value: MoveDistances; label: string }[] = [
  { value: 'NONE', label: 'Off' },
  { value: 'OWN', label: 'Mine: my own drags' },
  { value: 'ALL', label: "All: every drag I see, the others' too" },
];

const PALETTES: Record<PaletteId, { title: string; info: string | null; reset: string }> = {
  draw: { title: 'Draw palette', info: null, reset: 'Back to the default draw colors' },
  wall: {
    title: 'Wall palette',
    info: 'The colors offered for walls, doors and secret doors.',
    reset: 'Back to the default wall colors',
  },
  background: {
    title: 'Background palette',
    info: 'The colors offered for the board of a map, wherever its picture does not cover it.',
    reset: 'Back to the default background colors',
  },
  grid: {
    title: 'Grid palette',
    info: 'The colors offered for the grid lines of a map.',
    reset: 'Back to the default grid colors',
  },
  token: {
    title: 'PC/NPC palette',
    info: 'The colors offered for PC/NPC; a new PC/NPC starts with the first one.',
    reset: 'Back to the default PC/NPC colors',
  },
  object: {
    title: 'Object palette',
    info: 'The colors offered for objects without an image; a new object starts with the first one.',
    reset: 'Back to the default object colors',
  },
};

/** The colors marking what the erasers would take; only the GM erases walls. */
const ERASE_COLORS: readonly {
  id: EraseColorId;
  label: string;
  info: string;
  gmOnly: boolean;
}[] = [
  {
    id: 'whole',
    label: 'What would be erased',
    info: 'The color marking what an eraser would take on the board.',
    gmOnly: false,
  },
  {
    id: 'part',
    label: 'Wall parts a drag would erase',
    info: 'The color marking what dragging Erase wall parts would take; what a click would take has the color above.',
    gmOnly: true,
  },
];

/**
 * The user's own preferences (shortcuts, the palettes offered in the color pickers, eraser colors, pencil width, what selecting does,
 * whether a long click pings, how strongly partly covered PC/NPC names show), kept in this browser, and for the GM the door and wall thicknesses, which are the campaign's. What else the campaign shares with
 * everybody in it is on the Campaign page.
 */
@Component({
  selector: 'app-settings-page',
  imports: [
    TabPanel,
    Tabs,
    PageHeader,
    InfoTip,
    ColorPicker,
    Icon,
    NgTemplateOutlet,
    PaletteEditor,
    RouterLink,
    NewCampaignTools,
  ],
  host: { '(document:keydown.escape)': 'cancelRebind()' },
  template: `
    <main class="page">
      <app-page-header
        heading="Settings"
        subtitle="Your own preferences, kept in this browser; New campaigns with your account when you are signed in."
      />
      @if (store.isGm()) {
        <p class="campaign-link">
          What is set up for the whole campaign (its name, Discord channel and Game System: stats,
          skills, hit points, gear ...) is on the <a routerLink="/campaign">Campaign</a> page.
        </p>
      }

      <app-tabs
        label="Settings"
        idPrefix="settings"
        [tabs]="tabs()"
        [selected]="tab()"
        (chosen)="tab.set($event)"
      />

      <div class="panel" appTabPanel="settings" [tab]="tab()">
        <ng-template #palette let-id>
          @let p = palettes[asPalette(id)];
          <section>
            <div class="heading">
              <h2>{{ p.title }}</h2>
              @if (p.info) {
                <app-info-tip
                  [tipId]="id + '-palette-info'"
                  [label]="'About the ' + p.title.toLowerCase()"
                  [text]="p.info"
                />
              }
            </div>
            <app-palette-editor
              [name]="p.title"
              [resetTitle]="p.reset"
              [describedBy]="p.info ? id + '-palette-info' : null"
              [colors]="settings.palette(id)()"
              [defaults]="defaults[asPalette(id)]"
              [alpha]="alphaPalettes.has(asPalette(id))"
              (colorChange)="settings.setPaletteColor(id, $event.index, $event.color)"
              (paletteReset)="settings.resetPalette(id)"
            />
          </section>
        </ng-template>

        @if (tab() === 'shortcuts') {
          <section>
            <ul class="plain-list rows">
              @for (action of visibleActions(); track action.id) {
                <li>
                  <span>{{ action.label }}</span>
                  <button
                    type="button"
                    class="key"
                    [class.capturing]="rebinding() === action.id"
                    [attr.aria-label]="'Change shortcut for ' + action.label"
                    (click)="rebinding.set(action.id)"
                    (keydown)="onKey($event, action.id)"
                  >
                    {{
                      rebinding() === action.id
                        ? 'Press a key...'
                        : keyLabel(settings.shortcuts()[action.id])
                    }}
                  </button>
                </li>
              }
            </ul>
          </section>
        } @else if (tab() === 'draw') {
          <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'draw' }" />

          <section>
            <label class="setting-row">
              <span>Maximum pencil width</span>
              <span
                ><input
                  type="number"
                  min="1"
                  [max]="maxPenWidthLimit"
                  step="1"
                  [value]="settings.maxPenWidth()"
                  (change)="settings.setMaxPenWidth(numberOf($event))"
                />
                px</span
              >
            </label>
          </section>

          <section>
            <div class="heading"><h2>Eraser colors</h2></div>
            <div class="erase-colors">
              @for (row of eraseColors(); track row.id) {
                @let color = settings.eraseColors()[row.id];
                @let standard = defaultEraseColors[row.id];
                <div class="setting-row">
                  <span
                    >{{ row.label }}
                    <app-info-tip
                      [tipId]="'erase-' + row.id + '-info'"
                      [label]="'About the color of ' + row.label.toLowerCase()"
                      [text]="row.info"
                  /></span>
                  <span class="color-choice">
                    <app-color-picker
                      class="color"
                      [label]="row.label"
                      [color]="color"
                      [swatches]="[standard]"
                      (colorChange)="settings.setEraseColor(row.id, $event)"
                    />
                    <button
                      type="button"
                      class="reset"
                      [attr.aria-label]="'Reset color: ' + row.label"
                      title="Back to the default color"
                      [disabled]="color === standard"
                      (click)="settings.setEraseColor(row.id, standard)"
                    >
                      <app-icon name="reset" />
                    </button>
                  </span>
                </div>
              }
            </div>
          </section>

          @if (store.isGm()) {
            <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'wall' }" />

            <section>
              <label class="setting-row">
                <span
                  >Door thickness
                  <app-info-tip
                    tipId="door-thickness-info"
                    label="About door thickness"
                    text="How thick doors are drawn on the board, for everyone."
                /></span>
                <span
                  ><input
                    type="range"
                    [min]="minDoorThickness"
                    [max]="maxDoorThickness"
                    step="1"
                    aria-describedby="door-thickness-info"
                    [disabled]="!store.board()"
                    [value]="doorThickness()"
                    (input)="setDoorThickness(numberOf($event))"
                  />
                  {{ doorThickness() }} px</span
                >
              </label>
              @for (wall of wallWidths(); track wall.key) {
                <label class="setting-row">
                  <span
                    >{{ wall.label }}
                    <app-info-tip
                      [tipId]="wall.key + '-info'"
                      [label]="'About ' + wall.label.toLowerCase()"
                      [text]="wall.info"
                  /></span>
                  <span
                    ><input
                      type="range"
                      [min]="minWallThickness"
                      [max]="maxWallThickness"
                      step="1"
                      [attr.aria-describedby]="wall.key + '-info'"
                      [disabled]="!store.board()"
                      [value]="wall.pixels"
                      (input)="setWallThickness(wall.key, numberOf($event))"
                    />
                    {{ wall.pixels }} px</span
                  >
                </label>
              }
            </section>
          }
        } @else if (tab() === 'maps') {
          <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'background' }" />
          <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'grid' }" />
        } @else if (tab() === 'tokens') {
          <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'token' }" />

          <section>
            <label class="setting-row">
              <span
                >Partly covered PC/NPC names
                <app-info-tip
                  tipId="faded-names-info"
                  label="About partly covered PC/NPC names"
                  text="How strongly the name of a PC/NPC that runs into another name shows, behind it. 0% leaves such names out; 100% shows them as strongly as the others."
              /></span>
              <span
                ><input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  aria-describedby="faded-names-info"
                  [value]="fadedNamePercent()"
                  (input)="settings.setFadedNameOpacity(numberOf($event) / 100)"
                />
                {{ fadedNamePercent() }}%</span
              >
            </label>
          </section>

          <section>
            <fieldset class="choices">
              <legend><h2>Move distances</h2></legend>
              <p class="hint">
                A dragged PC or NPC shows how far it went: a dot where it started, a line, and the
                distance. Only on your screen; also under the tools in the Play section.
              </p>
              @for (option of moveDistanceOptions; track option.value) {
                <label class="field check">
                  <input
                    type="radio"
                    name="move-distances"
                    [value]="option.value"
                    [checked]="settings.moveDistances() === option.value"
                    (change)="settings.setMoveDistances(option.value)"
                  />
                  {{ option.label }}
                </label>
              }
            </fieldset>
          </section>
          @if (store.isGm()) {
            <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'object' }" />
          }
        } @else if (tab() === 'campaigns') {
          <section>
            <app-new-campaign-tools />
          </section>
        } @else if (tab() === 'misc') {
          <section>
            <fieldset class="choices">
              <legend><h2>When a PC/NPC or object is selected on the board</h2></legend>
              @for (option of selectionFollowOptions; track option.value) {
                <label class="field check">
                  <input
                    type="radio"
                    name="selection-follow"
                    [value]="option.value"
                    [checked]="settings.selectionFollow() === option.value"
                    (change)="settings.setSelectionFollow(option.value)"
                  />
                  {{ option.label }}
                </label>
              }
            </fieldset>
          </section>

          <section>
            <label class="field check">
              <input
                type="checkbox"
                aria-label="Ping on long click"
                aria-describedby="ping-on-hold-info"
                [checked]="settings.pingOnHold()"
                (change)="settings.setPingOnHold(checkedOf($event))"
              />
              <span
                >Ping on long click
                <app-info-tip
                  tipId="ping-on-hold-info"
                  label="About ping on long click"
                  text="Pressing and holding on the map for half a second pings the spot. When this is off, Alt+click still pings; a touch screen then has no way to ping."
              /></span>
            </label>
          </section>
        }
      </div>
    </main>
  `,
  styles: [
    SECTION_HEADING_STYLES,
    `
      .campaign-link {
        margin: -0.75rem 0 1.25rem;
        color: var(--muted);
        font-size: var(--text-sm);
      }
      main {
        --page-width: 40rem;
      }
      .panel {
        padding: var(--space-lg);
        background: var(--panel);
        border: 1px solid var(--border);
        border-top: 0;
        border-radius: 0 0 var(--radius) var(--radius);
      }
      section + section {
        margin-top: 1.25rem;
      }
      .rows {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
      }
      .rows li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-lg);
      }
      .key {
        min-width: 7rem;
        text-align: center;
        font-variant: small-caps;
      }
      .key.capturing {
        outline: 2px solid var(--accent);
      }
      .setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-lg);
      }
      .erase-colors {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
      }
      .color-choice {
        display: flex;
        gap: var(--space-sm);
      }
      .color-choice .color {
        width: 5rem;
        height: 2.2rem;
      }
      .reset {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 2.2rem;
        padding: 0 var(--space-sm);
      }
      .setting-row input[type='number'] {
        width: 5rem;
      }
      .heading {
        display: flex;
        align-items: center;
        margin-bottom: var(--space-sm);
      }
      .heading h2 {
        margin: 0;
      }
      /* The choices without the fieldset's box. */
      .choices {
        padding: 0;
        border: 0;
      }
      .choices legend {
        padding: 0;
      }
    `,
  ],
})
export class SettingsPage {
  protected readonly store = inject(BoardStore);
  protected readonly campaignCommands = inject(CampaignCommands);
  protected readonly settings = inject(SettingsService);
  /** How strongly partly covered PC/NPC names show, in percent. */
  protected readonly fadedNamePercent = computed(() =>
    Math.round(this.settings.fadedNameOpacity() * 100),
  );
  /** The widest the pencil can be set to. */
  protected readonly maxPenWidthLimit = MAX_PEN_WIDTH;

  private readonly auth = inject(AuthService);
  protected readonly tabs = computed(() =>
    TABS.filter((t) => (!t.gmOnly || this.store.isGm()) && (!t.hostOnly || this.auth.canHost())),
  );
  private readonly stored = storedView();
  protected readonly tab = signal<SettingsTab>(
    this.tabs().some((t) => t.id === this.stored.tab) ? this.stored.tab! : 'shortcuts',
  );
  constructor() {
    effect(() => storeView({ tab: this.tab() }));
  }

  protected readonly numberOf = numberOf;
  protected readonly checkedOf = checkedOf;
  protected readonly palettes = PALETTES;
  protected readonly selectionFollowOptions = SELECTION_FOLLOW_OPTIONS;
  protected readonly moveDistanceOptions = MOVE_DISTANCE_OPTIONS;
  protected readonly defaults = DEFAULT_PALETTES;
  protected readonly alphaPalettes = ALPHA_PALETTES;
  protected readonly defaultEraseColors = DEFAULT_ERASE_COLORS;
  /** The eraser colors offered to this user. */
  protected readonly eraseColors = computed(() =>
    ERASE_COLORS.filter((c) => !c.gmOnly || this.store.isGm()),
  );

  /** The server accepts a door thickness in this range (world pixels). */
  protected readonly minDoorThickness = 4;
  protected readonly maxDoorThickness = 40;
  protected readonly doorThickness = computed(
    () => this.store.board()?.settings.doorThickness ?? 16,
  );

  /** The server accepts a medium or thick wall thickness in this range (world pixels); thin walls are 5. */
  protected readonly minWallThickness = 6;
  protected readonly maxWallThickness = 80;
  /** How thick the campaign draws medium and thick walls (thin ones are 5 pixels), as the GM may set them. */
  protected readonly wallWidths = computed(() => {
    const settings = this.store.board()?.settings;
    return [
      {
        key: 'mediumWallThickness' as const,
        label: 'Medium wall thickness',
        info: 'How thick walls drawn as medium are drawn on the board, for everyone. Thin walls are 5 pixels.',
        pixels: settings?.mediumWallThickness ?? DEFAULT_WALL_WIDTHS.medium,
      },
      {
        key: 'thickWallThickness' as const,
        label: 'Thick wall thickness',
        info: 'How thick walls drawn as thick are drawn on the board, for everyone. Thin walls are 5 pixels.',
        pixels: settings?.thickWallThickness ?? DEFAULT_WALL_WIDTHS.thick,
      },
    ];
  });

  protected readonly rebinding = signal<ActionId | null>(null);

  /** The shortcuts offered to this user: GM-only and player-only rows are filtered by role. */
  protected readonly visibleActions = computed(() =>
    SHORTCUT_ACTIONS.filter(
      (a) =>
        a.audience === 'all' ||
        (a.audience === 'gm' && this.store.isGm()) ||
        (a.audience === 'player' && !this.store.isGm()),
    ),
  );

  /** Types the palette id handed to the palette template, whose context is untyped. */
  protected asPalette(id: PaletteId): PaletteId {
    return id;
  }

  protected keyLabel(key: string): string {
    return keyLabel(key);
  }

  /** Escape anywhere stops waiting for a new shortcut key. */
  protected cancelRebind(): void {
    this.rebinding.set(null);
  }

  protected onKey(event: KeyboardEvent, action: ActionId): void {
    if (this.rebinding() !== action) {
      return;
    }
    // Only accept a single printable character (letters, digits) or Page Up/Down; ignore modifiers and other keys.
    const named = event.key.toLowerCase() in NAMED_SHORTCUT_KEYS;
    if ((event.key.length === 1 || named) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      this.settings.setShortcut(action, event.key.toLowerCase());
      this.rebinding.set(null);
    }
  }

  /** Sets the new door thickness for the campaign; the other rules stay as they are. */
  protected setDoorThickness(doorThickness: number): void {
    this.campaignCommands.updateSettings({ doorThickness });
  }

  /** Sets how thick medium or thick walls are drawn for the campaign; the other rules stay as they are. */
  protected setWallThickness(
    key: 'mediumWallThickness' | 'thickWallThickness',
    pixels: number,
  ): void {
    this.campaignCommands.updateSettings({ [key]: pixels });
  }
}
