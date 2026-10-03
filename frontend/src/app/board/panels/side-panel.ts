import { Component, computed, input, output } from '@angular/core';
import { BoardState } from '../../core/board-state';
import {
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
    @if (board(); as b) {
      <app-fold-section heading="People">
        <app-people-panel
          [participants]="b.participants"
          [rejoinLink]="isGm() ? rejoinLink() : null"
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
            (mapChosen)="mapChosen.emit($event)"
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
              (colorChange)="tokenColorChange.emit($event)"
              (edited)="tokenEdited.emit($event)"
              (pictureChosen)="tokenPictureChosen.emit($event)"
              (pictureCleared)="tokenPictureCleared.emit($event)"
              (removed)="tokenRemoved.emit($event)"
            />
          } @else {
            <app-add-token-panel
              [isGm]="isGm()"
              [players]="players()"
              [importable]="importable()"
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
  `,
})
export class SidePanel {
  readonly board = input.required<BoardState | null>();
  /** The map being shown; per map options (fog, background) apply to it. */
  readonly map = input.required<MapState | null>();
  readonly me = input.required<SessionInfo | null>();
  /** GM only: creates the personal rejoin link of a player. */
  readonly rejoinLink = input<((participant: Participant) => Promise<string>) | null>(null);
  readonly selectedToken = input.required<Token | null>();
  /** Tokens on other maps that can be copied onto the shown one (GM only). */
  readonly importable = input<readonly ImportableToken[]>([]);

  readonly settingsChange = output<SessionSettings>();
  readonly fogSettingsChange = output<{ fogEnabled: boolean; autoRecalculateFog: boolean }>();
  readonly visionChange = output<{ tokenId: string; visionRadius: number }>();
  readonly mapChosen = output<File>();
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
  readonly tokenPictureCleared = output<string>();
  readonly tokenRemoved = output<string>();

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
