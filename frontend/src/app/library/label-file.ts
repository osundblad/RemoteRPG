/**
 * The file in a ZIP file of library pictures that tells their names in the library and their labels, as the server
 * writes it ({@code LibraryLabelFile}): a picture's own file says nothing of them. It is read when the pictures are
 * uploaded, on this server or another, so nothing in it is taken for granted.
 */

/** What the file is called in the ZIP file. */
export const LABEL_FILE = 'library-labels.json';
/** The longest name of a label (the server's limit). */
export const MAX_LABEL_LENGTH = 50;

const FORMAT = 'remoterpg-library-1';
/** The most pictures the file is read for; the server's have 50. */
const MAX_PICTURES = 2000;

/** What the file says of a picture: its name in the library, null for that of its file, and the names of its labels. */
export interface Described {
  readonly name: string | null;
  readonly labels: readonly string[];
}

/** A text on one line, without what cannot be seen or turns the text round. */
function clean(text: unknown): string {
  return typeof text === 'string'
    ? text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, '').trim()
    : '';
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** What the file says of each picture, by its file's name; null when it is not such a file. */
export function readLabelFile(text: string): Map<string, Described> | null {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(file) || file['format'] !== FORMAT || !Array.isArray(file['pictures'])) {
    return null;
  }
  const described = new Map<string, Described>();
  for (const picture of file['pictures'].slice(0, MAX_PICTURES) as unknown[]) {
    if (!isRecord(picture) || typeof picture['file'] !== 'string') {
      continue;
    }
    const labels = Array.isArray(picture['labels']) ? picture['labels'].map(clean) : [];
    described.set(picture['file'], {
      name: clean(picture['name']) || null,
      labels: labels.filter((label, i) => label && labels.indexOf(label) === i),
    });
  }
  return described;
}
