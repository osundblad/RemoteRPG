import { Injectable, signal } from '@angular/core';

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
  pictureNameLength: 100,
  labelLength: 50,
  // How many
  membersPerCampaign: 100,
  mapsPerCampaign: 20,
  handoutsPerCampaign: 200,
  clocksPerCampaign: 100,
  creaturesPerCampaign: 200,
  mapSquares: 200,
  travelMapHexes: 100,
  tokensPerMap: 500,
  tokensPerPlayer: 10,
  objectsPerMap: 500,
  wallsPerMap: 2_000,
  floorsPerMap: 500,
  notesPerMap: 200,
  drawingsPerMap: 5_000,
  playerDrawingsPerMap: 1_000,
  labelsInLibrary: 500,
  libraryPicturesPerChange: 500,
  libraryPicturesPerDownload: 50,
  // Bytes
  libraryPictureBytes: 20_971_520,
  playerPictureBytes: 10_485_760,
  uploadBytes: 104_857_600,
};

/** Every limit by its key; what each one limits is said at {@code Limit} on the server. */
export type Limits = Readonly<Record<keyof typeof BUILT_IN_LIMITS, number>>;

/**
 * The built-in limits with those the server told in their place. What is no limit is passed over, so a server newer
 * or older than the page, or an answer that is something else, leaves every limit a number to go by.
 */
export function limitsFrom(answer: unknown): Limits {
  const told = (typeof answer === 'object' && answer !== null ? answer : {}) as Record<
    string,
    unknown
  >;
  const limits: Record<keyof Limits, number> = { ...BUILT_IN_LIMITS };
  for (const key of Object.keys(BUILT_IN_LIMITS) as (keyof Limits)[]) {
    const value = Object.hasOwn(told, key) ? told[key] : null;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
      limits[key] = value;
    }
  }
  return limits;
}

/**
 * The server's limits: how long a name may be, how much a map or the image library holds. The app asks for them as it
 * starts; until they come, and when they do not, the built-in ones hold. They are for the pages to show and to keep
 * fields within; the server checks everything it is sent all the same.
 */
@Injectable({ providedIn: 'root' })
export class LimitsService {
  private readonly told = signal<Limits>(BUILT_IN_LIMITS);
  readonly limits = this.told.asReadonly();

  /**
   * Asks the server for its limits. Without the browser's cookies, as for the notices: they are the same for
   * everybody, and asking keeps no sign-in alive.
   */
  async load(): Promise<void> {
    try {
      const response = await fetch('/api/limits', { cache: 'no-store', credentials: 'omit' });
      if (response.ok) {
        this.told.set(limitsFrom(await response.json()));
      }
    } catch {
      // The server is away, or answered something else: the limits known so far hold.
    }
  }
}
