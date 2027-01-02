import { booleanAttribute, Component, computed, inject, input } from '@angular/core';
import { MarkdownPipe } from '../core/markdown.pipe';
import { BoardJourney } from '../pages/board/board-journey';
import { BoardTravel } from '../pages/board/board-travel';
import { Icon } from '../ui/icon';
import { HexFacts } from './hex-facts';
import { WhoComes } from './who-comes';
import { siteKind, siteName } from './site-kinds';

/**
 * What there is to say of a hex of a travel map: its site, its land and height, the site's text, and for the GM
 * whether the players know it and the buttons to put the selected party or a site there, or to select a party there. Shown in the card beside the hex and,
 * with the GM's own notes, in the Travel section; what is put inside it stands above the buttons.
 */
@Component({
  selector: 'app-hex-details',
  imports: [Icon, MarkdownPipe, WhoComes],
  template: `
    @let hex = facts();
    @if (hex.site; as site) {
      <strong class="name">
        <app-icon [name]="kindOf(site.type).icon" [size]="18" />
        <span>{{ nameOf(site) }}</span>
      </strong>
    }
    @if (hex.land) {
      <span class="land">{{ hex.land }} · {{ hex.height }}</span>
    } @else {
      <span class="land">Unexplored</span>
    }
    @for (party of hex.parties; track party.id) {
      <span class="hint">
        In this hex: {{ party.name }}{{ party.hidden ? ' (hidden from players)' : '' }}
      </span>
    }
    @if (travel.isGm()) {
      @if (hex.site?.hidden) {
        <span class="hint">The site is hidden from players.</span>
      } @else if (!hex.explored) {
        <span class="hint">The players have not explored it.</span>
      }
    }
    @if (hex.site?.playerText?.trim(); as text) {
      <div class="md" [innerHTML]="text | markdown"></div>
    }
    @if (notes() && hex.site?.gmText?.trim()) {
      <div class="gm">
        <span class="caps-label">Only for you (GM)</span>
        <div class="md" [innerHTML]="hex.site!.gmText | markdown"></div>
      </div>
    }
    <ng-content />
    @if (travel.mayChange() || hex.site) {
      <div class="buttons">
        @if (travel.mayChange() && !selectedIsHere()) {
          <button
            type="button"
            class="small"
            title="No time passes, and no encounters are rolled"
            (click)="travel.placeParty(hex.hex)"
          >
            {{ placing() }}
          </button>
        }
        @if (travel.mayChange()) {
          @for (party of others(); track party.id) {
            <button
              type="button"
              class="small"
              title="The next journey, rest or Place here is theirs"
              (click)="travel.selectParty(party.id)"
            >
              Select {{ party.name }}
            </button>
          }
        }
        @if (hex.site; as site) {
          <button type="button" class="small" (click)="travel.open(site.id)">Open site</button>
          @if (travel.mayChange() && site.localMapId; as mapId) {
            <app-who-comes #who [mapId]="mapId" [hex]="site.hex" />
            <button
              type="button"
              class="small"
              title="Show the site's map to the players and move everybody there"
              (click)="journey.takeEveryone(mapId, who.tokenIds(), site.hex)"
            >
              Take everyone there
            </button>
          }
        } @else {
          <button
            type="button"
            class="small"
            title="Put a site in this hex: a town, a cave, a temple..."
            (click)="travel.placeSite(hex.hex)"
          >
            + Site
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      font-size: var(--text-sm);
      overflow-wrap: anywhere;
    }
    .name {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      font-size: var(--text-md, 1rem);
    }
    .name app-icon {
      flex: none;
    }
    .hint {
      margin: 0;
    }
    .gm {
      border-top: 1px solid var(--border);
      padding-top: var(--space-xs);
    }
    .md :first-child {
      margin-top: 0;
    }
    .md :last-child {
      margin-bottom: 0;
    }
    .md img {
      max-width: 100%;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
  `,
})
export class HexDetails {
  readonly facts = input.required<HexFacts>();
  /** Whether the GM's own notes on the site are shown too. */
  readonly notes = input(false, { transform: booleanAttribute });
  protected readonly travel = inject(BoardTravel);
  protected readonly journey = inject(BoardJourney);
  protected readonly kindOf = siteKind;
  protected readonly nameOf = siteName;
  /** The parties in the hex that could be selected instead. */
  protected readonly others = computed(() =>
    this.facts().parties.filter(({ id }) => id !== this.travel.party()?.id),
  );
  protected readonly selectedIsHere = computed(() => this.travel.party()?.hex === this.facts().hex);
  /** "Place here", saying whom while there are several parties. */
  protected readonly placing = computed(() => {
    const party = this.travel.party();
    const whom = this.travel.severalParties() ? `${party?.name} ` : '';
    return party?.hex == null ? `Start ${whom}here` : `Place ${whom}here`;
  });
}
