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
    const campaign = this.store.requireSessionId();
    const { imageId, bytes } = await this.uploadQuietly(file, campaign);
    if (bytes !== null) {
      this.notices.info(
        `Picture made smaller: ${fileSize(file.size)} to ${fileSize(bytes)}.`,
        file.size > MAX_ORIGINAL_BYTES
          ? undefined
          : {
              label: 'Use the original',
              run: () =>
                void this.putBack(file, campaign, (original) => useOriginal(original, imageId)),
            },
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
    this.requireStillIn(campaign);
    const size = tokenPictureSize(this.store.board()?.settings?.tokenPictureSize);
    const small = await this.shrink(file, size);
    const imageId = await this.uploadTo(campaign, small ?? file);
    return { imageId, bytes: small?.size ?? null };
  }

  private async putBack(
    file: File,
    campaign: string,
    use: (original: string) => void,
  ): Promise<void> {
    try {
      use(await this.uploadTo(campaign, file));
    } catch (e) {
      this.notices.error(uploadFailure('picture', e));
    }
  }

  /** Uploads the file to the campaign, which has to be the one the tab is in, also once the picture is there. */
  private async uploadTo(campaign: string, file: File): Promise<string> {
    this.requireStillIn(campaign);
    const imageId = await this.images.uploadImage(file, 'TOKEN');
    this.requireStillIn(campaign);
    return imageId;
  }

  /** Making a picture smaller takes a while, and a notice outlives its page: another campaign may be open by then. */
  private requireStillIn(campaign: string): void {
    if (this.store.me()?.sessionId !== campaign) {
      throw new Error('the campaign it was chosen in is no longer open');
    }
  }
}
