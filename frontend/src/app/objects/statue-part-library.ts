import { STATUE_PARTS } from './statue-parts';

/**
 * The statue parts' pictures, loaded once from public/statue-parts. The generators draw synchronously, so they load
 * the pictures first (their prepare step) and then find them here; a part whose picture is missing is left out of
 * the drawing (and its loading fails, see loadStatueParts).
 */

/** Where the parts' pictures are served, relative to the page's base. */
const BASE = 'statue-parts/';

/**
 * The pictures loaded so far, by part id, and the loading under way (null when none is, or when the last one could
 * not load them all). The specs put stand-ins in it (src/testing/statue-part-images.ts), as jsdom loads no pictures.
 */
export const statuePictures: {
  images: Map<string, CanvasImageSource>;
  loading: Promise<void> | null;
} = { images: new Map(), loading: null };

/** Loads one picture; resolves to null when it cannot be loaded, so one bad file does not stop the others. */
function load(file: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.src = BASE + file;
  if (typeof image.decode !== 'function') {
    return Promise.resolve(null);
  }
  return image.decode().then(
    () => image,
    () => null,
  );
}

/**
 * Loads every part's picture, once; later calls wait for the same loading. When some cannot be loaded (a dropped
 * connection) it rejects, after loading the rest, and the next call tries the missing ones again: a statue drawn
 * without them would have no figure, and a download must say so rather than leave it out.
 */
export function loadStatueParts(): Promise<void> {
  if (!statuePictures.loading) {
    const missing = STATUE_PARTS.filter((part) => !statuePictures.images.has(part.id));
    statuePictures.loading = Promise.all(
      missing.map(async (part) => {
        const image = await load(part.file);
        if (image) {
          statuePictures.images.set(part.id, image);
        }
        return image !== null;
      }),
    ).then((loaded) => {
      if (loaded.includes(false)) {
        statuePictures.loading = null;
        throw new Error(
          'Some statue pictures could not be loaded; check the connection and try again',
        );
      }
    });
  }
  return statuePictures.loading;
}

/** The picture of a part, or undefined when it has not loaded (or could not be). */
export function statuePartImage(id: string): CanvasImageSource | undefined {
  return statuePictures.images.get(id);
}
