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
  /** The campaign it was chosen in; the one open now unless something was waited for since. */
  campaign?: string;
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
   * The latest choice of a picture for each thing that has one, by campaign. Kept here, as an upload goes on when its
   * page is left.
   */
  private readonly latestChoice = new Map<string, symbol>();
  /** The originals uploaded but not put in place yet, as the board was not loaded: where each was sent, and its id. */
  private readonly waiting = new WeakMap<File, { to: string; imageId: string }>();

  /**
   * Notes a choice of a picture, or of none, for a thing ({@code place}); what it gives tells whether it is still the
   * latest. One that fails does not bring back the one before: the user gave that up, and the server may have done what
   * failed here.
   */
  choose(place: string): () => boolean {
    const key = `${this.store.me()?.sessionId} ${place}`;
    const choice = Symbol();
    this.latestChoice.set(key, choice);
    return () => this.latestChoice.get(key) === choice;
  }

  /**
   * Uploads the picture and gives its id. When a file larger than {@code large} was made smaller, a notice says so, with
   * a button for the original: it is uploaded then, and {@code useOriginal} puts it in place.
   */
  async upload(
    file: File,
    type: ImageType,
    useOriginal: UseOriginal,
    options: UploadOptions = {},
  ): Promise<string> {
    return (await this.uploadWhile(() => true, file, type, useOriginal, options))!;
  }

  /**
   * As {@link upload}, for a thing that is there already, while the choice ({@link choose}, made before anything was
   * waited for) is the latest: null when another picture, or none, was chosen for it meanwhile. Fails when the thing is on a board that is not as the server has it.
   */
  async uploadFor(
    isLatest: () => boolean,
    file: File,
    type: ImageType,
    useOriginal: UseOriginal,
    options: UploadOptions = {},
  ): Promise<string | null> {
    return this.uploadWhile(isLatest, file, type, useOriginal, options, () => {
      if ((options.onBoard ?? true) && !this.store.boardIsCurrent()) {
        throw new Error('the board was not loaded just then. Choose the picture again');
      }
    });
  }

  private async uploadWhile(
    isLatest: () => boolean,
    file: File,
    type: ImageType,
    useOriginal: UseOriginal,
    {
      large = LARGE_BYTES,
      onBoard = true,
      campaign = this.store.requireSessionId(),
    }: UploadOptions,
    check: () => void = () => undefined,
  ): Promise<string | null> {
    const small = await this.lighter(file, large, campaign);
    if (!isLatest()) {
      this.tellGivenUp(file);
      return null;
    }
    const imageId = await this.send(small ?? file, type, campaign);
    if (!isLatest()) {
      this.tellGivenUp(file);
      return null;
    }
    check();
    if (small) {
      this.tell(
        file,
        small.size,
        campaign,
        () =>
          this.putBack(file, type, campaign, (original) => useOriginal(original, imageId), onBoard),
        { onBoard },
      );
    }
    return imageId;
  }

  /**
   * The picture as a smaller file, when its own is larger than {@code large} and can be; null when it is to be sent as
   * it is. It is for the {@code campaign} it was chosen in: this fails when that has been left meanwhile.
   */
  async lighter(file: File, large: number, campaign: string): Promise<File | null> {
    this.requireStillIn(campaign);
    const small = await this.lighten(file, large);
    this.requireStillIn(campaign);
    return small;
  }

  /** Says that an upload was not used for a later choice: that one may have failed, and nothing else would tell. */
  tellGivenUp(file: File): void {
    this.notices.info(`${file.name} was not used, as something else was chosen after it.`);
  }

  /**
   * Says that the picture was made smaller, with a button that puts the original back ({@code putBack}), unless that is
   * larger than {@code most} or than the server takes. Once the {@code campaign} it was chosen in has been left, the
   * button says that instead. It stays while the original cannot be put on the board ({@code onBoard}).
   */
  tell(
    file: File,
    bytes: number,
    campaign: string,
    putBack: () => Promise<boolean>,
    { most = Infinity, onBoard = false } = {},
  ): void {
    const offered = file.size <= most && !this.limits.sizeProblem('uploadBytes', file.size);
    const say = (text: string) =>
      this.notices.info(
        text,
        offered ? { label: 'Use the original', run: () => void run() } : undefined,
      );
    const run = async () => {
      try {
        this.requireStillIn(campaign);
      } catch (e) {
        this.notices.error(uploadFailure('picture', e));
        return;
      }
      if ((onBoard && !this.store.boardIsCurrent()) || !(await putBack())) {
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
      const to = `${campaign} ${type}`;
      const before = this.waiting.get(file);
      const original = before?.to === to ? before.imageId : await this.send(file, type, campaign);
      if (onBoard && !this.store.boardIsCurrent()) {
        this.waiting.set(file, { to, imageId: original });
        return false;
      }
      this.waiting.delete(file);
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

/** What a map's picture is chosen for (see {@link PictureUploads.choose}). */
export function pictureOfMap(mapId: string | undefined): string {
  return `map ${mapId}`;
}
