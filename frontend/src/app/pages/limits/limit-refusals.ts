import { CountLimit, LengthLimit, isCountLimit, noRoom } from '../../core/limits';
import { LimitKey } from './limit-texts';

/**
 * What a text that is too long is called to the user, who is told "Token label can be at most 50 characters". Where a
 * limit is on several texts, one of them. The server's own words: LimitsInFrontendTests looks each line up in its code.
 */
const TEXTS: Readonly<Record<Exclude<LengthLimit, 'creatureFormLength' | 'diceLength'>, string>> = {
  displayNameLength: 'Name',
  campaignNameLength: 'Campaign name',
  sessionNoteLength: 'A note',
  mapNameLength: 'Map name',
  tokenNameLength: 'Token label',
  objectNameLength: 'Object name',
  floorNameLength: 'Floor name',
  descriptionLength: 'Description',
  partyNameLength: "The party's name",
  titleLength: 'Note title',
  noteTextLength: 'Note text',
  creatureNameLength: 'Creature names',
  tableNameLength: 'A table name',
  projectDescriptionLength: "A project's description",
  pictureNameLength: 'Image name',
  labelLength: "A label's name",
};

/** What the server adds to a refusal: what can be done about it. Its own words too. */
const ADVICE: Readonly<Partial<Record<CountLimit, string>>> = {
  membersPerCampaign: 'The GM can remove some',
  drawingsPerMap: 'Clear the drawing first',
  playerDrawingsPerMap: 'Clear them first',
  labelsInLibrary: 'Delete one first',
  projectsPerUser: 'Delete one first',
};

/** The refusals worded in their own way, with {n} for the limit. The server's own words up to the first brace. */
const OTHERS: Readonly<Record<Exclude<LimitKey, CountLimit | keyof typeof TEXTS>, string>> = {
  creatureFormLength: 'The form of {creature} can be at most {n} characters',
  diceLength: 'Dice must be at most {n} characters',
  tableRows: "A table can have at most {n} rows, counting its sub-tables'",
  projectBytes:
    "This project's tables and forms can be at most {n} MB together, and this would make them {more} MB. Delete some, or put some in another project",
  campaignTableBytes:
    "The tables of a campaign's projects can be at most {n} MB together, and these are {more} MB. Remove a project, or use smaller ones",
  mapSquares: 'The board can be at most {n} squares wide and high',
  travelMapHexes: 'A travel map can be at most {n} hexes across and down',
  lightsTimesDarkness:
    'This map has {lights} lights and {dark} areas of darkness. Remove some of either to add more',
  libraryPicturesPerChange: 'Choose 1 to {n} pictures',
  libraryPicturesPerDownload: 'Download 1 to {n} pictures at a time',
  uploadBytes: 'A file can be at most {n} MB',
  libraryPictureBytes: 'A picture can be at most {n} MB',
  playerPictureBytes: 'A picture can be at most {n} MB',
};

/**
 * What people are told when they reach the limit, were it {@code most} (a file's size in megabytes): an example, for
 * whoever sets it. What holds as many as it can is refused one more.
 */
export function refusalOf(key: LimitKey, most: number): string {
  if (isCountLimit(key)) {
    const advice = ADVICE[key];
    return `${noRoom(key, most, most, 1)}${advice ? `. ${advice}` : ''}`;
  }
  if (key in TEXTS) {
    return `${TEXTS[key as keyof typeof TEXTS]} can be at most ${most} characters`;
  }
  const dark = Math.floor(Math.sqrt(most)); // as many of each, about
  return OTHERS[key as keyof typeof OTHERS]
    .replace('{n}', String(most))
    .replace('{creature}', 'Troll')
    .replace('{more}', `${most + 1}.3`)
    .replace('{lights}', String(Math.floor(most / dark)))
    .replace('{dark}', String(dark));
}
