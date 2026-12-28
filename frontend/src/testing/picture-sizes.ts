import { vi } from 'vitest';

/**
 * Lets pictures have a size in a test, as jsdom decodes none: every file, and every address, is as large as
 * {@code sizeOf} says, by its name or address; one it throws for cannot be read.
 */
export function stubPictureSizes(
  sizeOf: (what: string) => { width: number; height: number },
): void {
  vi.stubGlobal('createImageBitmap', async (file: File) => ({
    ...sizeOf(file.name),
    close: () => undefined,
  }));
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 0;
      naturalHeight = 0;
      onload: () => void = () => undefined;
      onerror: () => void = () => undefined;

      set src(url: string) {
        queueMicrotask(() => {
          try {
            const { width, height } = sizeOf(url);
            this.naturalWidth = width;
            this.naturalHeight = height;
          } catch {
            this.onerror();
            return;
          }
          this.onload();
        });
      }
    },
  );
}
