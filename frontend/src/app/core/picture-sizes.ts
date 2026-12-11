import { Injectable } from '@angular/core';

/** How long a picture may take to load before a window is opened without knowing its size, in milliseconds. */
const MEASURE_TIMEOUT_MS = 3_000;

/** The size of a picture as it is, in pixels. */
export interface PictureSize {
  width: number;
  height: number;
}

/** Reads how large a picture is, to size a window for it before it opens. */
@Injectable({ providedIn: 'root' })
export class PictureSizes {
  /** The picture's natural size; null when it cannot be loaded or takes too long. */
  sizeOf(url: string): Promise<PictureSize | null> {
    return new Promise((resolve) => {
      const image = new Image();
      const timer = setTimeout(() => resolve(null), MEASURE_TIMEOUT_MS);
      image.onload = () => {
        clearTimeout(timer);
        resolve({ width: image.naturalWidth, height: image.naturalHeight });
      };
      image.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      image.src = url;
    });
  }
}
