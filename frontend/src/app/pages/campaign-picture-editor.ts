import { Component, computed, inject } from '@angular/core';
import { ImageSelector } from '../board/image-selector';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { CampaignImages } from '../core/commands/campaign-images';
import { ImageInfo } from '../core/models';
import { PictureUploads } from '../uploads/picture-uploads.service';
import { RetryingPicture } from '../ui/retrying-picture';
import { valueOf } from '../ui/dom-events';
import { SaveRun } from '../ui/save-run';

/** How large the picture shows here, in pixels (the server's nearest small copy). */
const PREVIEW_SIZE = 256;

/** What a picture is chosen for here. */
const CAMPAIGN_PICTURE = 'campaign';

/**
 * GM: the campaign's picture, shown with it on the home page of everybody in it: the picture of one of its maps, or
 * another picture (uploaded, one of the campaign's, or from the library); the trash can takes it away.
 */
@Component({
  selector: 'app-campaign-picture-editor',
  imports: [ImageSelector, RetryingPicture],
  template: `
    <h2 id="picture-heading">Picture</h2>
    <p class="hint">
      Shown with the campaign on the home page of everybody in it, also when it is the picture of a
      map the players have not been shown.
    </p>
    <div class="row">
      @if (currentId(); as id) {
        <img
          class="preview"
          [appPicture]="imageUrl(id, previewSize)"
          alt="The campaign's picture"
        />
      } @else {
        <div class="preview none">No picture</div>
      }
      <div class="choices">
        @if (mapsWithPictures().length) {
          <label class="field">
            <span>Use the picture of a map</span>
            <select
              aria-label="Use the picture of a map"
              [disabled]="saveRun.saving()"
              (change)="chooseMap($event)"
            >
              <option value="">Choose a map...</option>
              @for (map of mapsWithPictures(); track map.id) {
                <option [value]="map.mapImageId" [selected]="map.mapImageId === currentId()">
                  {{ map.name }}
                </option>
              }
            </select>
          </label>
        }
        <app-image-selector
          title="Or another picture"
          imageType="BACKGROUND"
          [loadImages]="loadImages"
          [imageUrl]="imageUrl"
          [currentImageId]="currentId()"
          [clearable]="!!currentId()"
          (fileChosen)="upload($event)"
          (imageChosen)="choose($event.id)"
          (cleared)="choose(null)"
        />
      </div>
    </div>
    @if (saveRun.error(); as error) {
      <p class="problem" role="alert">{{ error }}</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    h2 {
      margin: 0;
      font-size: var(--text-lg);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-lg);
      align-items: flex-start;
    }
    .preview {
      width: 10rem;
      height: 6.25rem;
      object-fit: cover;
      border-radius: var(--radius);
      border: 1px solid var(--border);
      flex: none;
    }
    .preview.none {
      display: grid;
      place-items: center;
      background: var(--panel-sunken);
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .choices {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      flex: 1 1 18rem;
      min-width: 0;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
  `,
})
export class CampaignPictureEditor {
  private readonly store = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);
  private readonly campaignImages = inject(CampaignImages);
  private readonly pictures = inject(PictureUploads);

  protected readonly previewSize = PREVIEW_SIZE;
  protected readonly saveRun = new SaveRun();

  /** The picture as saved for the campaign. */
  protected readonly currentId = computed(
    () => this.store.board()?.settings.campaignImageId ?? null,
  );
  /** The campaign's maps that have a picture, in their order. */
  protected readonly mapsWithPictures = computed(() =>
    (this.store.board()?.maps ?? []).filter((map) => !!map.mapImageId),
  );

  protected readonly loadImages = (): Promise<ImageInfo[]> =>
    this.campaignImages.listBackgroundImages();
  protected readonly imageUrl = (id: string, size?: number): string =>
    this.store.imageUrl(id, size);

  protected chooseMap(event: Event): void {
    const imageId = valueOf(event);
    if (imageId) {
      void this.choose(imageId);
    }
  }

  /** Makes the image the campaign's picture, or (null) takes it away. */
  protected async choose(imageId: string | null): Promise<void> {
    this.pictures.choose(CAMPAIGN_PICTURE); // counts over one still being uploaded
    await this.saveRun.run(
      () => this.campaignCommands.setCampaignPicture(imageId),
      'Could not save the picture.',
    );
  }

  /** Uploads the file as one of the campaign's pictures, and makes it the campaign's picture. */
  protected async upload(file: File): Promise<void> {
    await this.saveRun.run(async () => {
      const imageId = await this.pictures.uploadFor(
        this.pictures.choose(CAMPAIGN_PICTURE),
        file,
        'BACKGROUND',
        async (original, small) => {
          const still = this.currentId() === small;
          if (still) {
            await this.campaignCommands.setCampaignPicture(original);
          }
          return still;
        },
        { onBoard: false },
      );
      if (imageId) {
        await this.campaignCommands.setCampaignPicture(imageId);
      }
    }, 'Could not upload the picture.');
  }
}
