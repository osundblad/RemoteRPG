import { inject, Injectable, InjectionToken } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { LimitsService } from '../core/limits';
import { ImageType } from '../core/models';
import { uploadFailure } from '../core/upload-failure';
import { lightenPicture } from '../tokens/shrink-picture';
import { fileSize } from '../ui/file-size';
import { NoticeService } from '../ui/notices';

/** What makes a picture's file smaller ({@link lightenPicture}), which a spec stands in for: it needs a real browser. */
export const PICTURE_LIGHTENER = new InjectionToken('PICTURE_LIGHTENER', {
  providedIn: 'root',
  factory: () => lightenPicture,
});

/** A picture's file larger than this is made smaller before it is uploaded. */
export const LARGE_BYTES = 1024 * 1024;
/** The same for a picture that is a whole map, which has more in it to see. */
export const LARGE_MAP_BYTES = 5 * 1024 * 1024;

/**
 * Puts the original picture ({@code original}) where the one made smaller ({@code small}) still is; gives whether it
 * still was anywhere.
 */
export type UseOriginal = (original: string, small: string) => boolean | Promise<boolean>;

/** Said when the original was asked for and the smaller picture is no longer where it was put. */
export const PICTURE_CHANGED_SINCE =
  'The picture has been changed since the upload, so it was left as it is.';

/** Said when the original is asked for in Player view, in which the board lacks what players do not see. */
export const LEAVE_PLAYER_VIEW = 'Leave Player view to use the original picture.';
/** Said when it is asked for while the board here is not as the server has it. */
export const BOARD_NOT_LOADED =
  'The board is being loaded. Use the original picture once it is there.';

/** How a picture is uploaded: what is large for it, and whether it is for something on the board. */
export interface UploadOptions {
  large?: number;
  onBoard?: boolean;
}

/**
 * Uploads pictures for everything but tokens (which have a size of their own, see TokenUploads): maps, objects, floors,
 * handouts and the campaign's picture. A large file is written anew in the browser first, with as many pixels as it
 * had, so that what was lined up with it still is: everybody at the table loads each one.
 */
@Injectable({ providedIn: 'root' })
export class PictureUploads {
  private readonly store = inject(BoardStore);
  private readonly images = inject(CampaignImages);
  private readonly notices = inject(NoticeService);
  private readonly limits = inject(LimitsService);
  private readonly lighten = inject(PICTURE_LIGHTENER);

  /**
   * Uploads the picture and gives its id. When a file larger than {@code large} was made smaller, a notice says so, with
   * a button for the original: it is uploaded then, and {@code useOriginal} puts it in place.
   */
  async upload(
    file: File,
    type: ImageType,
    useOriginal: UseOriginal,
    { large = LARGE_BYTES, onBoard = true }: UploadOptions = {},
  ): Promise<string> {
    const campaign = this.store.requireSessionId();
    const small = await this.lighter(file, large);
    const imageId = await this.send(small ?? file, type, campaign);
    if (small) {
      this.tell(
        file,
        small.size,
        () =>
          this.putBack(file, type, campaign, (original) => useOriginal(original, imageId), onBoard),
        { onBoard },
      );
    }
    return imageId;
  }

  /**
   * The picture as a smaller file, when its own is larger than {@code large} and can be; null when it is to be sent as
   * it is. It is for the campaign open now: this fails when that has been left meanwhile.
   */
  async lighter(file: File, large: number): Promise<File | null> {
    const campaign = this.store.requireSessionId();
    const small = await this.lighten(file, large);
    this.requireStillIn(campaign);
    return small;
  }

  /**
   * Says that the picture was made smaller, with a button that puts the original back ({@code putBack}), unless that is
   * larger than {@code most} or than the server takes. The button stays while the original cannot be put on the board
   * ({@code onBoard}).
   */
  tell(
    file: File,
    bytes: number,
    putBack: () => Promise<boolean>,
    { most = Infinity, onBoard = false } = {},
  ): void {
    const offered = file.size <= most && !this.limits.sizeProblem('uploadBytes', file.size);
    const say = (text: string) =>
      this.notices.info(
        text,
        offered ? { label: 'Use the original', run: () => void run() } : undefined,
      );
    const campaign = this.store.me()?.sessionId;
    const run = async () => {
      // Once the campaign has been left there is no board to wait for: putBack says so.
      const inCampaign = this.store.me()?.sessionId === campaign;
      if ((onBoard && inCampaign && !this.store.maySaveTexts()) || !(await putBack())) {
        say(this.store.viewAsPlayers() ? LEAVE_PLAYER_VIEW : BOARD_NOT_LOADED);
      }
    };
    say(`Picture made smaller: ${fileSize(file.size)} to ${fileSize(bytes)}.`);
  }

  /**
   * Uploads the original to the campaign it was chosen in and hands its id to {@code use}; says why when it cannot, and
   * when {@code use} gives false, that the picture has been changed since. Gives false when it is for the board
   * ({@code onBoard}) and that is not the GM's, or not as the server has it: what it shows would be sent back with the
   * picture, so nothing is changed then.
   */
  async putBack(
    file: File,
    type: ImageType,
    campaign: string,
    use: (original: string) => void | boolean | Promise<void | boolean>,
    onBoard = false,
  ): Promise<boolean> {
    try {
      const original = await this.send(file, type, campaign);
      if (onBoard && !this.store.maySaveTexts()) {
        return false;
      }
      if ((await use(original)) === false) {
        this.notices.info(PICTURE_CHANGED_SINCE);
      }
    } catch (e) {
      this.notices.error(uploadFailure('picture', e));
    }
    return true;
  }

  /** Uploads the file to the campaign, which has to be the one the tab is in, also once the picture is there. */
  async send(file: File, type: ImageType, campaign: string): Promise<string> {
    this.requireStillIn(campaign);
    const imageId = await this.images.uploadImage(file, type);
    this.requireStillIn(campaign);
    return imageId;
  }

  /** Making a picture smaller takes a while, and a notice outlives its page: another campaign may be open by then. */
  requireStillIn(campaign: string): void {
    if (this.store.me()?.sessionId !== campaign) {
      throw new Error('the campaign it was chosen in is no longer open');
    }
  }
}
