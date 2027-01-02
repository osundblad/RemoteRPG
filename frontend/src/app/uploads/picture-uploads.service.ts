import { inject, Injectable, InjectionToken } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { LimitsService } from '../core/limits';
import { ImageType } from '../core/models';
import { uploadFailure } from '../core/upload-failure';
import { lightenPicture, shrinkPicture, tokenPictureSize } from '../tokens/shrink-picture';
import { fileSize } from '../ui/file-size';
import { NoticeService } from '../ui/notices';

/** What makes a picture's file smaller ({@link lightenPicture}), which a spec stands in for: it needs a real browser. */
export const PICTURE_LIGHTENER = new InjectionToken('PICTURE_LIGHTENER', {
  providedIn: 'root',
  factory: () => lightenPicture,
});

/** What makes a token's picture smaller ({@link shrinkPicture}), which a spec stands in for as well. */
export const PICTURE_SHRINKER = new InjectionToken('PICTURE_SHRINKER', {
  providedIn: 'root',
  factory: () => shrinkPicture,
});

/** The largest file a token may use as it was: one larger is always made smaller, when it can be. */
export const MAX_ORIGINAL_BYTES = 2 * 1024 * 1024;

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
  /** A file larger than this is made smaller; a token's always is, to the size the campaign has for them. */
  large?: number;
  /** What it is for is on the board, and is sent back whole with its picture: only from a board that is current. */
  onBoard?: boolean;
}

/** How a picture came to be put in its place. */
export interface PutPicture {
  /** Whether nothing else was chosen for the place since: asked again after each wait. */
  isLatest: () => boolean;
  /** The file uploaded for it, when there is one. */
  file?: File;
}

/**
 * Something that has a picture, which can be another one or none: a token, an object, a handout, the campaign. It says
 * what its picture is and how to change it; {@link PictureUploads} sees to the rest, the same for all.
 */
export interface PicturePlace extends UploadOptions {
  /** What tells it from every other in the campaign. */
  key: string;
  type: ImageType;
  /** The picture it has now, null for none; undefined when it is not there (any more). */
  now: () => string | null | undefined;
  /** Gives it a picture, or none; false when it did not, as another was chosen while this waited for something. */
  put: (imageId: string | null, how: PutPicture) => unknown;
  /** Puts the original in place of the smaller one; left out, that is done while the picture is the smaller one. */
  useOriginal?: UseOriginal;
}

/**
 * Uploads every picture. It is made smaller in the browser first, as everybody at the table loads each one: a token's to
 * the size the campaign has for them, any other's when its file is large, with as many pixels as it had, so that what
 * was lined up with it still is.
 *
 * Something that has a picture already, or could, is a {@link PicturePlace}: {@link uploadTo} gives it a file's picture
 * and {@link set} one the campaign has, or none. Of several chosen for one place the latest counts, whichever is ready
 * first; what was chosen in a campaign stays in it; and nothing is sent from a board that is not as the server has it.
 * {@link upload} is for what has yet to be made.
 */
@Injectable({ providedIn: 'root' })
export class PictureUploads {
  private readonly store = inject(BoardStore);
  private readonly images = inject(CampaignImages);
  private readonly notices = inject(NoticeService);
  private readonly limits = inject(LimitsService);
  private readonly lighten = inject(PICTURE_LIGHTENER);
  private readonly shrink = inject(PICTURE_SHRINKER);

  /**
   * The latest choice of a picture for each thing that has one, by campaign. Kept here, as an upload goes on when its
   * page is left.
   */
  private readonly latestChoice = new Map<string, symbol>();
  /** The originals uploaded but not put in place yet, as the board was not loaded: where each was sent, and its id. */
  private readonly waiting = new WeakMap<File, { to: string; imageId: string }>();

  /** The files that are to be uploaded as they are: the user chose their size. */
  private readonly asTheyAre = new WeakSet<File>();

  /**
   * Why a picture of so many bytes, in a size the user chose, is too large for its kind, or for who uploads it; null
   * when it is not.
   */
  refusal(type: ImageType, bytes: number): string | null {
    return type === 'TOKEN' && bytes > MAX_ORIGINAL_BYTES
      ? `A token's picture can be at most ${fileSize(MAX_ORIGINAL_BYTES)}`
      : this.refusedByServer(bytes);
  }

  /** Why the server takes no picture of so many bytes from this user, or null; it takes smaller ones from players. */
  refusedByServer(bytes: number): string | null {
    return (
      (this.store.me()?.role === 'PLAYER'
        ? this.limits.sizeProblem('playerPictureBytes', bytes)
        : null) ?? this.limits.sizeProblem('uploadBytes', bytes)
    );
  }

  /** Notes that the user has chosen how large the file is to be, so that it is not made smaller. */
  takeAsItIs(file: File): void {
    this.asTheyAre.add(file);
  }

  /**
   * Notes a choice of a picture, or of none, for a thing ({@code place}); what it gives tells whether it is still the
   * latest. One that fails does not bring back the one before: the user gave that up, and the server may have done what
   * failed here.
   */
  choose(place: string): () => boolean {
    this.latestChoice.set(this.inCampaign(place), Symbol());
    return this.sameChoice(place);
  }

  /** Tells whether the latest choice for a thing is still the one of now, without making one. */
  sameChoice(place: string): () => boolean {
    const key = this.inCampaign(place);
    const choice = this.latestChoice.get(key);
    return () => this.latestChoice.get(key) === choice;
  }

  private inCampaign(place: string): string {
    return `${this.store.me()?.sessionId} ${place}`;
  }

  /** Gives the place a picture the campaign has, or none: that counts over one still being uploaded for it. */
  set(place: PicturePlace, imageId: string | null): unknown {
    return place.put(imageId, { isLatest: this.choose(place.key) });
  }

  /**
   * Uploads the picture and gives it to the place, unless another picture, or none, was chosen for that meanwhile,
   * which is told. When it was made smaller, a notice says so, with a button for the original. Fails when the picture
   * could not be uploaded, the campaign has been left, or the board is not as the server has it.
   */
  async uploadTo(place: PicturePlace, file: File): Promise<void> {
    const { key, type, onBoard = true } = place;
    const campaign = this.store.requireSessionId();
    const isLatest = this.choose(key);
    const small = await this.smaller(file, type, campaign, place.large);
    const imageId = isLatest() ? await this.send(small ?? file, type, campaign) : null;
    if (!imageId || !isLatest()) {
      this.tellGivenUp(file);
      return;
    }
    if (onBoard) {
      this.requireCurrentBoard();
    }
    if (place.now() === undefined) {
      return;
    }
    if ((await place.put(imageId, { isLatest, file })) === false) {
      this.tellGivenUp(file);
      return;
    }
    if (small) {
      this.offer(file, small, type, campaign, onBoard, () => {
        // From the press on, not from when the smaller one was put there: a later choice that failed changed nothing.
        const unchanged = this.sameChoice(key);
        return async (original) => {
          if (!unchanged()) {
            return false;
          }
          if (place.useOriginal) {
            return place.useOriginal(original, imageId);
          }
          const how = { isLatest: unchanged, file };
          return place.now() === imageId && (await place.put(original, how)) !== false;
        };
      });
    }
  }

  /**
   * Uploads a picture for something that is made once it is there, and gives its id. When it was made smaller, a notice
   * says so, with a button for the original: it is uploaded then, and {@code useOriginal} puts it in place.
   */
  async upload(
    file: File,
    type: ImageType,
    useOriginal: UseOriginal,
    { large, onBoard = true }: UploadOptions = {},
  ): Promise<string> {
    const campaign = this.store.requireSessionId();
    const small = await this.smaller(file, type, campaign, large);
    const imageId = await this.send(small ?? file, type, campaign);
    if (small) {
      this.offer(
        file,
        small,
        type,
        campaign,
        onBoard,
        () => (original) => useOriginal(original, imageId),
      );
    }
    return imageId;
  }

  /**
   * Uploads one of many pictures, for tokens unless another {@code type} is given, telling nothing: its id, and how
   * large it was made, or null when it is as it was. It is for the {@code campaign} it was chosen in alone: it fails
   * when that has been left meanwhile. {@code tokenSize} is the size the campaign has for tokens, where no board is
   * loaded that tells it.
   */
  async uploadQuietly(
    file: File,
    campaign: string,
    type: ImageType = 'TOKEN',
    tokenSize?: number,
  ): Promise<{ imageId: string; bytes: number | null }> {
    const large = type === 'BACKGROUND' ? LARGE_MAP_BYTES : LARGE_BYTES;
    const small = await this.smaller(file, type, campaign, large, tokenSize);
    const imageId = await this.send(small ?? file, type, campaign);
    return { imageId, bytes: small?.size ?? null };
  }

  /**
   * The picture as a smaller file, when it is to be and can be; null when it is to be sent as it is. It is for the
   * {@code campaign} it was chosen in: this fails when that has been left meanwhile.
   */
  async smaller(
    file: File,
    type: ImageType,
    campaign: string,
    large = LARGE_BYTES,
    tokenSize?: number,
  ): Promise<File | null> {
    this.requireStillIn(campaign);
    if (this.asTheyAre.has(file)) {
      return null;
    }
    const small = await (type === 'TOKEN'
      ? this.shrink(
          file,
          tokenPictureSize(tokenSize ?? this.store.board()?.settings?.tokenPictureSize),
        )
      : this.lighten(file, large));
    this.requireStillIn(campaign);
    return small;
  }

  /** Tells that the picture was made smaller; {@code use}, asked for at each press, puts the original in place. */
  private offer(
    file: File,
    small: File,
    type: ImageType,
    campaign: string,
    onBoard: boolean,
    use: () => (original: string) => boolean | Promise<boolean>,
  ): void {
    const most = type === 'TOKEN' ? MAX_ORIGINAL_BYTES : Infinity;
    this.tell(
      file,
      small.size,
      campaign,
      () => this.putBack(file, type, campaign, use(), onBoard),
      { most, onBoard },
    );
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
   * ({@code onBoard}) and that is not as the server has it ({@link BoardStore.boardIsCurrent}): what it shows would be
   * sent back with the picture, so nothing is changed then.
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

  /**
   * Uploads the file to the campaign, which has to be the one the tab is in, also once the picture is there: else this
   * fails with {@link StoredAfterLeaving}.
   */
  async send(file: File, type: ImageType, campaign: string): Promise<string> {
    this.requireStillIn(campaign);
    const imageId = await this.images.uploadImage(file, type);
    if (!this.stillIn(campaign)) {
      throw new StoredAfterLeaving(imageId);
    }
    return imageId;
  }

  /** What is sent back whole with its picture has to be as the server has it: asked again after a wait of its own. */
  requireCurrentBoard(): void {
    if (!this.store.boardIsCurrent()) {
      throw new Error(
        this.store.viewAsPlayers()
          ? 'Player view was on just then. Leave it and choose the picture again'
          : 'the board was not loaded just then. Choose the picture again',
      );
    }
  }

  /** Making a picture smaller takes a while, and a notice outlives its page: another campaign may be open by then. */
  requireStillIn(campaign: string): void {
    if (!this.stillIn(campaign)) {
      throw new Error(NO_LONGER_OPEN);
    }
  }

  private stillIn(campaign: string): boolean {
    return this.store.me()?.sessionId === campaign;
  }
}

const NO_LONGER_OPEN = 'the campaign it was chosen in is no longer open';

/** The tab left the campaign while the picture was sent: the campaign has it, but nothing may be done with it here. */
export class StoredAfterLeaving extends Error {
  constructor(readonly imageId: string) {
    super(NO_LONGER_OPEN);
  }
}

/** What a map's picture is chosen for (see {@link PictureUploads.choose}). */
export function pictureOfMap(mapId: string | undefined): string {
  return `map ${mapId}`;
}
