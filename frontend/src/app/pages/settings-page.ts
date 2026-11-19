import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, HostListener, inject, signal } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { PaletteEditor } from '../board/palette-editor';
import { BoardStore } from '../core/board.store';
import {
  ActionId,
  ALPHA_PALETTES,
  DEFAULT_PALETTES,
  keyLabel,
  PaletteId,
  SelectionFollow,
  SettingsService,
  SHORTCUT_ACTIONS,
} from '../core/settings.service';
import { PageHeader } from '../ui/page-header';
import { InfoTip } from '../ui/info-tip';
import { UnsavedDrafts } from '../ui/unsaved-drafts';
import { CampaignGearEditor } from './campaign-gear-editor';
import { CampaignNameEditor } from './campaign-name-editor';
import { CampaignSettingsFile } from './campaign-settings-file';
import { CampaignStatesEditor } from './campaign-states-editor';
import { CampaignSkillsEditor } from './campaign-skills-editor';
import { CampaignDerivedValuesEditor } from './campaign-derived-values-editor';
import { CampaignStatsEditor } from './campaign-stats-editor';
import { HitLocationsEditor } from './hit-locations-editor';

export type SettingsTab = 'shortcuts' | 'draw' | 'maps' | 'tokens' | 'misc' | 'campaign';

/** The tabs, in order; the GM-only ones are left out for players. */
const TABS: readonly { id: SettingsTab; label: string; gmOnly: boolean }[] = [
  { id: 'shortcuts', label: 'Keyboard shortcuts', gmOnly: false },
  { id: 'draw', label: 'Draw', gmOnly: false },
  { id: 'maps', label: 'Maps', gmOnly: true },
  { id: 'tokens', label: 'Tokens', gmOnly: false },
  { id: 'misc', label: 'Misc', gmOnly: false },
  { id: 'campaign', label: 'Campaign', gmOnly: true },
];

/** The folds of the Campaign tab. */
type Fold = 'states' | 'hitPoints' | 'stats' | 'derived' | 'skills' | 'gear';

/**
 * The tab and the open folds, kept for this browser tab (sessionStorage survives a reload) so the page opens as it was
 * left.
 */
const VIEW_KEY = 'rrpg.settingsView';

interface StoredView {
  tab?: SettingsTab;
  open?: Fold[];
}

function storedView(): StoredView {
  try {
    const view = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? '{}') as StoredView;
    return { tab: view.tab, open: Array.isArray(view.open) ? view.open : [] };
  } catch {
    return {};
  }
}

function storeView(view: StoredView): void {
  try {
    sessionStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    // Without storage the page just opens on the first tab.
  }
}

const SELECTION_FOLLOW_OPTIONS: readonly { value: SelectionFollow; label: string }[] = [
  { value: 'open', label: 'Show its section, and open the side panel if it is hidden' },
  { value: 'ifOpen', label: 'Show its section only while the side panel is open' },
  { value: 'never', label: 'Leave the side panel as it is' },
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

/** Asks before leaving the settings with campaign changes that are not saved. */
export const unsavedSettingsGuard: CanDeactivateFn<SettingsPage> = (page) =>
  !page.hasUnsavedChanges() || confirm(LEAVE_UNSAVED);

const LEAVE_UNSAVED = 'Leave without saving the changes?';

/**
 * The user's own preferences (shortcuts, the palettes offered in the color pickers, pencil width), kept in this
 * browser, and for the GM the door thickness and the Campaign tab, which are shared with everybody in the campaign.
 * The Campaign tab's sections are saved one by one; leaving the tab or the page with one unsaved asks first.
 */
@Component({
  selector: 'app-settings-page',
  providers: [UnsavedDrafts],
  imports: [
    PageHeader,
    CampaignGearEditor,
    CampaignNameEditor,
    CampaignSettingsFile,
    CampaignStatesEditor,
    CampaignSkillsEditor,
    CampaignStatsEditor,
    CampaignDerivedValuesEditor,
    HitLocationsEditor,
    InfoTip,
    NgTemplateOutlet,
    PaletteEditor,
  ],
  template: `
    <main class="page">
      <app-page-header heading="Settings" />

      <div class="tabs" role="tablist" aria-label="Settings">
        @for (t of tabs(); track t.id) {
          <button
            type="button"
            role="tab"
            [id]="'settings-tab-' + t.id"
            [attr.aria-selected]="tab() === t.id"
            [attr.aria-controls]="'settings-panel-' + t.id"
            [tabindex]="tab() === t.id ? 0 : -1"
            [class.active]="tab() === t.id"
            (click)="selectTab(t.id)"
            (keydown)="onTabKey($event)"
          >
            {{ t.label }}
          </button>
        }
      </div>

      <div
        class="panel"
        role="tabpanel"
        [id]="'settings-panel-' + tab()"
        [attr.aria-labelledby]="'settings-tab-' + tab()"
      >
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
              (reset)="settings.resetPalette(id)"
            />
          </section>
        </ng-template>

        @if (tab() === 'shortcuts') {
          <section>
            <ul class="rows">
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
                  step="1"
                  [value]="settings.maxPenWidth()"
                  (change)="settings.setMaxPenWidth(numberValueOf($event))"
                />
                px</span
              >
            </label>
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
                    (input)="setDoorThickness(numberValueOf($event))"
                  />
                  {{ doorThickness() }} px</span
                >
              </label>
            </section>
          }
        } @else if (tab() === 'maps') {
          <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'background' }" />
          <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'grid' }" />
        } @else if (tab() === 'tokens') {
          <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'token' }" />
          @if (store.isGm()) {
            <ng-container *ngTemplateOutlet="palette; context: { $implicit: 'object' }" />
          }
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
        } @else {
          <app-campaign-name-editor class="campaign-name" />
          <p class="shared">
            Saved for this campaign and used by everybody in it, unlike the other tabs, which are
            kept in this browser. The stats, skills, PC/NPC states and hit points can be downloaded
            as a file, and replaced by uploading one (what it leaves out is emptied).
          </p>
          <app-campaign-settings-file />
          <details class="fold" [open]="open().has('states')" (toggle)="setOpen('states', $event)">
            <summary class="heading">
              <h2>PC/NPC states</h2>
              <app-info-tip
                (click)="$event.preventDefault()"
                tipId="states-info"
                label="About PC/NPC states"
                text="Shift+click a PC or NPC on the board to set its states, on maps with Track states switched on under Rules. States with Turns can be set for a number of turns, which New turn counts down. A PC or NPC in a state without May act is marked as having acted, every turn it is in it."
              />
            </summary>
            <app-campaign-states-editor />
          </details>
          <details
            class="fold"
            [open]="open().has('hitPoints')"
            (toggle)="setOpen('hitPoints', $event)"
          >
            <summary class="heading">
              <h2>Hit points</h2>
              <app-info-tip
                (click)="$event.preventDefault()"
                tipId="hit-locations-info"
                label="About hit points"
                text="Whether PCs and NPCs have Total HP, and their hit locations: a roll of the die picks the location that is hit (RuneQuest style). Total HP without hit locations is D&amp;D style."
              />
            </summary>
            <app-hit-locations-editor />
          </details>
          <details class="fold" [open]="open().has('stats')" (toggle)="setOpen('stats', $event)">
            <summary class="heading">
              <h2>Stats</h2>
              <app-info-tip
                (click)="$event.preventDefault()"
                tipId="stats-info"
                label="About stats"
                text="The stats every character sheet has a value for. Sheet files name them by their abbreviation; select a PC or NPC on the board to see, download or upload its sheet."
              />
            </summary>
            <app-campaign-stats-editor />
          </details>
          <details
            class="fold"
            [open]="open().has('derived')"
            (toggle)="setOpen('derived', $event)"
          >
            <summary class="heading">
              <h2>Derived values</h2>
              <app-info-tip
                (click)="$event.preventDefault()"
                tipId="derived-values-info"
                label="About derived values"
                text="Values every PC and NPC sheet shows, worked out from its stats, such as a damage bonus. A formula can roll the tables of the projects listed under Tables from; sheet text can show a value with {name}."
              />
            </summary>
            <app-campaign-derived-values-editor />
          </details>
          <details class="fold" [open]="open().has('skills')" (toggle)="setOpen('skills', $event)">
            <summary class="heading">
              <h2>Skills</h2>
              <app-info-tip
                (click)="$event.preventDefault()"
                tipId="skills-info"
                label="About skills"
                text="The skills every downloaded sheet file lists, also those a PC or NPC has no value in, in this order. Groups go into the files as comments above their skills. Sheets keep their values by skill name: taking a skill off the list leaves it on the sheets, renaming one renames it on them."
              />
            </summary>
            <app-campaign-skills-editor />
          </details>
          <details class="fold" [open]="open().has('gear')" (toggle)="setOpen('gear', $event)">
            <summary class="heading">
              <h2>Gear</h2>
              <app-info-tip
                (click)="$event.preventDefault()"
                tipId="gear-info"
                label="About gear"
                text="Armor, items and effects that change armor points (with armor points switched on under Hit points), stats and skills while they are on. PCs and NPCs get their own copies from this library on their sheets, where they are turned on and off; changing the library leaves those copies as they are."
              />
            </summary>
            <app-campaign-gear-editor />
          </details>
        }
      </div>
    </main>
  `,
  styles: `
    main {
      --page-width: 40rem;
    }
    .tabs {
      display: flex;
      gap: var(--space-xs);
      border-bottom: 1px solid var(--border);
    }
    .tabs button {
      margin-bottom: -1px;
      padding: var(--space-sm) var(--space-lg);
      border: 1px solid transparent;
      border-bottom: 0;
      border-radius: var(--radius) var(--radius) 0 0;
      background: none;
      color: var(--muted);
    }
    .tabs button:hover {
      color: var(--text);
    }
    .tabs button.active {
      border-color: var(--border);
      background: var(--panel);
      color: var(--text);
    }
    .panel {
      padding: var(--space-lg);
      background: var(--panel);
      border: 1px solid var(--border);
      border-top: 0;
      border-radius: 0 0 var(--radius) var(--radius);
    }
    h2 {
      margin: 0 0 0.5rem;
      font-size: var(--text-md);
      color: var(--muted);
    }
    section + section {
      margin-top: 1.25rem;
    }
    .rows {
      list-style: none;
      margin: 0;
      padding: 0;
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
    .setting-row input[type='number'] {
      width: 5rem;
    }
    .heading {
      display: flex;
      align-items: center;
      margin-bottom: 0.5rem;
    }
    .heading h2 {
      margin: 0;
    }
    .fold + .fold {
      margin-top: 0.75rem;
    }
    .fold > summary {
      cursor: pointer;
      list-style: none;
      user-select: none;
    }
    .fold > summary::-webkit-details-marker {
      display: none;
    }
    .fold > summary::before {
      content: '';
      flex-shrink: 0;
      width: 0;
      height: 0;
      margin-right: 0.45rem;
      border-left: 0.35rem solid var(--muted);
      border-top: 0.3rem solid transparent;
      border-bottom: 0.3rem solid transparent;
      transition: transform 0.15s;
    }
    .fold[open] > summary::before {
      transform: rotate(90deg);
    }
    .fold:not([open]) > summary {
      margin-bottom: 0;
    }
    .choices {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      margin: 0;
      padding: 0;
      border: 0;
    }
    .choices legend {
      padding: 0;
    }
    .campaign-name {
      margin-bottom: 1.25rem;
    }
    .shared {
      margin: 0 0 1.25rem;
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class SettingsPage {
  protected readonly store = inject(BoardStore);
  protected readonly settings = inject(SettingsService);

  protected readonly tabs = computed(() => TABS.filter((t) => !t.gmOnly || this.store.isGm()));
  private readonly stored = storedView();
  protected readonly tab = signal<SettingsTab>(
    this.tabs().some((t) => t.id === this.stored.tab) ? this.stored.tab! : 'shortcuts',
  );
  /** The folds of the Campaign tab that are open. */
  protected readonly open = signal<ReadonlySet<Fold>>(new Set(this.stored.open));

  private readonly drafts = inject(UnsavedDrafts, { self: true });

  constructor() {
    effect(() => storeView({ tab: this.tab(), open: [...this.open()] }));
  }

  /** Whether a section of the Campaign tab has changes that are not saved. */
  hasUnsavedChanges(): boolean {
    return this.drafts.any();
  }

  /** Shows a tab, after asking when that leaves unsaved campaign changes behind; false when the user stays. */
  protected selectTab(id: SettingsTab): boolean {
    if (id !== this.tab() && this.hasUnsavedChanges() && !confirm(LEAVE_UNSAVED)) {
      return false;
    }
    this.tab.set(id);
    return true;
  }

  @HostListener('window:beforeunload', ['$event'])
  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) {
      event.preventDefault();
    }
  }

  protected setOpen(fold: Fold, event: Event): void {
    const isOpen = (event.target as HTMLDetailsElement).open;
    if (isOpen !== this.open().has(fold)) {
      this.open.update((folds) => {
        const next = new Set(folds);
        if (isOpen) {
          next.add(fold);
        } else {
          next.delete(fold);
        }
        return next;
      });
    }
  }
  protected readonly palettes = PALETTES;
  protected readonly selectionFollowOptions = SELECTION_FOLLOW_OPTIONS;
  protected readonly defaults = DEFAULT_PALETTES;
  protected readonly alphaPalettes = ALPHA_PALETTES;

  /** The server accepts a door thickness in this range (world pixels). */
  protected readonly minDoorThickness = 4;
  protected readonly maxDoorThickness = 40;
  protected readonly doorThickness = computed(
    () => this.store.board()?.settings.doorThickness ?? 16,
  );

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

  /** Arrow keys, Home and End move between the tabs, as in any tab list. */
  protected onTabKey(event: KeyboardEvent): void {
    const tabs = this.tabs();
    const index = tabs.findIndex((t) => t.id === this.tab());
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (index - 1 + tabs.length) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? tabs.length - 1
              : -1;
    if (next < 0) {
      return;
    }
    event.preventDefault();
    if (!this.selectTab(tabs[next].id)) {
      return;
    }
    const tablist = (event.target as HTMLElement).parentElement;
    (tablist?.children[next] as HTMLElement | undefined)?.focus();
  }

  @HostListener('document:keydown.escape')
  protected cancelRebind(): void {
    this.rebinding.set(null);
  }

  protected onKey(event: KeyboardEvent, action: ActionId): void {
    if (this.rebinding() !== action) {
      return;
    }
    // Only accept a single printable character (letters, digits); ignore modifiers and navigation keys.
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      this.settings.setShortcut(action, event.key.toLowerCase());
      this.rebinding.set(null);
    }
  }

  /** Keeps the rest of the campaign rules and broadcasts the new door thickness. */
  protected setDoorThickness(doorThickness: number): void {
    const settings = this.store.board()?.settings;
    if (settings) {
      this.store.updateSettings({ ...settings, doorThickness });
    }
  }

  protected numberValueOf(event: Event): number {
    return (event.target as HTMLInputElement).valueAsNumber;
  }
}
