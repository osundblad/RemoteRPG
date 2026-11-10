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
import { FoldStateService } from '../../core/fold-state.service';
import { PendingSheetImport } from '../../core/pending-sheet-import';
import {
  BoardGrowth,
  CharacterSheet,
  DEFAULT_VISION_RADIUS,
  ImageInfo,
  ImageUrlBuilder,
  ImportableToken,
  MapObject,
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
import { CharacterSheetPanel } from './character-sheet-panel';
import { FoldSection } from './fold-section';
import { MapPanel } from './map-panel';
import { NewObject, ObjectPanel, ObjectPictureFile } from './object-panel';
import { PeoplePanel } from './people-panel';
import { RulesPanel } from './rules-panel';
import { SelectedTokenPanel } from './selected-token-panel';
import { TokenList } from './token-list';
import { Icon } from '../../ui/icon';

/** The right-hand column: which panels you see depends on your role and the game's rules. */
@Component({
  selector: 'app-side-panel',
  imports: [
    FoldSection,
    PeoplePanel,
    RulesPanel,
    MapPanel,
    ObjectPanel,
    AddTokenPanel,
    SelectedTokenPanel,
    CharacterSheetPanel,
    TokenList,
    Icon,
  ],
  template: `
    <button
      type="button"
      class="collapse"
      [attr.aria-label]="collapsed() ? 'Show panel' : 'Hide panel'"
      [title]="collapsed() ? 'Show panel' : 'Hide panel'"
      (click)="toggleCollapsed()"
    >
      @if (collapsed()) {
        <app-icon name="menu" />
      } @else {
        <app-icon name="chevron-right" />
      }
    </button>

    @if (!collapsed() && board(); as b) {
      <app-fold-section
        heading="People"
        [reorderable]="true"
        [style.order]="orderOf('People')"
        (sectionDropped)="moveSection($event.heading, 'People', $event.after)"
        (nudged)="nudgeSection('People', $event)"
      >
        <app-people-panel
          [participants]="b.participants"
          [selfId]="me()?.participantId ?? null"
          [isGm]="isGm()"
          [rejoinLink]="rejoinLink()"
          (remove)="removeParticipant.emit($event)"
        />
      </app-fold-section>

      @if (isGm()) {
        <app-fold-section
          heading="Rules"
          [reorderable]="true"
          [style.order]="orderOf('Rules')"
          (sectionDropped)="moveSection($event.heading, 'Rules', $event.after)"
          (nudged)="nudgeSection('Rules', $event)"
        >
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
        </app-fold-section>

        <app-fold-section
          heading="Map"
          [reorderable]="true"
          [style.order]="orderOf('Map')"
          (sectionDropped)="moveSection($event.heading, 'Map', $event.after)"
          (nudged)="nudgeSection('Map', $event)"
        >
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
        </app-fold-section>
      }

      <app-fold-section
        heading="Objects"
        [reorderable]="true"
        [style.order]="orderOf('Objects')"
        (sectionDropped)="moveSection($event.heading, 'Objects', $event.after)"
        (nudged)="nudgeSection('Objects', $event)"
      >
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
          (changed)="objectChanged.emit($event)"
          (rotated)="objectRotated.emit($event)"
          (pictureChosen)="objectPictureChosen.emit($event)"
          (reordered)="objectsReordered.emit($event)"
        />
      </app-fold-section>

      <app-fold-section
        heading="PCs/NPCs"
        [reorderable]="true"
        [style.order]="orderOf('Tokens')"
        (sectionDropped)="moveSection($event.heading, 'Tokens', $event.after)"
        (nudged)="nudgeSection('Tokens', $event)"
      >
        <div class="tokens">
          <app-token-list
            [tokens]="map()?.tokens ?? []"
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
      </app-fold-section>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      width: var(--side-panel-width, 260px);
      flex-shrink: 0;
      padding: 0.75rem;
      background: var(--panel);
      overflow-y: auto;
    }
    :host(.collapsed) {
      width: auto;
      overflow: visible;
    }
    .tokens {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .collapse {
      order: -1;
      align-self: flex-end;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.3rem;
      flex-shrink: 0;
    }
  `,
  host: {
    '[class.collapsed]': 'collapsed()',
  },
})
export class SidePanel {
  readonly board = input.required<BoardState | null>();
  /** The map being shown; per map options (fog, background) apply to it. */
  readonly map = input.required<MapState | null>();
  readonly me = input.required<SessionInfo | null>();
  /** Creates a personal rejoin link for a participant (the viewer's own, or any player's for the GM). */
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
  readonly objectRemoved = output<MapObject>();
  readonly objectAdded = output<NewObject>();
  readonly objectChanged = output<UpdateObjectCommand>();
  readonly objectRotated = output<{ objectId: string; rotation: number }>();
  readonly objectPictureChosen = output<ObjectPictureFile>();
  readonly objectsReordered = output<string[]>();
  /** GM only: asks to remove a player from the game. */
  readonly removeParticipant = output<Participant>();

  /** Whether the panel is collapsed to a thin strip, remembered across page loads. */
  protected readonly collapsed = signal(loadCollapsed());
  protected readonly defaultVision = DEFAULT_VISION_RADIUS;

  protected toggleCollapsed(): void {
    const next = !this.collapsed();
    this.collapsed.set(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
    } catch {
      // Remembering the layout is a convenience only.
    }
  }

  protected readonly isGm = computed(() => this.me()?.role === 'GM');
  protected readonly showStateTurns = computed(
    () => this.isGm() || !(this.map()?.stateTurnsGmOnly ?? true),
  );

  /** The sections the viewer has, in the order they chose by dragging (remembered across page loads). */
  protected readonly sections = computed(() => {
    const shown: readonly SectionName[] = this.isGm()
      ? ['People', 'Rules', 'Map', 'Tokens', 'Objects']
      : ['People', 'Tokens', 'Objects'];
    const saved = this.sectionOrder();
    const rank = (name: SectionName) => {
      const index = saved.indexOf(name);
      return index < 0 ? saved.length + shown.indexOf(name) : index;
    };
    return [...shown].sort((a, b) => rank(a) - rank(b));
  });
  private readonly sectionOrder = signal<readonly SectionName[]>(loadSectionOrder());

  protected orderOf(name: SectionName): number {
    return this.sections().indexOf(name);
  }

  /** Puts the dragged section before or after the one it was dropped on. */
  protected moveSection(heading: string, target: SectionName, after: boolean): void {
    const dragged = (heading === 'PCs/NPCs' ? 'Tokens' : heading) as SectionName;
    const order = this.sections().filter((name) => name !== dragged);
    if (order.length === this.sections().length) {
      return;
    }
    order.splice(order.indexOf(target) + (after ? 1 : 0), 0, dragged);
    this.saveSectionOrder(order);
  }

  protected nudgeSection(name: SectionName, delta: -1 | 1): void {
    const order = [...this.sections()];
    const from = order.indexOf(name);
    const to = from + delta;
    if (to < 0 || to >= order.length) {
      return;
    }
    [order[from], order[to]] = [order[to], order[from]];
    this.saveSectionOrder(order);
  }

  /** Sections the viewer does not have (the GM's, for a player) keep their place after the ones shown. */
  private saveSectionOrder(shown: readonly SectionName[]): void {
    const order = [...shown, ...this.sectionOrder().filter((name) => !shown.includes(name))];
    this.sectionOrder.set(order);
    try {
      localStorage.setItem(SECTION_ORDER_KEY, JSON.stringify(order));
    } catch {
      // Remembering the layout is a convenience only.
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

  constructor() {
    const pending = inject(PendingSheetImport).take();
    if (pending) {
      inject(FoldStateService).setOpen('PCs/NPCs', true);
      this.newTokenStart.set({ mode: 'IMPORT', file: pending });
    }
    // Selecting a token closes the token form, so clearing the selection later does not bring it back.
    effect(() => {
      if (this.selectedToken()) {
        untracked(() => this.newTokenStart.set(null));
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
    if (!token) {
      return false;
    }
    return (
      this.isGm() ||
      (token.type === 'PC' &&
        !!token.ownerParticipantId &&
        token.ownerParticipantId === this.me()?.participantId)
    );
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

const COLLAPSE_KEY = 'rrpg.sidePanelCollapsed';
const SECTION_ORDER_KEY = 'rrpg.sidePanelOrder';

type SectionName = 'People' | 'Rules' | 'Map' | 'Tokens' | 'Objects';
const SECTION_NAMES: readonly string[] = ['People', 'Rules', 'Map', 'Tokens', 'Objects'];

function loadSectionOrder(): readonly SectionName[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SECTION_ORDER_KEY) ?? '[]');
    return Array.isArray(saved)
      ? (saved.filter((name) => SECTION_NAMES.includes(name)) as SectionName[])
      : [];
  } catch {
    return [];
  }
}

function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}
