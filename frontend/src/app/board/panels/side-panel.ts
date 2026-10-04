import { Component, computed, input, output, signal } from '@angular/core';
import { BoardState } from '../../core/board-state';
import {
  ImageInfo,
  ImportableToken,
  MapState,
  NewToken,
  Participant,
  SessionInfo,
  SessionSettings,
  Token,
} from '../../core/models';
import { AddTokenPanel } from './add-token-panel';
import { FoldSection } from './fold-section';
import { MapPanel } from './map-panel';
import { PeoplePanel } from './people-panel';
import { RulesPanel } from './rules-panel';
import { SelectedTokenPanel } from './selected-token-panel';

/** The right-hand column: which panels you see depends on your role and the game's rules. */
@Component({
  selector: 'app-side-panel',
  imports: [FoldSection, PeoplePanel, RulesPanel, MapPanel, AddTokenPanel, SelectedTokenPanel],
  template: `
    <button
      type="button"
      class="collapse"
      [attr.aria-label]="collapsed() ? 'Show panel' : 'Hide panel'"
      [title]="collapsed() ? 'Show panel' : 'Hide panel'"
      (click)="toggleCollapsed()"
    >
      @if (collapsed()) {
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </svg>
      } @else {
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M9 18l6-6-6-6" />
        </svg>
      }
    </button>

    @if (!collapsed() && board(); as b) {
      <app-fold-section heading="People">
        <app-people-panel
          [participants]="b.participants"
          [selfId]="me()?.participantId ?? null"
          [isGm]="isGm()"
          [rejoinLink]="rejoinLink()"
          (remove)="removeParticipant.emit($event)"
        />
      </app-fold-section>

      @if (isGm()) {
        <app-fold-section heading="Rules">
          <app-rules-panel
            [settings]="b.settings"
            [map]="map()"
            (settingsChange)="settingsChange.emit($event)"
            (fogSettingsChange)="fogSettingsChange.emit($event)"
          />
        </app-fold-section>

        <app-fold-section heading="Map">
          <app-map-panel
            [map]="map()"
            [loadBackgrounds]="loadBackgrounds()"
            [imageUrl]="imageUrl()"
            (mapChosen)="mapChosen.emit($event)"
            (backgroundChosen)="backgroundChosen.emit($event)"
            (resize)="mapResize.emit($event)"
            (gridChange)="gridChange.emit($event)"
            (gridColorChange)="gridColorChange.emit($event)"
            (gridOpacityChange)="gridOpacityChange.emit($event)"
            (imageScaleChange)="imageScaleChange.emit($event)"
            (imageOffsetChange)="imageOffsetChange.emit($event)"
          />
        </app-fold-section>
      }

      @if (isGm() || b.settings.playersAddTokens || canEditSelected()) {
        <app-fold-section heading="Token">
          @if (canEditSelected()) {
            <app-selected-token-panel
              [token]="selectedToken()"
              [players]="players()"
              [isGm]="isGm()"
              (ownerChange)="ownerChange.emit($event)"
              (visionChange)="visionChange.emit($event)"
              [loadTokenImages]="loadTokenImages()"
              [imageUrl]="imageUrl()"
              (colorChange)="tokenColorChange.emit($event)"
              (edited)="tokenEdited.emit($event)"
              (pictureChosen)="tokenPictureChosen.emit($event)"
              (pictureImageChosen)="tokenPictureImageChosen.emit($event)"
              (pictureCleared)="tokenPictureCleared.emit($event)"
              (removed)="tokenRemoved.emit($event)"
            />
          } @else {
            <app-add-token-panel
              [isGm]="isGm()"
              [players]="players()"
              [importable]="importable()"
              [loadTokenImages]="loadTokenImages()"
              [imageUrl]="imageUrl()"
              (tokenAdded)="tokenAdded.emit($event)"
              (tokensImported)="tokensImported.emit($event)"
            />
          }
        </app-fold-section>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      width: 260px;
      padding: 0.75rem;
      background: var(--panel);
      overflow-y: auto;
    }
    :host(.collapsed) {
      width: auto;
      overflow: visible;
    }
    .collapse {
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
  readonly imageUrl = input<(imageId: string) => string>(() => '');

  readonly settingsChange = output<SessionSettings>();
  readonly fogSettingsChange = output<{ fogEnabled: boolean; autoRecalculateFog: boolean }>();
  readonly visionChange = output<{ tokenId: string; visionRadius: number }>();
  readonly mapChosen = output<File>();
  /** An existing background image chosen from the search, to reuse as the shown map's background. */
  readonly backgroundChosen = output<string>();
  readonly gridChange = output<boolean>();
  readonly gridColorChange = output<string>();
  readonly gridOpacityChange = output<number>();
  readonly imageScaleChange = output<number>();
  readonly imageOffsetChange = output<{ x: number; y: number }>();
  readonly mapResize = output<{ width: number; height: number }>();
  readonly tokenAdded = output<NewToken>();
  readonly tokensImported = output<string[]>();
  readonly ownerChange = output<{ tokenId: string; ownerParticipantId: string | null }>();
  readonly tokenColorChange = output<{ tokenId: string; color: string }>();
  readonly tokenEdited = output<{ tokenId: string; label: string; description: string }>();
  readonly tokenPictureChosen = output<{ tokenId: string; file: File }>();
  readonly tokenPictureImageChosen = output<{ tokenId: string; imageId: string }>();
  readonly tokenPictureCleared = output<string>();
  readonly tokenRemoved = output<string>();
  /** GM only: asks to remove a player from the game. */
  readonly removeParticipant = output<Participant>();

  /** Whether the panel is collapsed to a thin strip, remembered across page loads. */
  protected readonly collapsed = signal(loadCollapsed());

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
  protected readonly players = computed(() =>
    (this.board()?.participants ?? []).filter((p) => p.role === 'PLAYER'),
  );

  /** The editor is shown for the GM's selection, and for a player when they selected a token they own. */
  protected readonly canEditSelected = computed(() => {
    const token = this.selectedToken();
    if (!token) {
      return false;
    }
    return this.isGm() || token.ownerParticipantId === this.me()?.participantId;
  });
}

const COLLAPSE_KEY = 'rrpg.sidePanelCollapsed';

function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}
