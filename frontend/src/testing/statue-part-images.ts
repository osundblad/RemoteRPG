import { statuePictures } from '../app/objects/statue-part-library';

/** Makes the statue part library use these pictures instead of loading files (jsdom loads no images). */
export function useStatuePartImages(pictures: ReadonlyMap<string, CanvasImageSource>): void {
  statuePictures.images.clear();
  pictures.forEach((image, id) => statuePictures.images.set(id, image));
  statuePictures.loading = Promise.resolve();
}

/** Forgets every picture, so the next loadStatueParts loads them all again. */
export function forgetStatueParts(): void {
  statuePictures.images.clear();
  statuePictures.loading = null;
}
