import { HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { tap } from 'rxjs';
import { apiError } from './api-error';

/**
 * The server's limits as this build knows them, which the pages go by until the server has told its own. They are
 * those of {@code Limit} on the server, by the same keys, one to a line: its LimitsInFrontendTests reads them here and
 * fails when the two differ.
 */
export const BUILT_IN_LIMITS = {
  // Characters
  campaignNameLength: 100,
  displayNameLength: 50,
  sessionNoteLength: 200,
  mapNameLength: 50,
  tokenNameLength: 50,
  objectNameLength: 50,
  floorNameLength: 50,
  descriptionLength: 2_000,
  partyNameLength: 60,
  titleLength: 100,
  noteTextLength: 10_000,
  diceLength: 200,
  creatureNameLength: 40,
  creatureFormLength: 20_000,
  tableNameLength: 100,
  projectDescriptionLength: 2_000,
  tableRows: 2_000,
  pictureNameLength: 100,
  labelLength: 50,
  // How many
  membersPerCampaign: 100,
  mapsPerCampaign: 20,
  handoutsPerCampaign: 200,
  clocksPerCampaign: 100,
  creaturesPerCampaign: 200,
  projectsPerUser: 100,
  tablesPerProject: 1_000,
  formsPerProject: 1_000,
  mapSquares: 200,
  travelMapHexes: 100,
  tokensPerMap: 500,
  tokensPerPlayer: 10,
  objectsPerMap: 500,
  lightsPerMap: 500,
  darknessPerMap: 500,
  lightsTimesDarkness: 10_000,
  wallsPerMap: 2_000,
  floorsPerMap: 500,
  notesPerMap: 200,
  sitesPerMap: 200,
  drawingsPerMap: 5_000,
  playerDrawingsPerMap: 1_000,
  labelsInLibrary: 500,
  libraryPicturesPerChange: 500,
  libraryPicturesPerDownload: 50,
  // Bytes
  libraryPictureBytes: 20_971_520,
  playerPictureBytes: 10_485_760,
  uploadBytes: 104_857_600,
  projectBytes: 20_971_520,
  campaignTableBytes: 20_971_520,
};

/**
 * How many days what was deleted waits in the trash, unless the server is configured otherwise: told with the limits,
 * but nobody changes them while the server runs. Those of {@code TrashTimes} on the server, compared as the limits are.
 */
export const BUILT_IN_TRASH_DAYS = {
  campaignTrashDays: 30,
  libraryTrashDays: 7,
};

/** The days in the trash by what was deleted. */
export type TrashDays = Readonly<typeof BUILT_IN_TRASH_DAYS>;

/** "1 day", "30 days". */
export function daysText(days: number): string {
  return `${days} day${days === 1 ? '' : 's'}`;
}

/** Every limit by its key; what each one limits is said at {@code Limit} on the server. */
export type Limits = Readonly<Record<keyof typeof BUILT_IN_LIMITS, number>>;

/**
 * How a refusal begins for a limit on how many of a thing something has, and what one and several are called. The same
 * words as at {@code Limit} on the server, one limit to a line: its LimitsInFrontendTests compares them.
 */
const COUNTED = {
  membersPerCampaign: ['This campaign', 'participant', 'participants'],
  mapsPerCampaign: ['This campaign', 'map', 'maps'],
  handoutsPerCampaign: ['This campaign', 'handout', 'handouts'],
  clocksPerCampaign: ['This campaign', 'clock', 'clocks'],
  creaturesPerCampaign: ['This campaign', 'creature', 'creatures'],
  tokensPerMap: ['This map', 'token', 'tokens'],
  tokensPerPlayer: ['You', 'token on this map', 'tokens on this map'],
  objectsPerMap: ['This map', 'object', 'objects'],
  lightsPerMap: ['This map', 'light', 'lights'],
  darknessPerMap: ['This map', 'area of darkness', 'areas of darkness'],
  wallsPerMap: ['This map', 'wall', 'walls'],
  floorsPerMap: ['This map', 'floor', 'floors'],
  notesPerMap: ['This map', 'note', 'notes'],
  sitesPerMap: ['This map', 'site', 'sites'],
  drawingsPerMap: ['This map', 'drawing', 'drawings'],
  playerDrawingsPerMap: ['This map', 'drawing by players', 'drawings by players'],
  labelsInLibrary: ['The library', 'label', 'labels'],
  projectsPerUser: ['You', 'table project', 'table projects'],
  tablesPerProject: ['This project', 'table', 'tables'],
  formsPerProject: ['This project', 'form or hit location table', 'forms and hit location tables'],
} as const satisfies Partial<Record<keyof Limits, readonly [string, string, string]>>;

/** A limit on how many of a thing something has. */
export type CountLimit = keyof typeof COUNTED;

/** A limit on how long a text is. */
export type LengthLimit = Extract<keyof Limits, `${string}Length`>;

/** A limit on how large a file is. */
export type SizeLimit = Extract<keyof Limits, `${string}Bytes`>;

/** Whether the limit is on how many of a thing something has. */
export function isCountLimit(limit: keyof Limits): limit is CountLimit {
  return Object.hasOwn(COUNTED, limit);
}

/** Why {@code more} things find no room beside the {@code present} when there can be {@code most}, or null. */
export function noRoom(
  limit: CountLimit,
  most: number,
  present: number,
  more: number,
): string | null {
  if (more <= 0 || present + more <= most) {
    return null;
  }
  const [whose, one, several] = COUNTED[limit];
  const [it, itHas] = whose === 'You' ? ['you', 'you have'] : ['it', 'it has'];
  const has = `${whose} ${whose === 'You' ? 'have' : 'has'} ${present} ${present === 1 ? one : several}`;
  if (present === most) {
    return `${has}, the most ${it} can have`;
  }
  return `${has} and can have at most ${most}${
    present > most ? ` now; those ${itHas} stay` : `, so ${more} more are too many`
  }`;
}

const MEGABYTE = 1024 * 1024;

/** The whole megabytes in {@code bytes}, as limits are told. */
export function megabytes(bytes: number): number {
  return Math.floor(bytes / MEGABYTE);
}

/** The megabytes in {@code bytes}, rounded up to a tenth: what is above a limit never reads as the limit. */
export function megabytesUp(bytes: number): number {
  return Math.ceil((bytes * 10) / MEGABYTE) / 10;
}

/** What is said of a picture larger than {@code most} bytes, as the server says it. */
export function pictureTooLarge(most: number): string {
  return `A picture can be at most ${megabytes(most)} MB`;
}

/**
 * The built-in limits with those the server told in their place. What is no limit (less than 1, which none can be set
 * to) is passed over, so a server newer
 * or older than the page, or an answer that is something else, leaves every limit a number to go by.
 */
export function limitsFrom(answer: unknown): Limits {
  return toldOver(BUILT_IN_LIMITS, answer);
}

/** The days in the trash, as {@link limitsFrom} reads the limits. */
export function trashDaysFrom(answer: unknown): TrashDays {
  return toldOver(BUILT_IN_TRASH_DAYS, answer);
}

function toldOver<K extends string>(
  builtIn: Readonly<Record<K, number>>,
  answer: unknown,
): Record<K, number> {
  const told = (typeof answer === 'object' && answer !== null ? answer : {}) as Record<
    string,
    unknown
  >;
  const values: Record<K, number> = { ...builtIn };
  for (const key of Object.keys(builtIn) as K[]) {
    const value = Object.hasOwn(told, key) ? told[key] : null;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1) {
      values[key] = value;
    }
  }
  return values;
}

/** How long the limits asked for are taken for the server's own, however many changes it refuses meanwhile. */
const FRESH_MS = 5_000;

/**
 * The server's limits: how long a name may be, how much a map or the image library holds. The app asks for them as it
 * starts, when a limit refuses something, and when it looks for a new version ({@link refresh}); until they come, and
 * when they do not, the built-in ones hold.
 *
 * A page asks it what is wrong with a text, a number of things or a file before it sends them: null when nothing is,
 * else why not, for the user, in the words of the server ({@code Limits}), which checks everything it is sent all the
 * same.
 */
@Injectable({ providedIn: 'root' })
export class LimitsService {
  private readonly told = signal<Limits>(BUILT_IN_LIMITS);
  readonly limits = this.told.asReadonly();
  private readonly toldTrashDays = signal<TrashDays>(BUILT_IN_TRASH_DAYS);
  /** How many days what was deleted can be restored from the trash. */
  readonly trashDays = this.toldTrashDays.asReadonly();
  private asked = 0;

  /**
   * Why {@code text} is too long ("{@code what} can be at most 50 characters"), or null. One no longer than
   * {@code before}, the text it takes the place of, may stay: it was written when more was taken.
   */
  lengthProblem(limit: LengthLimit, what: string, text: string, before = ''): string | null {
    const most = this.limits()[limit];
    return text.length > most && text.length > before.length
      ? `${what} can be at most ${most} characters`
      : null;
  }

  /**
   * Why {@code more} things find no room beside the {@code present}, or null. Adding nothing always finds room, also
   * where there is more than can be now.
   */
  roomProblem(limit: CountLimit, present: number, more: number): string | null {
    return noRoom(limit, this.limits()[limit], present, more);
  }

  /** Why a file of {@code bytes} is too large, or null. */
  sizeProblem(limit: SizeLimit, bytes: number): string | null {
    const most = this.limits()[limit];
    return bytes > most ? `A file can be at most ${megabytes(most)} MB` : null;
  }

  /**
   * Asks for the limits again, as they may have changed: one of them refused something the page let through, or it is
   * time to look whether one was raised, which no refusal tells (see AppVersionService). Not more often than every few
   * seconds.
   */
  async refresh(): Promise<void> {
    if (Date.now() - this.asked >= FRESH_MS) {
      await this.load();
    }
  }

  /**
   * Asks the server for its limits. Without the browser's cookies, as for the notices: they are the same for
   * everybody, and asking keeps no sign-in alive.
   */
  async load(): Promise<void> {
    this.asked = Date.now();
    try {
      const response = await fetch('/api/limits', { cache: 'no-store', credentials: 'omit' });
      if (response.ok) {
        const answer: unknown = await response.json();
        this.told.set(limitsFrom(answer));
        this.toldTrashDays.set(trashDaysFrom(answer));
      }
    } catch {
      // The server is away, or answered something else: the limits known so far hold.
    }
  }
}

/** Asks for the limits again when the server says that one of them refused something. */
export const limitsInterceptor: HttpInterceptorFn = (request, next) => {
  const limits = inject(LimitsService);
  return next(request).pipe(
    tap({
      error: (e: unknown) => {
        if (apiError(e)?.limit) {
          void limits.refresh();
        }
      },
    }),
  );
};
