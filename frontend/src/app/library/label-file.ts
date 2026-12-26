import { MAX_LABELS } from '../core/library-api.service';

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
/** The most pictures the file is read for, and labels of all of them together; the server's have 50 pictures. */
const MAX_PICTURES = 2000;
const MAX_LABELS_READ = 50 * MAX_LABELS;
/** How long a name or a label is read: as the longest name in the library, and longer than a label may be. */
const MAX_TEXT = 100;

/** What the file says of a picture: its name in the library, null for that of its file, and the names of its labels. */
export interface Described {
  readonly name: string | null;
  readonly labels: readonly string[];
}

/** The text without the blanks at its ends, that of braille too, as the server names a label. */
function trimmed(text: string): string {
  const blank = /[\s\u2800]/;
  let start = 0;
  let end = text.length;
  while (start < end && blank.test(text[start])) {
    start++;
  }
  while (end > start && blank.test(text[end - 1])) {
    end--;
  }
  return text.slice(start, end);
}

/** The start of a text, on one line, without what cannot be seen or turns the text round; '' when nothing is left. */
function clean(text: unknown): string {
  if (typeof text !== 'string') {
    return '';
  }
  const seen = text
    .slice(0, 10 * MAX_TEXT)
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, '');
  return trimmed([...trimmed(seen)].slice(0, MAX_TEXT).join(''));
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
  let room = MAX_LABELS_READ;
  for (const picture of file['pictures'].slice(0, MAX_PICTURES) as unknown[]) {
    if (!isRecord(picture) || typeof picture['file'] !== 'string') {
      continue;
    }
    const said: unknown[] = Array.isArray(picture['labels']) ? picture['labels'] : [];
    const read = said.slice(0, Math.min(room, MAX_LABELS));
    room -= read.length;
    described.set(picture['file'], {
      name: clean(picture['name']) || null,
      labels: [...new Set(read.map(clean))].filter((label) => label),
    });
  }
  return described;
}
