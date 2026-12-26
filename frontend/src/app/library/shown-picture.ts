import { LibraryApiService } from '../core/library-api.service';
import { LibraryImage, SamplePicture } from '../core/models';

/**
 * A picture as the image library's page shows and selects it: one of the library's own, or a sample that comes with
 * the app, which has a {@code sampleKey} and no day it was added.
 */
export interface ShownPicture extends Omit<LibraryImage, 'createdAt'> {
  readonly createdAt: string | null;
  readonly sampleKey?: string;
}

/** A sample as the page shows it, under an id no picture of the library's own has. */
export function sampleAsShown(sample: SamplePicture): ShownPicture {
  return {
    id: `sample:${sample.key}`,
    name: sample.name,
    contentType: sample.contentType,
    width: sample.width,
    height: sample.height,
    labels: sample.labels,
    createdAt: null,
    trashedAt: null,
    sampleKey: sample.key,
  };
}

/** The keys of the samples among the pictures, and the ids of the others, as the server takes them. */
export function splitSamples(pictures: readonly ShownPicture[]): {
  imageIds: string[];
  sampleKeys: string[];
} {
  return {
    imageIds: pictures.filter((p) => p.sampleKey === undefined).map((p) => p.id),
    sampleKeys: pictures.flatMap((p) => p.sampleKey ?? []),
  };
}

/** The picture's bytes, or with {@code size} a small copy for lists (a sample is small as it is). */
export function pictureUrl(
  libraryApi: LibraryApiService,
  picture: ShownPicture,
  size?: number,
): string {
  return picture.sampleKey === undefined
    ? libraryApi.libraryImageUrl(picture.id, size)
    : libraryApi.samplePictureUrl(picture.sampleKey);
}
