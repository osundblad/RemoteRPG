import { inject, Injectable, InjectionToken } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { PictureUploads } from '../uploads/picture-uploads.service';
import { shrinkPicture, tokenPictureSize } from './shrink-picture';

/** What makes a picture smaller ({@link shrinkPicture}), which a spec stands in for, as it needs a real browser. */
export const PICTURE_SHRINKER = new InjectionToken('PICTURE_SHRINKER', {
  providedIn: 'root',
  factory: () => shrinkPicture,
});

/** The largest file that may be used as it was: one larger is always made smaller, when it can be. */
export const MAX_ORIGINAL_BYTES = 2 * 1024 * 1024;

/**
 * Uploads pictures for tokens (PCs, NPCs, creatures, the party on a travel map), made smaller in the browser first, to
 * the size the campaign has for them: everybody at the table loads each one.
 */
@Injectable({ providedIn: 'root' })
export class TokenUploads {
  private readonly store = inject(BoardStore);
  private readonly pictures = inject(PictureUploads);
  private readonly shrink = inject(PICTURE_SHRINKER);

  /**
   * Uploads the picture and gives its id. When it was made smaller, a notice says so, with a button for the original
   * unless that is too large: it is uploaded then, and {@code useOriginal} puts it ({@code original}) where the
   * smaller one ({@code small}) still is.
   */
  async upload(
    file: File,
    useOriginal: (original: string, small: string) => void,
  ): Promise<string> {
    const campaign = this.store.requireSessionId();
    const { imageId, bytes } = await this.uploadQuietly(file, campaign);
    if (bytes !== null) {
      this.pictures.tell(
        file,
        bytes,
        campaign,
        () =>
          this.pictures.putBack(file, 'TOKEN', campaign, (original) =>
            useOriginal(original, imageId),
          ),
        { most: MAX_ORIGINAL_BYTES },
      );
    }
    return imageId;
  }

  /**
   * Uploads one of many pictures, telling nothing: its id, and how large it was made, or null when it is as it was. It
   * is for the {@code campaign} it was chosen in alone: it fails when that has been left meanwhile.
   */
  async uploadQuietly(
    file: File,
    campaign: string,
  ): Promise<{ imageId: string; bytes: number | null }> {
    this.pictures.requireStillIn(campaign);
    const size = tokenPictureSize(this.store.board()?.settings?.tokenPictureSize);
    const small = await this.shrink(file, size);
    const imageId = await this.pictures.send(small ?? file, 'TOKEN', campaign);
    return { imageId, bytes: small?.size ?? null };
  }
}
