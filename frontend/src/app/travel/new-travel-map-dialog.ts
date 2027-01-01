import { Component, computed, DestroyRef, inject, output, signal } from '@angular/core';
import { ImageSelector } from '../board/image-selector';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { imageSize, imageSizeFromUrl } from '../core/commands/map-commands';
import { TravelCommands } from '../core/commands/travel-commands';
import { hexCorners, HexShape } from '../core/hexes';
import { LimitsService } from '../core/limits';
import { NewTravelMap } from '../core/models';
import { failure, uploadFailure } from '../core/upload-failure';
import { valueOf } from '../ui/dom-events';
import { LARGE_MAP_BYTES, PictureUploads } from '../uploads/picture-uploads.service';
import { Modal, ModalActions } from '../ui/modal';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { LandGrid } from './land-grid';
import { pictureOver, PictureSize, rowsFor } from './paint-over';

/** How few hexes a travel map may be across and down, as the server has it. */
const MIN_SIDE = 5;

/** A picture to paint the new map over: a file still to be uploaded, or one of the campaign's. */
interface PaintedOver extends PictureSize {
  readonly url: string;
  readonly file: File | null;
  readonly imageId: string | null;
}

/**
 * Asks for the name and size of a new travel map, and how its hexes lie: those are not changed afterwards. With a
 * picture to paint over, the hexes are shown over it, and as many of them go down as its proportions give.
 */
@Component({
  selector: 'app-new-travel-map-dialog',
  imports: [ImageSelector, Modal, ModalActions, SegmentedControl],
  template: `
    <app-modal
      heading="New travel map"
      [width]="picture() ? '64rem' : '26rem'"
      [closeOnBackdrop]="!picture()"
      (canceled)="canceled.emit()"
    >
      <div class="parts">
        <div class="settings">
          <p class="hint">
            A land of hexes that the whole party travels over as one. You paint it; the players see
            the hexes they have explored.
          </p>
          <label class="field"
            >Name
            <input
              type="text"
              name="travelMapName"
              [attr.maxlength]="limits().mapNameLength"
              placeholder="The northern lands"
              [value]="name()"
              (input)="name.set(valueOf($event))"
            />
          </label>
          <app-image-selector
            class="field"
            imageType="BACKGROUND"
            [large]="largeMap"
            title="Paint over a picture (players never see it)"
            [loadImages]="loadBackgrounds"
            [imageUrl]="imageUrl"
            [currentImageId]="picture()?.imageId ?? null"
            [clearable]="!!picture()"
            (fileChosen)="takeFile($event)"
            (imageChosen)="takeImage($event.id)"
            (cleared)="usePicture(null)"
          />
          @if (problem(); as text) {
            <p class="hint error" role="alert">{{ text }}</p>
          }
          <div class="sides">
            <label class="field"
              >Hexes across
              <input
                type="number"
                name="columns"
                [min]="min"
                [max]="limits().travelMapHexes"
                [value]="columns()"
                (input)="setColumns(+valueOf($event))"
              />
            </label>
            <label class="field"
              >Hexes down
              <input
                type="number"
                name="rows"
                [min]="min"
                [max]="limits().travelMapHexes"
                [value]="rows()"
                (input)="rows.set(+valueOf($event)); rowsTyped.set(true)"
              />
            </label>
          </div>
          @if (picture()) {
            <p class="hint">Has it hexes of its own? Count them across.</p>
          }
          @if (offLimits(); as text) {
            <p class="hint error" role="status">{{ text }}</p>
          }
          <p class="hint" [class.error]="!sized()">
            {{ min }} to {{ limits().travelMapHexes }} each way. The size cannot be changed later.
          </p>
          <div class="field">
            <span>Hexes</span>
            <app-segmented-control
              label="Hexes"
              [options]="shapes"
              [value]="shape()"
              (picked)="setShape($event)"
            />
          </div>
          <div class="field">
            <span>Starts as</span>
            <app-segmented-control
              label="Starts as"
              [options]="terrains"
              [value]="terrain()"
              (picked)="terrain.set($event)"
            />
          </div>
        </div>
        @if (picture(); as under) {
          <div class="preview">
            @if (preview(); as shown) {
              <svg
                role="img"
                aria-label="The hexes over the picture"
                [attr.viewBox]="'0 0 ' + shown.width + ' ' + shown.height"
              >
                <image
                  [attr.href]="under.url"
                  [attr.x]="shown.x"
                  [attr.y]="shown.y"
                  [attr.width]="shown.pictureWidth"
                  [attr.height]="shown.pictureHeight"
                  preserveAspectRatio="none"
                />
                <path class="under" [attr.d]="shown.hexes" />
                <path class="over" [attr.d]="shown.hexes" />
              </svg>
              <p class="hint">You can move and scale the picture later, in Paint.</p>
            }
          </div>
        }
      </div>
      <app-modal-actions>
        <button type="button" (click)="canceled.emit()">Cancel</button>
        <button
          type="button"
          class="primary"
          [disabled]="!sized() || uploading()"
          (click)="confirm()"
        >
          {{ uploading() ? 'Uploading the picture...' : 'Make map' }}
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .parts {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-lg);
    }
    .settings {
      flex: 1 1 20rem;
      min-width: 0;
    }
    .preview {
      flex: 2 1 28rem;
      min-width: 0;
    }
    svg {
      display: block;
      width: 100%;
      max-height: 65vh;
      margin-bottom: var(--space-sm);
      background: var(--field);
    }
    /* Light on dark, to show on any picture; as thin however many hexes there are. */
    path {
      fill: none;
      vector-effect: non-scaling-stroke;
    }
    path.under {
      stroke: rgb(0 0 0 / 55%);
      stroke-width: 2.5;
    }
    path.over {
      stroke: rgb(255 255 255 / 85%);
      stroke-width: 1;
    }
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .hint.error {
      color: var(--danger-text);
    }
    .field {
      margin-bottom: var(--space-sm);
    }
    .sides {
      display: flex;
      gap: var(--space-md);
    }
    .sides .field {
      flex: 1;
    }
  `,
})
export class NewTravelMapDialog {
  readonly confirmed = output<{ name: string; travel: NewTravelMap }>();
  readonly canceled = output<void>();

  private readonly store = inject(BoardStore);
  private readonly images = inject(CampaignImages);
  private readonly pictures = inject(PictureUploads);
  private readonly travel = inject(TravelCommands);

  protected readonly min = MIN_SIDE;
  protected readonly largeMap = LARGE_MAP_BYTES;
  protected readonly limits = inject(LimitsService).limits;
  protected readonly valueOf = valueOf;
  protected readonly name = signal('');
  protected readonly columns = signal(Math.min(30, this.limits().travelMapHexes));
  protected readonly rows = signal(Math.min(20, this.limits().travelMapHexes));
  /** Whether the GM said how many hexes go down, so that the picture's proportions do not. */
  protected readonly rowsTyped = signal(false);
  /** What the map is to be painted over; null for nothing. */
  protected readonly picture = signal<PaintedOver | null>(null);
  protected readonly uploading = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly loadBackgrounds = () => this.images.listBackgroundImages();
  protected readonly imageUrl = (id: string, size?: number) => this.store.imageUrl(id, size);
  /** The picture asked for last: one that loads after it is not used. */
  private asked = 0;
  protected readonly shape = signal<HexShape>('HEX_FLAT');
  protected readonly terrain = signal<NewTravelMap['terrain']>('PLAIN');
  protected readonly sized = computed(() =>
    [this.columns(), this.rows()].every(
      (side) => Number.isInteger(side) && side >= MIN_SIDE && side <= this.limits().travelMapHexes,
    ),
  );

  /** Said when the picture's proportions ask for fewer or more hexes down than a map can have. */
  protected readonly offLimits = computed(() => {
    const down = this.rowsWanted();
    const most = this.limits().travelMapHexes;
    if (down === null || this.rowsTyped() || (down >= MIN_SIDE && down <= most)) {
      return null;
    }
    return (
      `The picture's proportions give ${down} hexes down; a map has ${MIN_SIDE} to ${most}. ` +
      (down < MIN_SIDE ? 'Take more across.' : 'Take fewer across.')
    );
  });
  /** The hexes as they will lie over the picture; null without one, or for a size no map can have. */
  protected readonly preview = computed(() => {
    const picture = this.picture();
    if (!picture || !this.sized()) {
      return null;
    }
    const grid = new LandGrid(this.shape(), this.columns(), this.rows());
    const { scale, x, y } = pictureOver(grid, null, picture);
    const hexes = Array.from({ length: grid.size }, (_, hex) =>
      hexCorners(grid.shape, grid.hex(hex))
        .map((corner, i) => `${i ? 'L' : 'M'}${corner.x.toFixed(1)} ${corner.y.toFixed(1)}`)
        .join(''),
    );
    return {
      width: grid.width,
      height: grid.height,
      x,
      y,
      pictureWidth: picture.width * scale,
      pictureHeight: picture.height * scale,
      hexes: hexes.join('Z') + 'Z',
    };
  });

  protected readonly shapes: readonly SegmentOption<HexShape>[] = [
    {
      value: 'HEX_FLAT',
      label: 'Flat top',
      text: 'Flat top',
      icon: 'hex-flat',
      title: 'A flat side at the top: straight ways go up and down',
    },
    {
      value: 'HEX_POINTY',
      label: 'Pointy top',
      text: 'Pointy top',
      icon: 'hex-pointy',
      title: 'A corner at the top: straight ways go left and right',
    },
  ];
  protected readonly terrains: readonly SegmentOption<NewTravelMap['terrain']>[] = [
    { value: 'SEA', label: 'Sea', text: 'Sea', title: 'All sea: paint the lands into it' },
    { value: 'PLAIN', label: 'Plain', text: 'Plain', title: 'All plain: paint the rest over it' },
  ];

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.asked++;
      this.letGo(this.picture());
    });
  }

  protected setColumns(columns: number): void {
    this.columns.set(columns);
    this.followPicture();
  }

  protected setShape(shape: HexShape): void {
    this.shape.set(shape);
    this.followPicture();
  }

  /** The picture chosen is a file, which is uploaded only once the map is made. */
  protected async takeFile(file: File): Promise<void> {
    await this.take(async () => ({
      ...(await imageSize(file)),
      url: URL.createObjectURL(file),
      file,
      imageId: null,
    }));
  }

  protected async takeImage(imageId: string): Promise<void> {
    await this.take(async () => {
      const url = this.store.imageUrl(imageId);
      return { ...(await imageSizeFromUrl(url)), url, file: null, imageId };
    });
  }

  private async take(load: () => Promise<PaintedOver>): Promise<void> {
    const asked = ++this.asked;
    try {
      const picture = await load();
      if (asked === this.asked) {
        this.usePicture(picture);
      } else {
        this.letGo(picture);
      }
    } catch (e) {
      if (asked === this.asked) {
        this.problem.set(failure('use the picture', e));
      }
    }
  }

  protected usePicture(picture: PaintedOver | null): void {
    this.letGo(this.picture());
    this.problem.set(null);
    this.picture.set(picture);
    this.rowsTyped.set(false);
    this.followPicture();
  }

  private letGo(picture: PaintedOver | null): void {
    if (picture?.file) {
      URL.revokeObjectURL(picture.url);
    }
  }

  /** How many hexes down the picture's proportions give; null without one. */
  private rowsWanted(): number | null {
    const picture = this.picture();
    const columns = this.columns();
    return picture && Number.isInteger(columns) && columns > 0
      ? rowsFor(this.shape(), columns, picture)
      : null;
  }

  private followPicture(): void {
    const down = this.rowsWanted();
    if (down !== null && !this.rowsTyped()) {
      this.rows.set(Math.max(MIN_SIDE, Math.min(this.limits().travelMapHexes, down)));
    }
  }

  protected async confirm(): Promise<void> {
    if (!this.sized() || this.uploading()) {
      return;
    }
    const wanted = {
      name: this.name().trim(),
      travel: {
        columns: this.columns(),
        rows: this.rows(),
        shape: this.shape(),
        terrain: this.terrain(),
      },
    };
    const picture = this.picture();
    if (!picture) {
      this.confirmed.emit(wanted);
      return;
    }
    const asked = this.asked;
    this.uploading.set(true);
    this.problem.set(null);
    try {
      const imageId =
        picture.imageId ??
        (await this.pictures.upload(
          picture.file!,
          'BACKGROUND',
          (original, small) => this.travel.swapPicture(small, original),
          { large: LARGE_MAP_BYTES },
        ));
      if (asked === this.asked) {
        const grid = new LandGrid(wanted.travel.shape, wanted.travel.columns, wanted.travel.rows);
        this.confirmed.emit({
          name: wanted.name,
          travel: { ...wanted.travel, picture: pictureOver(grid, imageId, picture) },
        });
      }
    } catch (e) {
      this.problem.set(uploadFailure('picture', e));
    } finally {
      this.uploading.set(false);
    }
  }
}
