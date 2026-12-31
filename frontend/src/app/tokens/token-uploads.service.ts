import { inject, Injectable, InjectionToken } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { uploadFailure } from '../core/upload-failure';
import { fileSize } from '../ui/file-size';
import { NoticeService } from '../ui/notices';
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
  private readonly images = inject(CampaignImages);
  private readonly notices = inject(NoticeService);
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
    const { imageId, bytes } = await this.uploadQuietly(file);
    if (bytes !== null) {
      this.notices.info(
        `Picture made smaller: ${fileSize(file.size)} to ${fileSize(bytes)}.`,
        file.size > MAX_ORIGINAL_BYTES
          ? undefined
          : {
              label: 'Use the original',
              run: () => void this.putBack(file, (original) => useOriginal(original, imageId)),
            },
      );
    }
    return imageId;
  }

  /** Uploads one of many pictures, telling nothing: its id, and how large it was made, or null when it is as it was. */
  async uploadQuietly(file: File): Promise<{ imageId: string; bytes: number | null }> {
    const size = tokenPictureSize(this.store.board()?.settings?.tokenPictureSize);
    const small = await this.shrink(file, size);
    const imageId = await this.images.uploadImage(small ?? file, 'TOKEN');
    return { imageId, bytes: small?.size ?? null };
  }

  private async putBack(file: File, use: (original: string) => void): Promise<void> {
    try {
      use(await this.images.uploadImage(file, 'TOKEN'));
    } catch (e) {
      this.notices.error(uploadFailure('picture', e));
    }
  }
}
