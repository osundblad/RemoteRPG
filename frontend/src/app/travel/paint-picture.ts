import { Component, computed, inject } from '@angular/core';
import { ImageSelector } from '../board/image-selector';
import { MAX_IMAGE_OFFSET } from '../board/line-up';
import { LineUpControls } from '../board/line-up-controls';
import { THUMBNAIL_SIZE } from '../core/api-urls';
import { BoardStore } from '../core/board.store';
import { BoardActions } from '../pages/board/board-actions';
import { BoardTravel } from '../pages/board/board-travel';
import { LARGE_MAP_BYTES } from '../uploads/picture-uploads.service';
import { numberOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { RetryingPicture } from '../ui/retrying-picture';
import { Land } from './land';
import { isWater } from './land-kinds';
import {
  MAX_PICTURE_PERCENT,
  MIN_PICTURE_PERCENT,
  MOST_THROUGH,
  PictureThrough,
} from './paint-over';

/**
 * GM: the picture the travel map shown is painted over, in its Paint section: how much of it shows through the land,
 * and, folded, how it lies under the hexes. Without one, only the way to get one.
 */
@Component({
  selector: 'app-paint-picture',
  imports: [Icon, ImageSelector, LineUpControls, RetryingPicture],
  template: `
    @if (travel.travel()?.picture; as picture) {
      <div class="row">
        <img
          class="thumb"
          [appPicture]="actions.imageUrl(picture.imageId!, thumbnailSize)"
          alt=""
          width="36"
          height="36"
          decoding="async"
          title="The picture you paint over. Players never see it."
        />
        <div class="through">
          <input
            type="range"
            min="0"
            [max]="mostThrough"
            step="5"
            aria-label="How much of the picture shows through the land"
            title="Land: solid, as the players see it. Picture: what you paint over shows through"
            [value]="through.percent()"
            (input)="through.set(numberOf($event))"
          />
          <div class="ends" aria-hidden="true"><span>Land</span><span>Picture</span></div>
        </div>
      </div>
      @if (unpainted(); as terrain) {
        <p class="hint">
          Hexes you have not painted show the picture. They count as {{ terrain }}.
        </p>
      }
      <details>
        <summary>Fit the picture to the hexes</summary>
        <div class="body">
          <app-line-up-controls [hexes]="true" />
          <div class="numbers">
            <label class="field scale"
              >Scale (%)
              <input
                type="number"
                step="0.1"
                [min]="minScale"
                [max]="maxScale"
                [value]="round(picture.scale * 100)"
                (change)="setScale(numberOf($event))"
              />
            </label>
            <label class="field"
              >X (px)
              <input
                type="number"
                [min]="-maxOffset"
                [max]="maxOffset"
                [value]="picture.x"
                (change)="move('x', numberOf($event))"
              />
            </label>
            <label class="field"
              >Y (px)
              <input
                type="number"
                [min]="-maxOffset"
                [max]="maxOffset"
                [value]="picture.y"
                (change)="move('y', numberOf($event))"
              />
            </label>
          </div>
          <app-image-selector
            imageType="BACKGROUND"
            [large]="largeMap"
            [resetKey]="mapId()"
            title="Replace"
            [loadImages]="actions.loadBackgrounds"
            [imageUrl]="actions.imageUrl"
            [currentImageId]="picture.imageId"
            (fileChosen)="travel.uploadPicture($event)"
            (imageChosen)="travel.choosePicture($event.id)"
          />
          <button type="button" class="small remove" (click)="travel.removePicture()">
            <app-icon name="trash" [size]="14" /> Remove picture
          </button>
        </div>
      </details>
    } @else {
      <details>
        <summary>Paint over a picture</summary>
        <app-image-selector
          class="body"
          imageType="BACKGROUND"
          [large]="largeMap"
          [resetKey]="mapId()"
          title="Players never see it"
          [loadImages]="actions.loadBackgrounds"
          [imageUrl]="actions.imageUrl"
          (fileChosen)="travel.uploadPicture($event)"
          (imageChosen)="travel.choosePicture($event.id)"
        />
      </details>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .through {
      flex: 1;
      min-width: 0;
    }
    .through input {
      display: block;
      width: 100%;
      margin: 0;
    }
    .ends {
      display: flex;
      justify-content: space-between;
    }
    .thumb {
      flex: none;
      object-fit: cover;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .hint {
      margin: 0;
    }
    summary {
      cursor: pointer;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      margin-top: var(--space-sm);
    }
    .numbers {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    .numbers .field {
      flex: 1 1 3.5rem;
      min-width: 0;
    }
    .numbers input {
      width: 100%;
      min-width: 0;
    }
    .numbers .scale {
      flex-basis: 100%;
    }
    .remove {
      align-self: start;
    }
  `,
})
export class PaintPicture {
  protected readonly travel = inject(BoardTravel);
  protected readonly actions = inject(BoardActions);
  protected readonly through = inject(PictureThrough);
  protected readonly largeMap = LARGE_MAP_BYTES;
  private readonly store = inject(BoardStore);
  protected readonly mapId = computed(() => this.store.activeMap()?.id ?? null);
  protected readonly thumbnailSize = THUMBNAIL_SIZE;
  protected readonly mostThrough = MOST_THROUGH;
  protected readonly minScale = MIN_PICTURE_PERCENT;
  protected readonly maxScale = MAX_PICTURE_PERCENT;
  protected readonly maxOffset = MAX_IMAGE_OFFSET;
  protected readonly numberOf = numberOf;

  /** What the hexes not painted count as, in a word; null when all are painted. */
  protected readonly unpainted = computed(() => {
    const travel = this.travel.travel();
    if (!travel) {
      return null;
    }
    const land = Land.of(travel);
    for (let hex = 0; hex < travel.columns * travel.rows; hex++) {
      const { painted, terrain } = land.at(hex);
      if (!painted) {
        return isWater(terrain) ? 'sea' : 'plain';
      }
    }
    return null;
  });

  protected round(percent: number): number {
    return Math.round(percent * 100) / 100;
  }

  protected setScale(percent: number): void {
    if (percent >= MIN_PICTURE_PERCENT && percent <= MAX_PICTURE_PERCENT) {
      this.travel.placePicture({ scale: percent / 100 });
    }
  }

  protected move(axis: 'x' | 'y', to: number): void {
    if (Number.isFinite(to)) {
      const at = Math.max(-MAX_IMAGE_OFFSET, Math.min(MAX_IMAGE_OFFSET, Math.round(to)));
      this.travel.placePicture(axis === 'x' ? { x: at } : { y: at });
    }
  }
}
