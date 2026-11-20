import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Campaign } from '../../core/board-state';
import { PendingSheetImport } from '../../core/pending-sheet-import';
import { SettingsService } from '../../core/settings.service';
import {
  BoardGrowth,
  CharacterSheet,
  DEFAULT_VISION_RADIUS,
  ImageInfo,
  ImageUrlBuilder,
  ImportableToken,
  MapObject,
  Roll,
  MapState,
  NewToken,
  Participant,
  SessionInfo,
  SessionSettings,
  Token,
  NewTokenMode,
  TokenType,
  UpdateObjectCommand,
} from '../../core/models';
import { Bounds } from '../board-growth';
import { AddTokenPanel, NewTokenStart } from './add-token-panel';
import { Icon } from '../../ui/icon';
import { DicePanel, RollRequest } from './dice-panel';
import { canSeeSheet } from './character-sheet-panel';
import { MapPanel } from './map-panel';
import { NewObject, ObjectPanel, ObjectPictureFile } from './object-panel';
import { PeoplePanel } from './people-panel';
import { MapRulesPanel } from './map-rules-panel';
import { RulesPanel } from './rules-panel';
import {
  inSavedOrder,
  loadSection,
  loadSectionOrder,
  saveSection,
  saveSectionOrder,
  SectionStrip,
  StripSection,
  withSectionMoved,
  withSectionNudged,
} from './section-strip';
import { SelectedTokenPanel } from './selected-token-panel';
import { TokenList } from './token-list';

/**
 * The right-hand column: one section at a time, picked with the icons on its right edge; which sections there are
 * depends on your role. Dice can be pinned, and then stays in view below the section shown, so nobody misses a roll.
 */
@Component({
  selector: 'app-side-panel',
  imports: [
    PeoplePanel,
    RulesPanel,
    MapRulesPanel,
    MapPanel,
    ObjectPanel,
    AddTokenPanel,
    SelectedTokenPanel,
    DicePanel,
    SectionStrip,
    TokenList,
    Icon,
    NgTemplateOutlet,
  ],
  template: `
    @if (board(); as b) {
      @if (open()) {
        <div class="column">
          @if (shown(); as section) {
            <div class="content" role="region" [attr.aria-label]="labelOf(section)">
              <div class="head">
                <h2 class="title">{{ labelOf(section) }}</h2>
                @if (section === 'Dice') {
                  <ng-container *ngTemplateOutlet="pinButton" />
                }
              </div>
              @switch (section) {
                @case ('Dice') {
                  <ng-container *ngTemplateOutlet="dice" />
                }
                @case ('People') {
                  <app-people-panel
                    [participants]="b.participants"
                    [selfId]="me()?.participantId ?? null"
                    [isGm]="isGm()"
                    [rejoinLink]="rejoinLink()"
                    (remove)="removeParticipant.emit($event)"
                  />
                }
                @case ('Rules') {
                  <app-rules-panel
                    [settings]="b.settings"
                    (settingsChange)="settingsChange.emit($event)"
                  />
                }
                @case ('Map') {
                  <app-map-panel
                    [map]="map()"
                    [loadBackgrounds]="loadBackgrounds()"
                    [imageUrl]="imageUrl()"
                    [contentBounds]="contentBounds()"
                    [pictureSize]="pictureSize()"
                    (mapChosen)="mapChosen.emit($event)"
                    (backgroundChosen)="backgroundChosen.emit($event)"
                    (backgroundCleared)="backgroundCleared.emit()"
                    (backgroundColorChange)="backgroundColorChange.emit($event)"
                    (grow)="mapGrow.emit($event)"
                    (gridChange)="gridChange.emit($event)"
                    (gridColorChange)="gridColorChange.emit($event)"
                    (gridOpacityChange)="gridOpacityChange.emit($event)"
                    (imageScaleChange)="imageScaleChange.emit($event)"
                    (imageOffsetChange)="imageOffsetChange.emit($event)"
                  />
                  <!-- The shown map's own options, after its picture, size and grid. -->
                  @if (map(); as m) {
                    <app-map-rules-panel
                      [map]="m"
                      (fogSettingsChange)="fogSettingsChange.emit($event)"
                      (defaultVisionChange)="defaultVisionChange.emit($event)"
                      (turnsEnabledChange)="turnsEnabledChange.emit($event)"
                      (statesEnabledChange)="statesEnabledChange.emit($event)"
                      (stateTurnsGmOnlyChange)="stateTurnsGmOnlyChange.emit($event)"
                      [pcsWithoutVision]="pcsWithoutVision()"
                      (activateVision)="activateVision.emit($event)"
                      (resetExploration)="resetExploration.emit()"
                    />
                  }
                }
                @case ('Objects') {
                  <app-object-panel
                    [objects]="map()?.objects ?? []"
                    [selected]="selectedObject()"
                    [readOnly]="!isGm()"
                    [editingId]="editingId()"
                    [loadObjectImages]="loadObjectImages()"
                    [imageUrl]="imageUrl()"
                    (picked)="objectPicked.emit($event)"
                    (editRequested)="edit($event.id, () => objectPicked.emit($event.id))"
                    (done)="editingId.set(null)"
                    (centered)="objectCentered.emit($event)"
                    (removed)="objectRemoved.emit($event)"
                    (added)="objectAdded.emit($event)"
                    (imported)="objectsImported.emit($event)"
                    (changed)="objectChanged.emit($event)"
                    (rotated)="objectRotated.emit($event)"
                    (pictureChosen)="objectPictureChosen.emit($event)"
                    (reordered)="objectsReordered.emit($event)"
                    (duplicated)="objectDuplicated.emit($event)"
                  />
                }
                @case ('Tokens') {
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
                      [statesEnabled]="map()?.statesEnabled ?? false"
                      [campaignStates]="b.states"
                      [campaignStats]="b.stats"
                      [sheets]="sheets()"
                      [trackExperience]="b.trackExperience ?? false"
                      (sheetsWanted)="sheetsWanted.emit($event)"
                      (experienceAdded)="experienceAdded.emit($event)"
                      [showStateTurns]="showStateTurns()"
                      [woundsShown]="b.hitPoints.enabled"
                      [newTypes]="newTypes()"
                      [offerCopy]="isGm()"
                      [canCopy]="importable().length > 0"
                      [activeMode]="newTokenStart()?.mode ?? null"
                      [imageUrl]="imageUrl()"
                      [canRemove]="canRemove()"
                      [editingId]="editingId()"
                      (picked)="tokenPicked.emit($event)"
                      (editRequested)="edit($event.id, () => tokenPicked.emit($event))"
                      (centered)="tokenCentered.emit($event)"
                      (revealChange)="tokenRevealChange.emit($event)"
                      (visionChange)="visionChange.emit($event)"
                      (actedChange)="actedChange.emit($event)"
                      (nextTurn)="nextTurn.emit()"
                      (turnChange)="turnChange.emit($event)"
                      (removed)="tokenRemoved.emit($event.id)"
                      (newToken)="startNewToken($event)"
                      (importFile)="startImport($event)"
                    />
                    @if (selectedToken(); as selected) {
                      <app-selected-token-panel
                        [token]="selected"
                        [players]="players()"
                        [isGm]="isGm()"
                        [editing]="editingId() === selected.id && canEditSelected()"
                        [showDescription]="true"
                        (done)="editingId.set(null)"
                        [fogEnabled]="map()?.fogEnabled ?? false"
                        [defaultVision]="map()?.defaultVisionRadius ?? defaultVision"
                        (ownerChange)="ownerChange.emit($event)"
                        (visionChange)="visionChange.emit($event)"
                        [loadTokenImages]="loadTokenImages()"
                        [imageUrl]="imageUrl()"
                        (colorChange)="tokenColorChange.emit($event)"
                        (edited)="tokenEdited.emit($event)"
                        (pictureChosen)="tokenPictureChosen.emit($event)"
                        (pictureImageChosen)="tokenPictureImageChosen.emit($event)"
                        (pictureCleared)="tokenPictureCleared.emit($event)"
                      />
                      @if (canSeeSheet()) {
                        <button
                          type="button"
                          class="small sheet-button"
                          title="Show its sheet in the Sheet panel on the left: stats, skills, hit points, gear and weapons"
                          (click)="sheetRequested.emit()"
                        >
                          <app-icon name="sheet" [size]="14" /> Sheet
                        </button>
                      }
                    } @else if (newTypes().length && newTokenStart()) {
                      <app-add-token-panel
                        [isGm]="isGm()"
                        [players]="players()"
                        [importable]="importable()"
                        [loadTokenImages]="loadTokenImages()"
                        [imageUrl]="imageUrl()"
                        [start]="newTokenStart()"
                        (tokenAdded)="tokenAdded.emit($event)"
                        (tokensImported)="tokensImported.emit($event)"
                        (cancelled)="newTokenStart.set(null)"
                      />
                    }
                  </div>
                }
              }
            </div>
          }
          @if (dicePinned()) {
            <div class="content dock" role="region" aria-label="Dice">
              <div class="head">
                <h2 class="title">Dice</h2>
                <ng-container *ngTemplateOutlet="pinButton" />
              </div>
              <ng-container *ngTemplateOutlet="dice; context: { compact: !!shown() }" />
            </div>
          }
        </div>
      }
      <app-section-strip
        side="right"
        label="Side panel sections"
        [sections]="strip()"
        [active]="shown()"
        [pinned]="dicePinned() ? 'Dice' : null"
        [reorderable]="true"
        (picked)="pick($event)"
        (moved)="moveSection($event.id, $event.target, $event.after)"
        (nudged)="nudgeSection($event.id, $event.delta)"
      />
    }

    <ng-template #dice let-compact="compact">
      <app-dice-panel
        [compact]="!!compact"
        [rolls]="rolls()"
        [selfId]="me()?.participantId ?? null"
        [isGm]="isGm()"
        (rolled)="rolled.emit($event)"
      />
    </ng-template>

    <!-- Pins Dice below the other sections, or takes it back among them. -->
    <ng-template #pinButton>
      <button
        type="button"
        class="small pin"
        [class.active]="dicePinned()"
        [attr.aria-pressed]="dicePinned()"
        aria-label="Keep Dice in view"
        [title]="
          dicePinned()
            ? 'Unpin: Dice becomes a section like the others again'
            : 'Pin: keep Dice in view below whichever section is shown'
        "
        (click)="setDicePinned(!dicePinned())"
      >
        <app-icon name="pin" [size]="14" /> {{ dicePinned() ? 'Unpin' : 'Pin' }}
      </button>
    </ng-template>
  `,
  styles: `
    :host {
      display: flex;
      flex-shrink: 0;
      min-height: 0;
      background: var(--panel);
    }
    .column {
      display: flex;
      flex-direction: column;
      width: var(--side-panel-width, 260px);
      min-height: 0;
    }
    /* On a narrow screen the panel lies over the board instead of narrowing it; its icon hides it again. */
    @media (max-width: 900px) {
      :host {
        position: relative;
      }
      .column {
        position: absolute;
        top: 0;
        bottom: 0;
        right: 100%;
        z-index: var(--z-flyout);
        max-width: calc(100vw - 7rem);
        background: var(--panel);
        /* Cast to the left only, over the board it lies on. */
        box-shadow: -6px 0 18px #0009;
      }
    }
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      flex: 1 1 auto;
      min-height: 0;
      padding: var(--space-md);
      overflow-y: auto;
    }
    /*
     * Pinned Dice: a modest share of the column under the section shown (its log gives way first), so the forms above
     * keep most of the room; all of it when no section is shown.
     */
    .dock {
      flex: 0 0 auto;
      height: clamp(14rem, 35%, 20rem);
      border-top: 1px solid var(--border);
    }
    .dock:only-child {
      flex: 1 1 auto;
      height: auto;
      border-top: none;
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-sm);
    }
    .title {
      margin: 0;
      font-size: var(--text-md);
    }
    .pin {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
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
  host: {
    '[class.collapsed]': '!open()',
  },
})
export class SidePanel {
  /**
   * The campaign's people, settings, states and rules: the board without its maps, so moves on maps not shown do not
   * draw the panel again. The shown map comes as {@link map}.
   */
  readonly board = input.required<Campaign | null>();
  /** The map being shown; per map options (fog, background) apply to it. */
  readonly map = input.required<MapState | null>();
  readonly me = input.required<SessionInfo | null>();
  /** Creates a personal rejoin link for a participant (the viewer's own, or a guest player's for the GM). */
  readonly rejoinLink = input<((participant: Participant) => Promise<string>) | null>(null);
  readonly selectedToken = input.required<Token | null>();
  /** Tokens on other maps that can be copied onto the shown one (GM only). */
  readonly importable = input<readonly ImportableToken[]>([]);
  /** Loads the campaign's background images on demand, for the map background search. */
  readonly loadBackgrounds = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  /** Loads the campaign's token images on demand, for the token picture search. */
  readonly loadTokenImages = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  /** Builds the URL for an image's bytes, for the image search thumbnails. */
  readonly imageUrl = input<ImageUrlBuilder>(() => '');
  /** The area covered by everything on the shown map, for Fit to content. */
  readonly contentBounds = input<() => Bounds | null>(() => null);
  /** The shown map's background picture size in pixels, for fitting the picture to the grid. */
  readonly pictureSize = input<() => { width: number; height: number } | null>(() => null);
  /** The sheets the viewer may see, for the stat/skill search in the PC/NPC list. */
  readonly sheets = input<readonly CharacterSheet[]>([]);
  /** The campaign's recent rolls the viewer may see, oldest first. */
  readonly rolls = input<readonly Roll[]>([]);
  /** Dice to roll, from the Dice section. */
  readonly rolled = output<RollRequest>();
  /** The Sheet button: show the selected PC/NPC's sheet in the tools panel, its one home. */
  readonly sheetRequested = output<void>();
  /** The stat/skill search needs the sheets of these tokens. */
  readonly sheetsWanted = output<string[]>();
  /** A + or - by the skill selected in the PC/NPC list. */
  readonly experienceAdded = output<{ tokenId: string; skill: string; add: number }>();

  readonly settingsChange = output<SessionSettings>();
  readonly fogSettingsChange = output<{ fogEnabled: boolean; autoRecalculateFog: boolean }>();
  readonly defaultVisionChange = output<number>();
  readonly turnsEnabledChange = output<boolean>();
  readonly statesEnabledChange = output<boolean>();
  readonly stateTurnsGmOnlyChange = output<boolean>();
  /** The GM looking at the board as the players see it (Player view). */
  readonly previewing = input(false);
  /** Activate the vision of these PCs (the map's default), from the Map section's fog box. */
  readonly activateVision = output<string[]>();
  /** Forget what the players have explored on the shown map, asked first in the Map section's fog box. */
  readonly resetExploration = output<void>();
  /** The shown map's PCs whose vision is off. */
  protected readonly pcsWithoutVision = computed(() =>
    (this.map()?.tokens ?? []).filter((t) => t.type === 'PC' && t.visionRadius === 0),
  );
  readonly actedChange = output<{ tokenId: string; acted: boolean }>();
  readonly nextTurn = output<void>();
  readonly turnChange = output<number>();
  readonly visionChange = output<{ tokenId: string; visionRadius: number }>();
  readonly mapChosen = output<File>();
  /** An existing background image chosen from the search, to reuse as the shown map's background. */
  readonly backgroundChosen = output<string>();
  /** Removes the shown map's background picture. */
  readonly backgroundCleared = output<void>();
  readonly gridChange = output<boolean>();
  readonly gridColorChange = output<string>();
  readonly backgroundColorChange = output<string>();
  readonly gridOpacityChange = output<number>();
  readonly imageScaleChange = output<number>();
  readonly imageOffsetChange = output<{ x: number; y: number }>();
  readonly mapGrow = output<BoardGrowth>();
  readonly tokenAdded = output<NewToken>();
  readonly tokensImported = output<string[]>();
  readonly ownerChange = output<{ tokenId: string; ownerParticipantId: string | null }>();
  readonly tokenColorChange = output<{ tokenId: string; color: string }>();
  readonly tokenEdited = output<{ tokenId: string; label: string }>();
  readonly tokenPictureChosen = output<{ tokenId: string; file: File }>();
  readonly tokenPictureImageChosen = output<{ tokenId: string; imageId: string }>();
  readonly tokenPictureCleared = output<string>();
  readonly tokenRemoved = output<string>();
  /** A token picked in the list, to select; null to clear the selection for a new token. */
  readonly tokenPicked = output<Token | null>();
  /** A token to center the map view on. */
  readonly tokenCentered = output<Token>();
  readonly tokenRevealChange = output<{ tokenId: string; revealed: boolean }>();
  /** The selected object, described (and for the GM edited) in the Objects section. */
  readonly selectedObject = input<MapObject | null>(null);
  /** Loads the campaign's object images on demand, for the object picture search. */
  readonly loadObjectImages = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  readonly objectPicked = output<string | null>();
  readonly objectCentered = output<MapObject>();
  readonly objectRemoved = output<MapObject[]>();
  readonly objectAdded = output<NewObject>();
  /** A zip from the object generator page, to import onto the map. */
  readonly objectsImported = output<File>();
  readonly objectChanged = output<UpdateObjectCommand>();
  readonly objectRotated = output<{ objectId: string; rotation: number }>();
  readonly objectPictureChosen = output<ObjectPictureFile>();
  readonly objectsReordered = output<string[]>();
  readonly objectDuplicated = output<string>();
  /** GM only: asks to remove a player from the game. */
  readonly removeParticipant = output<Participant>();

  private readonly settings = inject(SettingsService);
  protected readonly defaultVision = DEFAULT_VISION_RADIUS;

  protected readonly isGm = computed(() => this.me()?.role === 'GM');
  protected readonly showStateTurns = computed(
    () => this.isGm() || !(this.map()?.stateTurnsGmOnly ?? true),
  );

  /** The sections the viewer has, in the order they chose by dragging (remembered across page loads). */
  protected readonly sections = computed(() => {
    const shown: readonly SectionName[] = this.isGm()
      ? ['People', 'Rules', 'Map', 'Tokens', 'Objects', 'Dice']
      : ['People', 'Tokens', 'Objects', 'Dice'];
    return inSavedOrder(shown, this.sectionOrder());
  });
  private readonly sectionOrder = signal(loadSectionOrder(SECTION_ORDER_KEY, SECTION_NAMES));
  protected readonly strip = computed(() =>
    this.sections().map((name) => {
      const unseen = name === 'Dice' ? this.unseenRolls() : 0;
      return unseen ? { ...SIDE_SECTIONS[name], badge: unseen } : SIDE_SECTIONS[name];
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

  /** The section picked last, remembered across page loads; null while the panel is hidden. */
  private readonly picked = signal(loadSection<SectionName>(SECTION_KEY, 'Tokens'));
  /** The picked section, or PCs/NPCs when the viewer does not have the one picked (a player on the GM's browser). */
  protected readonly shown = computed<SectionName | null>(() => {
    const picked = this.picked();
    if (picked === 'Dice' && this.dicePinned()) {
      return null; // Dice shows pinned below, not twice
    }
    return picked === null ? null : this.sections().includes(picked) ? picked : 'Tokens';
  });

  /** Whether Dice stays in view below the section shown, remembered in this browser. */
  protected readonly dicePinned = signal(loadPinned());
  /** Put away by {@link hide} (pinned Dice too), until an icon is picked or a section is asked for. */
  private readonly stowed = signal(false);
  /** Whether the panel shows anything: a section, or pinned Dice. */
  readonly open = computed(() => !this.stowed() && (this.shown() !== null || this.dicePinned()));
  private readonly dicePanel = viewChild(DicePanel);

  /**
   * Pins Dice below the other sections, or takes it back among them. Pinning from the Dice section leaves Dice
   * alone in the column until another section is picked; unpinning shows Dice as the section it was.
   */
  protected setDicePinned(pinned: boolean): void {
    this.dicePinned.set(pinned);
    savePinned(pinned);
    if (pinned && this.picked() === 'Dice') {
      this.show(null);
    } else if (!pinned && this.shown() === null) {
      this.show('Dice');
    }
  }

  protected labelOf(name: SectionName): string {
    return SIDE_SECTIONS[name].label;
  }

  /** Shows the section of the clicked icon; clicking the shown one hides the panel. */
  protected pick(id: string): void {
    if (id === 'Dice' && this.dicePinned()) {
      if (this.stowed()) {
        this.stowed.set(false); // back in view
      } else {
        this.dicePanel()?.focusField(); // already in view: ready to roll
      }
      return;
    }
    this.show(this.shown() === id ? null : (id as SectionName));
  }

  private show(section: SectionName | null): void {
    this.stowed.set(false);
    this.picked.set(section);
    saveSection(SECTION_KEY, section);
  }

  /** What is selected on the board brings up its section, as the Misc setting says. */
  private follow(section: SectionName): void {
    const mode = this.settings.selectionFollow();
    // Pinned Dice keeps the panel open, so "if open" brings up the section above it.
    if (mode === 'never' || (mode === 'ifOpen' && !this.open())) {
      return;
    }
    if (this.shown() !== section) {
      this.show(section);
    }
  }

  /** Puts the dragged section before or after the one it was dropped on. */
  protected moveSection(id: string, target: string, after: boolean): void {
    this.saveOrder(withSectionMoved(this.sections(), id, target, after));
  }

  protected nudgeSection(id: string, delta: -1 | 1): void {
    this.saveOrder(withSectionNudged(this.sections(), id, delta));
  }

  private saveOrder(shown: readonly SectionName[] | null): void {
    if (shown) {
      this.sectionOrder.set(saveSectionOrder(SECTION_ORDER_KEY, shown, this.sectionOrder()));
    }
  }

  /** The token types the viewer may add: both for the GM, PC for a player when the GM allows it. */
  protected readonly newTypes = computed<readonly TokenType[]>(() => {
    if (this.isGm()) {
      return ['PC', 'NPC'];
    }
    return this.board()?.settings.playersAddTokens ? ['PC'] : [];
  });

  /** The choice made with the New PC, New NPC or Copy from map button; the token form is only shown while set. */
  protected readonly newTokenStart = signal<NewTokenStart | null>(null);

  /** The token or object whose editor is open, from its edit button; selecting something else closes it. */
  protected readonly editingId = signal<string | null>(null);
  /** The token whose sheet is being edited, from Edit sheet in its Sheet section. */

  private readonly selectedTokenId = computed(() => this.selectedToken()?.id ?? null);
  private readonly selectedObjectId = computed(() => this.selectedObject()?.id ?? null);

  constructor() {
    effect(() => this.sectionShown.emit(this.shown()));
    effect(() => this.openChanged.emit(this.open()));
    effect(() => {
      const rolls = this.rolls();
      const loaded = !!this.board();
      const diceShown = this.shown() === 'Dice' || this.dicePinned();
      untracked(() => {
        if (!loaded) {
          this.seenRolls.set(null); // entering again (another role, say) brings the log anew, all of it seen
        } else if (diceShown || this.seenRolls() === null) {
          this.seenRolls.set(new Set(rolls.map((r) => r.id)));
        }
      });
    });
    const pending = inject(PendingSheetImport).take();
    if (pending) {
      this.show('Tokens');
      this.newTokenStart.set({ mode: 'IMPORT', file: pending });
    }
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

  /** The section shown, or null while the panel is hidden, as it changes (the page closes the other panel on a phone). */
  readonly sectionShown = output<string | null>();
  /** Whether the panel shows anything ({@link open}), for the page to keep one panel open on a narrow screen. */
  readonly openChanged = output<boolean>();

  /** Hides the panel, pinned Dice too, until an icon is picked (on a narrow screen, so the board is in sight). */
  hide(): void {
    const before = this.picked();
    this.show(null);
    this.stowed.set(true);
    this.beforeHidden = before ?? this.beforeHidden;
  }

  /** Shows again what {@link hide} put away, unless another section was picked since (the screen got wide). */
  unhide(): void {
    if (!this.stowed()) {
      return;
    }
    const section = this.beforeHidden;
    this.stowed.set(false);
    if (section && this.picked() === null) {
      this.show(section);
    }
  }

  /** The section shown when the panel was last put away, to show again by {@link unhide}. */
  private beforeHidden: SectionName | null = null;

  /** Shows a section, as when its icon is picked; for the getting-started card's buttons. */
  showSection(section: 'Map' | 'Tokens'): void {
    this.show(section);
  }

  /** Shows the PCs/NPCs section with the new PC form open, as + PC does; for {@code owner}, when given. */
  newPc(owner?: string): void {
    this.show('Tokens');
    this.tokenPicked.emit(null);
    this.newTokenStart.set(owner ? { mode: 'PC', owner } : { mode: 'PC' });
  }

  /** Opens the token form for the pressed button, or closes it when that button was already pressed. */
  protected startNewToken(mode: NewTokenMode): void {
    if (this.newTokenStart()?.mode === mode) {
      this.newTokenStart.set(null);
      return;
    }
    this.tokenPicked.emit(null);
    this.newTokenStart.set({ mode });
  }

  /** The Import button: opens the token form with the type, name and sheet from a sheet file. */
  protected startImport(file: File): void {
    this.tokenPicked.emit(null);
    this.newTokenStart.set({ mode: 'IMPORT', file });
  }
  protected readonly players = computed(() =>
    (this.board()?.participants ?? []).filter((p) => p.role === 'PLAYER'),
  );

  /** The GM sees every sheet; a player those of the PCs they control. */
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

  /** The GM removes any token; a player only one they own, and only while players may add tokens. */
  protected readonly canRemove = computed(() => {
    const isGm = this.isGm();
    const selfId = this.me()?.participantId;
    const playersAddTokens = this.board()?.settings.playersAddTokens ?? false;
    return (token: Token) => isGm || (playersAddTokens && token.ownerParticipantId === selfId);
  });
}

const SECTION_KEY = 'rrpg.sidePanelSection';
const DICE_PINNED_KEY = 'rrpg.dicePinned';

/** Pinned unless this browser chose otherwise, so no roll goes unseen from the start. */
function loadPinned(): boolean {
  try {
    return localStorage.getItem(DICE_PINNED_KEY) !== 'false';
  } catch {
    return true;
  }
}

function savePinned(pinned: boolean): void {
  try {
    localStorage.setItem(DICE_PINNED_KEY, String(pinned));
  } catch {
    // Remembering the layout is a convenience only.
  }
}
const SECTION_ORDER_KEY = 'rrpg.sidePanelOrder';

type SectionName = 'People' | 'Rules' | 'Map' | 'Tokens' | 'Objects' | 'Dice';
const SECTION_NAMES: readonly SectionName[] = [
  'People',
  'Rules',
  'Map',
  'Tokens',
  'Objects',
  'Dice',
];

/** The right strip's sections, with the icons that stand for them. */
export const SIDE_SECTIONS: Record<SectionName, StripSection<SectionName>> = {
  People: { id: 'People', label: 'People', icon: 'people' },
  Rules: { id: 'Rules', label: 'Rules', icon: 'rules' },
  Map: { id: 'Map', label: 'Map', icon: 'map' },
  Tokens: { id: 'Tokens', label: 'PCs/NPCs', icon: 'pc' },
  Objects: { id: 'Objects', label: 'Objects', icon: 'objects' },
  Dice: { id: 'Dice', label: 'Dice', icon: 'dice' },
};
