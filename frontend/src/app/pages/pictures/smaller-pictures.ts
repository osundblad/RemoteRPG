import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../../core/admin-api.service';
import { CampaignPicture } from '../../core/models';
import { tokenPictureSize } from '../../tokens/shrink-picture';
import { PICTURE_LIGHTENER, PICTURE_SHRINKER } from '../../uploads/picture-uploads.service';
import { shrinkingOf } from './pictures';

/** A picture with a smaller one in its place: the new one's id, and the sizes of both files. */
export interface SmallerPicture {
  imageId: string;
  before: number;
  after: number;
}

/**
 * Makes pictures a campaign has as small as a new upload would be, in the browser as those are, and has the server put
 * them in the originals' places.
 */
@Injectable({ providedIn: 'root' })
export class SmallerPictures {
  private readonly api = inject(AdminApiService);
  private readonly lighten = inject(PICTURE_LIGHTENER);
  private readonly shrink = inject(PICTURE_SHRINKER);

  /** Null when the picture would hardly get smaller, moves, or cannot be read here; it is left as it is then. */
  async make(
    campaignId: string,
    picture: CampaignPicture,
    tokenSize: number,
  ): Promise<SmallerPicture | null> {
    const file = await this.api.imageFile(campaignId, picture);
    const how = shrinkingOf(picture);
    const small = await (how === 'TOKEN'
      ? this.shrink(file, tokenPictureSize(tokenSize))
      : this.lighten(file, how.large));
    if (!small) {
      return null;
    }
    const { imageId } = await firstValueFrom(
      this.api.makeImageSmaller(campaignId, picture.id, small),
    );
    return { imageId, before: file.size, after: small.size };
  }
}
