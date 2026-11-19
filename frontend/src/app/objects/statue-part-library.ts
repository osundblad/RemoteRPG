import { STATUE_PARTS } from './statue-parts';

/**
 * The statue parts' pictures, loaded once from public/statue-parts. The generators draw synchronously, so they load
 * the pictures first (their prepare step) and then find them here; a part whose picture is missing is left out of
 * the drawing (and its loading fails, see loadStatueParts).
 */

/** Where the parts' pictures are served, relative to the page's base. */
const BASE = 'statue-parts/';

const images = new Map<string, CanvasImageSource>();
let loading: Promise<void> | null = null;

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
  if (!loading) {
    const missing = STATUE_PARTS.filter((part) => !images.has(part.id));
    loading = Promise.all(
      missing.map(async (part) => {
        const image = await load(part.file);
        if (image) {
          images.set(part.id, image);
        }
        return image !== null;
      }),
    ).then((loaded) => {
      if (loaded.includes(false)) {
        loading = null;
        throw new Error(
          'Some statue pictures could not be loaded; check the connection and try again',
        );
      }
    });
  }
  return loading;
}

/** The picture of a part, or undefined when it has not loaded (or could not be). */
export function statuePartImage(id: string): CanvasImageSource | undefined {
  return images.get(id);
}

/** For tests: use these pictures instead of loading files (jsdom loads no images). */
export function useStatuePartImages(pictures: ReadonlyMap<string, CanvasImageSource>): void {
  images.clear();
  pictures.forEach((image, id) => images.set(id, image));
  loading = Promise.resolve();
}

/** For tests: forget every picture, so the next {@link loadStatueParts} loads them all again. */
export function forgetStatueParts(): void {
  images.clear();
  loading = null;
}
