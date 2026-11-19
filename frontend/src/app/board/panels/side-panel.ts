import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { BoardState } from '../../core/board-state';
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
import { AddTokenPanel } from './add-token-panel';
import { DicePanel, RollRequest } from './dice-panel';
import { canSeeSheet, CharacterSheetPanel } from './character-sheet-panel';
import { MapPanel } from './map-panel';
import { NewObject, ObjectPanel, ObjectPictureFile } from './object-panel';
import { PeoplePanel } from './people-panel';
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
 * depends on your role.
 */
@Component({
  selector: 'app-side-panel',
  imports: [
    PeoplePanel,
    RulesPanel,
    MapPanel,
    ObjectPanel,
    AddTokenPanel,
    SelectedTokenPanel,
    CharacterSheetPanel,
    DicePanel,
    SectionStrip,
    TokenList,
  ],
  template: `
    @if (board(); as b) {
      @if (shown(); as section) {
        <div class="content" role="region" [attr.aria-label]="labelOf(section)">
          <h2 class="title">{{ labelOf(section) }}</h2>
          @switch (section) {
            @case ('Dice') {
              <app-dice-panel
                [rolls]="rolls()"
                [selfId]="me()?.participantId ?? null"
                [isGm]="isGm()"
                (rolled)="rolled.emit($event)"
              />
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
                [map]="map()"
                (settingsChange)="settingsChange.emit($event)"
                (fogSettingsChange)="fogSettingsChange.emit($event)"
                (defaultVisionChange)="defaultVisionChange.emit($event)"
                (turnsEnabledChange)="turnsEnabledChange.emit($event)"
                (statesEnabledChange)="statesEnabledChange.emit($event)"
                (stateTurnsGmOnlyChange)="stateTurnsGmOnlyChange.emit($event)"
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
              <div class="tokens" [class.fill]="!canSeeSheet()">
                <app-token-list
                  [tokens]="map()?.tokens ?? []"
                  [fill]="!canSeeSheet()"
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
                    [showDescription]="!canSeeSheet()"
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
                    <app-character-sheet-panel
                      [token]="selected"
                      [stats]="b.stats"
                      [skills]="b.skills"
                      [hitPoints]="b.hitPoints"
                      [trackExperience]="b.trackExperience ?? false"
                      [modifierStyle]="b.statModifierStyle ?? 'CHEVRON'"
                      [library]="b.gear ?? []"
                      [editing]="sheetEditingId() === selected.id"
                      (editRequested)="sheetEditingId.set(selected.id)"
                      (editingDone)="sheetEditingId.set(null)"
                    />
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
                  />
                }
              </div>
            }
          }
        </div>
      }
      <app-section-strip
        side="right"
        label="Side panel sections"
        [sections]="strip()"
        [active]="shown()"
        [reorderable]="true"
        (picked)="pick($event)"
        (moved)="moveSection($event.id, $event.target, $event.after)"
        (nudged)="nudgeSection($event.id, $event.delta)"
      />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-shrink: 0;
      min-height: 0;
      background: var(--panel);
    }
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      width: var(--side-panel-width, 260px);
      padding: var(--space-md);
      overflow-y: auto;
    }
    .title {
      margin: 0;
      font-size: var(--text-md);
    }
    .tokens {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .tokens.fill {
      min-height: 0;
    }
  `,
  host: {
    '[class.collapsed]': 'shown() === null',
  },
})
export class SidePanel {
  readonly board = input.required<BoardState | null>();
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
    return picked === null ? null : this.sections().includes(picked) ? picked : 'Tokens';
  });

  protected labelOf(name: SectionName): string {
    return SIDE_SECTIONS[name].label;
  }

  /** Shows the section of the clicked icon; clicking the shown one hides the panel. */
  protected pick(id: string): void {
    this.show(this.shown() === id ? null : (id as SectionName));
  }

  private show(section: SectionName | null): void {
    this.picked.set(section);
    saveSection(SECTION_KEY, section);
  }

  /** What is selected on the board brings up its section, as the Misc setting says. */
  private follow(section: SectionName): void {
    const mode = this.settings.selectionFollow();
    if (mode === 'never' || (mode === 'ifOpen' && this.shown() === null)) {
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
  protected readonly newTokenStart = signal<{ mode: NewTokenMode; file?: File } | null>(null);

  /** The token or object whose editor is open, from its edit button; selecting something else closes it. */
  protected readonly editingId = signal<string | null>(null);
  /** The token whose sheet is being edited, from Edit sheet in its Sheet section. */
  protected readonly sheetEditingId = signal<string | null>(null);

  private readonly selectedTokenId = computed(() => this.selectedToken()?.id ?? null);
  private readonly selectedObjectId = computed(() => this.selectedObject()?.id ?? null);

  constructor() {
    effect(() => {
      const rolls = this.rolls();
      const loaded = !!this.board();
      const diceShown = this.shown() === 'Dice';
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
