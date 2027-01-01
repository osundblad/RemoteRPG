export type ImageType = 'TOKEN' | 'BACKGROUND' | 'OBJECT' | 'FLOOR' | 'HANDOUT';

/** Metadata about a stored image, without its bytes. */
export interface ImageInfo {
  id: string;
  name: string;
  /** Slash separated, e.g. "Monsters/Undead"; empty when the image is in no folder. */
  folder: string;
  type: ImageType;
  contentType: string;
  createdAt: string;
  /** Which of the floor textures that come with the app it is, as "planks@1"; null or missing for any other. */
  builtin?: string | null;
  /**
   * How many bytes it shows, as the server lists the campaign's pictures; missing for one the browser has just added
   * and not listed since.
   */
  size?: number;
  /**
   * Which of the campaign's stored bytes it shows: pictures with the same bytes share them, stored once. Missing as
   * {@link size} is.
   */
  dataId?: string;
}

/** What of a campaign shows one of its pictures. */
export type PictureUseKind =
  | 'BACKGROUND'
  | 'TOKEN'
  | 'OBJECT'
  | 'OVERHEAD'
  | 'FLOOR'
  | 'HANDOUT'
  | 'CREATURE'
  | 'CAMPAIGN'
  | 'PARTY'
  | 'PAINTED_OVER';

/**
 * One thing of a campaign that shows one of its pictures: a map's background, a token, an object (or its picture over
 * the tokens, `OVERHEAD`), a floor's texture, a handout, a creature of the creature library, or the campaign's own
 * picture, or the party of a travel map.
 */
export interface PictureUse {
  kind: PictureUseKind;
  /** Which thing it is (the map, for a background); null for the campaign's picture. */
  id: string | null;
  /** The thing's name (the map's, for a background); null for the campaign's picture. */
  name: string | null;
  /** The map it is on; null for a handout, a creature, the campaign's picture, and a thing of no known map. */
  mapId: string | null;
  mapName: string | null;
  /** Whether the players have not been shown the map. */
  mapHidden: boolean;
}

/** A campaign's picture as its Pictures page shows it: its size in pixels, and what shows it. */
export interface CampaignPicture extends ImageInfo {
  /** In pixels; null when the server cannot read the picture's header. */
  width: number | null;
  height: number | null;
  /** Everything of the campaign that shows it, map by map, then handouts, creatures and the campaign; empty when unused. */
  uses: PictureUse[];
}

/** A campaign's pictures, newest first, with its name. */
export interface CampaignPictures {
  campaignName: string;
  /** How many pixels the shorter side of a token's picture is made at most in the campaign. */
  tokenPictureSize: number;
  pictures: CampaignPicture[];
}

/**
 * A campaign's pictures in numbers: how many, how many nothing shows (not counting the floor textures that come with
 * the app), and the bytes they take up.
 */
export interface PicturesSummary {
  count: number;
  unused: number;
  bytes: number;
}

/** What became of pictures asked to be deleted at once: those gone, and those kept as something shows them. */
export interface ImagesDeleted {
  deleted: string[];
  kept: string[];
}

/** A picture in the server-wide image library, without its bytes. */
export interface LibraryImage {
  id: string;
  name: string;
  contentType: string;
  /** In pixels; null when the server could not measure it (WebP, uploaded before it read their size). */
  width: number | null;
  height: number | null;
  labels: { id: string; name: string }[];
  createdAt: string;
  /** When an admin deleted it: it waits in the trash for some days (`LimitsService.trashDays`), where it can be restored; null in the library. */
  trashedAt: string | null;
}

/**
 * A sample picture that comes with the app (a map, tokens), shown next to the image library so that a new game master
 * has pictures on any server; known by its key, as "dwarf-fighter".
 */
export interface SamplePicture {
  key: string;
  name: string;
  /** What it is for: a token or a map's background. */
  type: ImageType;
  contentType: string;
  width: number;
  height: number;
  /** The image library's labels on it. */
  labels: { id: string; name: string }[];
}

/** Pictures whose labels were changed together, as they are now: the library's own, and samples. */
export interface LibraryLabeled {
  images: LibraryImage[];
  samples: SamplePicture[];
}

/**
 * What became of a picture uploaded to the library: added as a new one, or found there already, as one of its own
 * pictures or as a sample (the other is null). {@code labelsPut}: the labels this upload put on it, by their ids.
 */
export interface LibraryUploaded {
  added: boolean;
  image: LibraryImage | null;
  sample: SamplePicture | null;
  labelsPut: string[];
  /** How long ago, in milliseconds by the server's clock, a picture the library had already was added. */
  addedMsAgo?: number | null;
}

/** One of the ZIP archives the whole library is downloaded as: its pictures, its samples by their keys, its bytes. */
export interface LibraryPart {
  ids: string[];
  samples: string[];
  size: number;
}

/** A label of the image library, with how many pictures carry it, the library's own and samples. */
export interface LibraryLabel {
  id: string;
  name: string;
  count: number;
}

/** A page of library images, and whether there are more after it. */
export interface LibraryPage {
  images: LibraryImage[];
  more: boolean;
}

/**
 * What an image library import stored, how many files in the archive were not images, and how many were pictures the
 * campaign has already (the same bytes and name), which were not added again.
 */
export interface ImageImportResult {
  images: ImageInfo[];
  skipped: number;
  existing: number;
}

/** Builds the URL of an image's bytes; with {@code size}, of a small copy for lists. */
export type ImageUrlBuilder = (imageId: string, size?: number) => string;
