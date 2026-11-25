export type ImageType = 'TOKEN' | 'BACKGROUND' | 'OBJECT' | 'FLOOR';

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
}

/** A picture in the server-wide image library, without its bytes. */
export interface LibraryImage {
  id: string;
  name: string;
  contentType: string;
  /** In pixels; null when the server could not measure it (WebP). */
  width: number | null;
  height: number | null;
  labels: { id: string; name: string }[];
  createdAt: string;
}

/** A label of the image library, with how many images carry it. */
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

/** What an image library import stored, and how many files in the archive were not images. */
export interface ImageImportResult {
  images: ImageInfo[];
  skipped: number;
}

/** Builds the URL of an image's bytes; with {@code size}, of a small copy for lists. */
export type ImageUrlBuilder = (imageId: string, size?: number) => string;
