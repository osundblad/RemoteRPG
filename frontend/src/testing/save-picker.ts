import { vi } from 'vitest';

// A helper for the specs, outside any spec file (see zip.ts). Undo it with vi.unstubAllGlobals().

/** A stand-in for the browser's Save dialog: what it was offered, and what was written to the file picked. */
export function fakeSavePicker(answer: 'save' | 'cancel' | 'refuse' = 'save') {
  const written: string[] = [];
  const closed = vi.fn();
  const picker = vi.fn(async (_options: unknown) => {
    if (answer !== 'save') {
      throw new DOMException('No', answer === 'cancel' ? 'AbortError' : 'SecurityError');
    }
    return {
      createWritable: async () => ({
        write: async (text: string) => written.push(text),
        close: closed,
      }),
    };
  });
  vi.stubGlobal('showSaveFilePicker', picker);
  return { picker, written, closed };
}
