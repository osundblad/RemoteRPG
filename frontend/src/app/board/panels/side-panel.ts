import { NgTemplateOutlet } from '@angular/common';
import { ToolsMenu } from './tools-menu';
import { hasTool } from '../../core/board-tools';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Campaign } from '../../core/board-state';
import { PendingNewOnMap } from '../../core/pending-new-on-map';
import { SettingsService } from '../../core/settings.service';
import {
  CharacterSheet,
  DEFAULT_VISION_RADIUS,
  ImportableToken,
  MapObject,
  Roll,
  MapState,
  SessionInfo,
  Token,
  NewTokenMode,
  TokenType,
} from '../../core/models';
import { mayRemoveToken } from '../../core/token-rules';
import { playersMayAdd } from '../../core/player-rules';
import { BoardActions } from '../../pages/board/board-actions';
import { AddTokenPanel, NewTokenStart } from './add-token-panel';
import { Icon } from '../../ui/icon';
import { PinButton } from '../../ui/pin-button';
import { DicePanel } from './dice-panel';
import { canSeeSheet } from './character-sheet-panel';
import { MapFilesPanel } from './map-files-panel';
import { MapBackgroundPanel } from './map-background-panel';
import { MapPanel } from './map-panel';
import { isOnlyStairs } from '../stairs-ways';
import { ObjectPanel } from './object-panel';
import { MapRulesPanel } from './map-rules-panel';
import { MapTurnsPanel } from './map-turns-panel';
import { PlacementAreasPanel } from './placement-areas-panel';
import { SectionDock } from './section-dock';
import { SectionStrip, StripSection } from './section-strip';
import { SelectedTokenPanel } from './selected-token-panel';
import { TokenList } from './token-list';
import { ExploringPanel } from '../../travel/exploring-panel';
import { PartiesPanel } from '../../travel/parties-panel';
import { EncountersPanel } from '../../travel/encounters-panel';
import { TravelTimesPanel } from '../../travel/travel-times-panel';
import { SiteList } from '../../travel/site-list';
import { FLYOUT_PANEL_STYLES } from './flyout-panel-styles';

/**
 * The right-hand column: one section at a time, picked with the icons on its right edge; which sections there are
 * depends on your role. Dice can be pinned, and then stays in view below the section shown, so nobody misses a roll.
 */
@Component({
  selector: 'app-side-panel',
  imports: [
    ToolsMenu,
    MapRulesPanel,
    MapTurnsPanel,
    PlacementAreasPanel,
    MapBackgroundPanel,
    MapPanel,
    MapFilesPanel,
    ExploringPanel,
    PartiesPanel,
    TravelTimesPanel,
    EncountersPanel,
    SiteList,
    ObjectPanel,
    AddTokenPanel,
    SelectedTokenPanel,
    DicePanel,
    SectionStrip,
    TokenList,
    Icon,
    NgTemplateOutlet,
    PinButton,
  ],
  template: `
    @if (board(); as b) {
      @if (dock.open()) {
        <div class="column">
          @if (dock.shown(); as section) {
            <div class="content" role="region" [attr.aria-label]="labelOf(section)">
              <div class="head">
                <h2 class="title">{{ labelOf(section) }}</h2>
                @if (section === 'Dice') {
                  <button
                    type="button"
                    class="icon past-sessions"
                    aria-label="Past sessions"
                    title="Past sessions: their rolls, fights and recaps"
                    (click)="pastSessionsRequested.emit()"
                  >
                    <app-icon name="past-sessions" [size]="16" />
                  </button>
                  <app-pin-button
                    section="Dice"
                    place="below"
                    [pinned]="dock.pinned()"
                    (pinnedChange)="dock.setPinned($event)"
                  />
                }
              </div>
              @switch (section) {
                @case ('Dice') {
                  <ng-container *ngTemplateOutlet="dice" />
                }
                @case ('Map') {
                  <!-- The picture first, as a new map needs it first; then fog and light, which a GM changes
                       during play; then what is set once a map, each folded under how it stands. -->
                  @if (!map()?.travel) {
                    <app-map-background-panel [map]="map()" />
                    @if (map(); as m) {
                      <app-map-rules-panel [map]="m" [pcsWithoutVision]="pcsWithoutVision()" />
                    }
                    <app-map-panel [map]="map()" />
                    @if (map(); as m) {
                      <app-map-turns-panel [map]="m" />
                      <app-placement-areas-panel [map]="m" />
                    }
                  } @else {
                    <app-exploring-panel />
                    <app-travel-times-panel />
                    <app-encounters-panel />
                  }
                  @if (map(); as m) {
                    <app-map-files-panel [map]="m" />
                  }
                }
                @case ('Sites') {
                  <app-site-list />
                }
                @case ('Objects') {
                  <app-object-panel
                    [objects]="objectsListed()"
                    [selected]="selectedObject()"
                    [readOnly]="!isGm()"
                    [editingId]="editingId()"
                    [(adding)]="addingObject"
                    (editRequested)="edit($event.id, () => actions.selectObject($event.id))"
                    (done)="editingId.set(null)"
                  />
                }
                @case ('Tokens') {
                  @if (map()?.travel) {
                    <app-parties-panel />
                  } @else {
                    <div class="tokens fill">
                      <app-token-list
                        [tokens]="map()?.tokens ?? []"
                        [previewing]="previewing()"
                        [fill]="true"
                        [selectedId]="selectedToken()?.id ?? null"
                        [participants]="b.participants"
                        [selfId]="me()?.participantId ?? null"
                        [isGm]="isGm()"
                        [fogEnabled]="map()?.fogEnabled ?? false"
                        [defaultVision]="map()?.defaultVisionRadius ?? defaultVision"
                        [turnsEnabled]="map()?.turnsEnabled ?? false"
                        [turn]="map()?.turn ?? 1"
                        [combat]="map()?.combat ?? null"
                        [combatLog]="map()?.combatLog ?? []"
                        [initiative]="b.settings.initiative ?? null"
                        [statesEnabled]="map()?.statesEnabled ?? false"
                        [campaignStates]="b.states"
                        [campaignStats]="b.stats"
                        [sheets]="hasSheet() ? sheets() : []"
                        [trackExperience]="b.trackExperience ?? false"
                        [resources]="b.resources ?? []"
                        [rests]="b.rests ?? []"
                        [time]="b.settings.time ?? null"
                        [dark]="map()?.dark ?? false"
                        [mapId]="map()?.id ?? null"
                        [showStateTurns]="showStateTurns()"
                        [woundsShown]="b.hitPoints.enabled"
                        [newTypes]="newTypes()"
                        [offerCopy]="isGm()"
                        [canCopy]="importable().length > 0"
                        [activeMode]="newTokenStart()?.mode ?? null"
                        [canRemove]="canRemove()"
                        [editingId]="editingId()"
                        (editRequested)="edit($event.id, () => actions.pickToken($event))"
                        (newToken)="startNewToken($event)"
                        (importFile)="startImport($event)"
                      />
                      @if (selectedToken(); as selected) {
                        <app-selected-token-panel
                          [token]="selected"
                          [players]="players()"
                          [isGm]="isGm()"
                          [editing]="editingId() === selected.id && canEditSelected()"
                          [canEdit]="canEditSelected()"
                          [paused]="!isGm() && !!b.settings.playersFrozen"
                          [showDescription]="true"
                          (editRequested)="editingId.set(selected.id)"
                          (done)="editingId.set(null)"
                          [dark]="map()?.dark ?? false"
                          [fogEnabled]="map()?.fogEnabled ?? false"
                          [defaultVision]="map()?.defaultVisionRadius ?? defaultVision"
                          [time]="b.settings.time ?? null"
                        />
                        @if (canSeeSheet() && hasSheet()) {
                          <button
                            type="button"
                            class="small sheet-button"
                            title="Show its sheet in the Sheet panel on the left: stats, skills, hit points, gear and weapons"
                            (click)="actions.showSheet()"
                          >
                            <app-icon name="sheet" [size]="14" /> Sheet
                          </button>
                        }
                      } @else if (newTypes().length && newTokenStart()) {
                        <app-add-token-panel
                          [isGm]="isGm()"
                          [players]="players()"
                          [importable]="importable()"
                          [start]="newTokenStart()"
                          (canceled)="newTokenStart.set(null)"
                        />
                      }
                    </div>
                  }
                }
              }
            </div>
          }
          @if (dock.pinned()) {
            <div class="content dock" [class.folded]="formOpen()" role="region" aria-label="Dice">
              <div class="head">
                <h2 class="title">Dice</h2>
                <button
                  type="button"
                  class="icon past-sessions"
                  aria-label="Past sessions"
                  title="Past sessions: their rolls, fights and recaps"
                  (click)="pastSessionsRequested.emit()"
                >
                  <app-icon name="past-sessions" [size]="16" />
                </button>
                <app-pin-button
                  section="Dice"
                  place="below"
                  [pinned]="dock.pinned()"
                  (pinnedChange)="dock.setPinned($event)"
                />
              </div>
              <ng-container
                *ngTemplateOutlet="dice; context: { compact: !!dock.shown(), folded: formOpen() }"
              />
            </div>
          }
          <!-- The page's resize handle, on the column's inner edge. -->
          <ng-content select="app-panel-resizer" />
        </div>
      }
      <app-section-strip
        side="right"
        label="Side panel sections"
        [sections]="strip()"
        [active]="dock.shown()"
        [pinned]="dock.pinned() ? 'Dice' : null"
        [reorderable]="true"
        (picked)="pick($event)"
        (moved)="dock.move($event.id, $event.target, $event.after)"
      >
        <app-tools-menu side="right" />
      </app-section-strip>
    }

    <ng-template #dice let-compact="compact" let-folded="folded">
      <app-dice-panel
        [travelMap]="!!map()?.travel"
        [compact]="!!compact"
        [folded]="!!folded"
        [rolls]="rolls()"
        [liveRolls]="liveRolls()"
        [selfId]="me()?.participantId ?? null"
        [isGm]="isGm()"
        (pastSessions)="pastSessionsRequested.emit()"
      />
    </ng-template>
  `,
  styles: [
    FLYOUT_PANEL_STYLES,
    `
      .column {
        right: 100%;
        width: var(--side-panel-width, 260px);
        /* Cast to the left only, over the board it lies on. */
        box-shadow: -6px 0 18px #0009;
      }
      /*
     * Pinned Dice: as tall as its rolls and controls, up to a modest share of the column under the section shown (then
     * its log scrolls), so the section above keeps the room that the rolls do not use; all of it when no section is
     * shown.
     */
      .dock {
        max-height: clamp(14rem, 35%, 20rem);
        border-top: 1px solid var(--border);
      }
      /* Folded under a form being filled in: as tall as the dice field and buttons. */
      .dock.folded {
        max-height: none;
      }
      .dock:only-of-type {
        max-height: none;
        border-top: none;
      }
      .head {
        gap: var(--space-sm);
      }
      /* Quiet beside the pin, as the pin is: the way to the past sessions, used now and then. */
      .past-sessions {
        margin-left: auto;
        border-color: transparent;
        background: none;
        color: var(--muted);
      }
      .past-sessions:hover {
        background: var(--tint-hover);
        color: var(--text);
      }
      .tokens {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
      }
      .tokens.fill {
        min-height: 0;
      }
      .sheet-button {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs);
        align-self: flex-start;
      }
    `,
  ],
  host: {
    '[class.collapsed]': '!dock.open()',
  },
})
export class SidePanel {
  /**
   * The campaign's people, settings, states and rules: the board without its maps, so moves on maps not shown do not
   * draw the panel again. The shown map comes as {@link map}. Not required: the page reads the dock (which depends on
   * it) before the inputs are set.
   */
  readonly board = input<Campaign | null>(null);
  /** The map being shown; per map options (fog, background) apply to it. Not required, as {@link board}. */
  readonly map = input<MapState | null>(null);
  /** Not required: the page reads the dock (which depends on it) before the inputs are set. */
  readonly me = input<SessionInfo | null>(null);
  readonly selectedToken = input.required<Token | null>();
  /** Tokens on other maps that can be copied onto the shown one (GM only). */
  readonly importable = input<readonly ImportableToken[]>([]);
  /** The sheets the viewer may see, for the stat/skill search in the PC/NPC list. */
  readonly sheets = input<readonly CharacterSheet[]>([]);
  /** The campaign's recent rolls the viewer may see, oldest first. */
  readonly rolls = input<readonly Roll[]>([]);
  /** The ids of the rolls that arrived as they were made, for the dice log to animate. */
  readonly liveRolls = input<readonly string[]>([]);
  /** The GM looking at the board as the players see it (Player view). */
  readonly previewing = input(false);
  /** Asks for Past sessions: from the button beside the Dice heading's pin, or the link above a full dice log. */
  readonly pastSessionsRequested = output<void>();
  /** The shown map's PCs whose vision is off. */
  protected readonly pcsWithoutVision = computed(() =>
    (this.map()?.tokens ?? []).filter((t) => t.type === 'PC' && t.visionRadius === 0),
  );
  /** The selected object, described (and for the GM edited) in the Objects section. */
  readonly selectedObject = input<MapObject | null>(null);

  /**
   * What the panels in the sections do; they call it themselves. This panel selects what its edit buttons open and
   * clears the selection for a new token, and shows a PC/NPC's sheet in the tools panel.
   */
  protected readonly actions = inject(BoardActions);
  private readonly settings = inject(SettingsService);
  protected readonly defaultVision = DEFAULT_VISION_RADIUS;

  protected readonly isGm = computed(() => this.me()?.role === 'GM');
  protected readonly showStateTurns = computed(
    () => this.isGm() || !(this.map()?.stateTurnsGmOnly ?? true),
  );

  /** The map's objects in the list: a player's without the stairs that show nothing of themselves. */
  protected readonly objectsListed = computed(() => {
    const objects = this.map()?.objects ?? [];
    return this.isGm() ? objects : objects.filter((o) => !isOnlyStairs(o));
  });

  /**
   * Which section is shown, Dice pinned at the bottom or not, the order of the icons, and whether the panel is put
   * away. The sections are those the viewer has: Map for the GM only. The page reads it to keep one panel
   * open on a narrow screen, and hides and unhides it.
   */
  readonly dock = new SectionDock<SideSection>({
    names: SECTION_NAMES,
    available: () =>
      sideSectionsFor(
        this.isGm(),
        hasTool(this.board()?.settings, 'OBJECTS'),
        this.objectsListed().length,
        !!this.map()?.travel,
      ),
    fallback: 'Tokens',
    pinnable: 'Dice',
    keys: {
      section: 'rrpg.sidePanelSection',
      order: 'rrpg.sidePanelOrder',
      pinned: 'rrpg.dicePinned',
    },
  });
  protected readonly strip = computed(() =>
    this.dock.sections().map((name) => {
      const unseen = name === 'Dice' ? this.unseenRolls() : 0;
      const section = { ...SIDE_SECTIONS[name], label: this.labelOf(name) };
      return unseen ? { ...section, badge: unseen } : section;
    }),
  );

  /**
   * The ids of the rolls the viewer has seen: those there were when the board arrived, and all of them each time the
   * Dice section shows; null while there is no board.
   */
  private readonly seenRolls = signal<ReadonlySet<string> | null>(null);
  /** The rolls by others since the Dice section was last shown, counted on its icon so no roll goes unnoticed. */
  protected readonly unseenRolls = computed(() => {
    const seen = this.seenRolls();
    const self = this.me()?.participantId;
    return seen
      ? this.rolls().filter((r) => !seen.has(r.id) && r.participantId !== self).length
      : 0;
  });

  private readonly dicePanel = viewChild(DicePanel);

  protected labelOf(name: SideSection): string {
    return name === 'Tokens' && this.map()?.travel ? 'Parties' : SIDE_SECTIONS[name].label;
  }

  /**
   * Shows the section of the clicked icon; clicking the shown one hides the panel. Pinned Dice's icon leaves Dice
   * alone in the panel, and when it was in view already puts the cursor in its field, ready to roll.
   */
  protected pick(id: string): void {
    const focusDice = id === 'Dice' && this.dock.pinned() && this.dock.open();
    this.dock.pick(id);
    if (focusDice) {
      this.dicePanel()?.focusField();
    }
  }

  /** What is selected on the board brings up its section, as the Misc setting says. */
  private follow(section: SideSection): void {
    const mode = this.settings.selectionFollow();
    // Pinned Dice keeps the panel open, so "if open" brings up the section above it.
    if (mode === 'never' || (mode === 'ifOpen' && !this.dock.open())) {
      return;
    }
    if (this.dock.shown() !== section) {
      this.dock.show(section);
    }
  }

  /** The token types the viewer may add: both for the GM, PC for a player when the GM allows it. */
  protected readonly newTypes = computed<readonly TokenType[]>(() => {
    if (this.isGm()) {
      return ['PC', 'NPC'];
    }
    return playersMayAdd(this.board()?.settings) ? ['PC'] : [];
  });

  /** The choice made with the New PC, New NPC or Copy from map button; the token form is only shown while set. */
  protected readonly newTokenStart = signal<NewTokenStart | null>(null);

  /** The token or object whose editor is open, from its edit button; selecting something else closes it. */
  protected readonly editingId = signal<string | null>(null);
  /** The Objects section's form for a new object is open. */
  protected readonly addingObject = signal(false);

  /**
   * A form is open in the section shown: a new PC/NPC or object, or the editor of one. A pinned Dice below folds to its
   * dice field and buttons meanwhile, so the form has the room.
   */
  protected readonly formOpen = computed(() => {
    switch (this.dock.shown()) {
      case 'Tokens': {
        const selected = this.selectedToken();
        return selected
          ? this.editingId() === selected.id && this.canEditSelected()
          : this.newTypes().length > 0 && !!this.newTokenStart();
      }
      case 'Objects':
        return (
          this.addingObject() ||
          (this.editingId() !== null && this.editingId() === this.selectedObject()?.id)
        );
      default:
        return false;
    }
  });

  private readonly selectedTokenId = computed(() => this.selectedToken()?.id ?? null);
  private readonly selectedObjectId = computed(() => this.selectedObject()?.id ?? null);

  constructor() {
    effect(() => {
      const rolls = this.rolls();
      const loaded = !!this.board();
      const diceShown = this.dock.shown() === 'Dice' || this.dock.pinned();
      untracked(() => {
        if (!loaded) {
          this.seenRolls.set(null); // entering again (another role, say) brings the log anew, all of it seen
        } else if (diceShown || this.seenRolls() === null) {
          this.seenRolls.set(new Set(rolls.map((r) => r.id)));
        }
      });
    });
    const pending = inject(PendingNewOnMap);
    effect(() => {
      if (pending.hasSheet()) {
        untracked(() => {
          this.dock.show('Tokens');
          this.startImport(pending.takeSheet()!);
        });
      } else if (pending.hasObject()) {
        untracked(() => this.dock.show('Objects')); // the panel there takes it
      }
    });
    // The object form closes with its section, as it did when the section's panel was made anew.
    effect(() => {
      if (this.dock.shown() !== 'Objects') {
        untracked(() => this.addingObject.set(false));
      }
    });
    // Selecting a token closes the token form, so clearing the selection later does not bring it back.
    effect(() => {
      if (this.selectedToken()) {
        untracked(() => this.newTokenStart.set(null));
      }
    });
    effect(() => {
      if (this.selectedTokenId()) {
        untracked(() => this.follow('Tokens'));
      }
    });
    effect(() => {
      if (this.selectedObjectId()) {
        untracked(() => this.follow('Objects'));
      }
    });
    effect(() => {
      const selected = [this.selectedToken()?.id, this.selectedObject()?.id];
      untracked(() => {
        const editing = this.editingId();
        if (editing && !selected.includes(editing)) {
          this.editingId.set(null);
        }
      });
    });
  }

  /** Selects the token or object and opens its editor; pressing the edit button again closes the editor. */
  protected edit(id: string, select: () => void): void {
    if (this.editingId() === id) {
      this.editingId.set(null);
      return;
    }
    this.editingId.set(id);
    select();
  }

  /** Shows a section, as when its icon is picked; for the getting-started card's buttons. */
  showSection(section: 'Map' | 'Tokens'): void {
    this.dock.show(section);
  }

  private readonly injector = inject(Injector);
  private readonly background = viewChild(MapBackgroundPanel);

  /** Shows the Map section with its Background group unfolded, in view and focused (Getting started's step 1). */
  showBackground(): void {
    this.dock.show('Map');
    afterNextRender(() => this.background()?.reveal(), { injector: this.injector });
  }

  private readonly rules = viewChild(MapRulesPanel);

  /** Shows the Map section with its Fog of war switch in view and focused (Getting started's Walls and fog of war). */
  showFog(): void {
    this.dock.show('Map');
    afterNextRender(() => this.rules()?.revealFog(), { injector: this.injector });
  }

  /** Shows the PCs/NPCs section with the new PC form open, as + PC does; for {@code owner}, when given. */
  newPc(owner?: string): void {
    this.dock.show('Tokens');
    this.actions.pickToken(null);
    this.newTokenStart.set(owner ? { mode: 'PC', owner } : { mode: 'PC' });
  }

  /** Shows the PCs/NPCs section with the new NPC form open, as + NPC does, but never closing it when already open. */
  newNpc(): void {
    this.dock.show('Tokens');
    this.actions.pickToken(null);
    this.newTokenStart.set({ mode: 'NPC' });
  }

  /** Opens the token form for the pressed button, or closes it when that button was already pressed. */
  protected startNewToken(mode: NewTokenMode): void {
    if (this.newTokenStart()?.mode === mode) {
      this.newTokenStart.set(null);
      return;
    }
    this.actions.pickToken(null);
    this.newTokenStart.set({ mode });
  }

  /** The Import button: opens the token form with the type, name and sheet from a sheet file. */
  protected startImport(file: File): void {
    this.actions.pickToken(null);
    this.newTokenStart.set({ mode: 'IMPORT', file });
  }
  protected readonly players = computed(() =>
    (this.board()?.participants ?? []).filter((p) => p.role === 'PLAYER'),
  );

  /** The GM sees every sheet; a player those of the PCs they control. */
  /** Whether the campaign has sheets (the Sheet tool): without, no Sheet button and no rolls from the list. */
  protected readonly hasSheet = computed(() => hasTool(this.board()?.settings, 'SHEET'));
  protected readonly canSeeSheet = computed(() => {
    const token = this.selectedToken();
    return !!token && canSeeSheet(token, this.isGm(), this.me()?.participantId);
  });

  /** The GM edits any token; a player only a token they own. */
  protected readonly canEditSelected = computed(() => {
    const token = this.selectedToken();
    if (!token) {
      return false;
    }
    return this.isGm() || token.ownerParticipantId === this.me()?.participantId;
  });

  protected readonly canRemove = computed(() => {
    const me = this.me();
    const mayAdd = playersMayAdd(this.board()?.settings);
    return (token: Token) => mayRemoveToken(token, me, mayAdd);
  });
}

/**
 * The People section moved to the top bar (the People button), and so did Rules (what players may do, see
 * PlayerRules), so a remembered 'People' or 'Rules' is no longer read back.
 */
export type SideSection = 'Map' | 'Sites' | 'Tokens' | 'Objects' | 'Dice';

/**
 * The side panel's sections a viewer has: Map for the GM only; Objects for the GM while the campaign has the tool, for
 * a player while the map shown has objects (whether the GM has the tool on or not); PCs/NPCs and Dice always. A travel
 * map has Sites in place of Objects, and its parties in the place of PCs/NPCs.
 */
export function sideSectionsFor(
  isGm: boolean,
  hasObjects: boolean,
  objectsOnMap: number,
  travel = false,
): SideSection[] {
  if (travel) {
    return isGm ? ['Map', 'Sites', 'Tokens', 'Dice'] : ['Sites', 'Tokens', 'Dice'];
  }
  const objects = isGm ? hasObjects : objectsOnMap > 0;
  return [
    ...(isGm ? (['Map'] as const) : []),
    'Tokens',
    ...(objects ? (['Objects'] as const) : []),
    'Dice',
  ];
}
const SECTION_NAMES: readonly SideSection[] = ['Map', 'Sites', 'Tokens', 'Objects', 'Dice'];

/** The right strip's sections, with the icons that stand for them. */
export const SIDE_SECTIONS: Record<SideSection, StripSection<SideSection>> = {
  Map: { id: 'Map', label: 'Map', icon: 'map' },
  Sites: { id: 'Sites', label: 'Sites', icon: 'flag' },
  Tokens: { id: 'Tokens', label: 'PCs/NPCs', icon: 'pc' },
  Objects: { id: 'Objects', label: 'Objects', icon: 'objects' },
  Dice: { id: 'Dice', label: 'Dice', icon: 'dice' },
};
