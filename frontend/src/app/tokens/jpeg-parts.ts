const END = 0xd9;
const PASS = 0xda;
/** How many parts a picture may be of, those passed over too: cameras and programs write some hundreds at most. */
const MAX_PARTS = 5000;

/** A JPEG's first picture: how much there is to read in it, and a file of its parts alone. */
export interface JpegPicture {
  /** As its data has them: a browser may tell otherwise, when the file's notes do. */
  readonly width: number;
  readonly height: number;
  /** How many passes over the whole picture its data takes. */
  readonly passes: number;
  /** What the file consists of, in order. */
  readonly parts: readonly Uint8Array<ArrayBuffer>[];
}

/**
 * The first picture of the JPEG, with only what tells how it looks, as the server keeps it (JpegParts): its data, how
 * its colors are written, its color profile and which way it is turned. Browsers read more of what a file holds, such
 * as a second picture that says how bright the first is, however large that is: given these parts, they read what is
 * counted here and nothing else. Null when it is no JPEG, one without a size, or one written in a way that browsers do
 * not read but show as an empty picture (arithmetic coding), or one of very many parts, which take long to put together.
 */
export function firstPicture(data: Uint8Array<ArrayBuffer>): JpegPicture | null {
  if (data[0] !== 0xff || data[1] !== 0xd8) {
    return null;
  }
  let width = 0;
  let height = 0;
  let passes = 0;
  let read = 0;
  const parts = [data.subarray(0, 2)];
  let at = nextMarker(data, 2);
  while (at < data.length && hasLength(data[at + 1])) {
    if (++read > MAX_PARTS) {
      return null;
    }
    const marker = data[at + 1];
    const end = at + 2 + Math.max(2, (data[at + 2] << 8) | data[at + 3]);
    const next = nextMarker(data, end);
    if (marker === PASS) {
      passes++;
      parts.push(data.subarray(at, next));
    } else if (marker < 0xe0) {
      if (isFrame(marker) && marker > 0xc8) {
        return null;
      }
      if (isFrame(marker) && at + 8 < data.length) {
        // A file has one; should there be more, the largest counts.
        height = Math.max(height, (data[at + 5] << 8) | data[at + 6]);
        width = Math.max(width, (data[at + 7] << 8) | data[at + 8]);
      }
      parts.push(data.subarray(at, end));
    } else {
      parts.push(...look(marker, data.subarray(at, end)));
    }
    at = next;
  }
  parts.push(Uint8Array.of(0xff, END));
  return width && height ? { width, height, passes, parts } : null;
}

/** What of a part that applications add tells how the picture looks. */
function look(marker: number, part: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer>[] {
  const named = (name: string) => [...name].every((c, i) => part[4 + i] === c.charCodeAt(0));
  if (
    (marker === 0xe0 && named('JFIF\0') && part.length === 18) || // without the small copy it may hold
    (marker === 0xe2 && named('ICC_PROFILE\0')) ||
    (marker === 0xee && named('Adobe'))
  ) {
    return [part];
  }
  const turned = marker === 0xe1 && named('Exif\0\0') ? turning(part.subarray(10)) : 1;
  return turned > 1 ? [turningPart(turned)] : [];
}

/** How a camera's notes say that the picture is turned: 1 (not) to 8. */
function turning(notes: Uint8Array): number {
  const view = new DataView(notes.buffer, notes.byteOffset, notes.byteLength);
  const little = notes[0] === 0x49;
  const start = notes.length >= 8 ? view.getUint32(4, little) : notes.length;
  const count = start + 2 <= notes.length ? view.getUint16(start, little) : 0;
  for (let i = 0, at = start + 2; i < count && at + 12 <= notes.length; i++, at += 12) {
    if (view.getUint16(at, little) === 0x0112) {
      const turned = view.getUint16(at + 8, little);
      return turned >= 1 && turned <= 8 ? turned : 1;
    }
  }
  return 1;
}

/** Notes that say how the picture is turned, and nothing more. */
function turningPart(turned: number): Uint8Array<ArrayBuffer> {
  const notes = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turned, 0, 0];
  const data = [0x45, 0x78, 0x69, 0x66, 0, 0, ...notes, 0, 0, 0, 0];
  return Uint8Array.of(0xff, 0xe1, 0, data.length + 2, ...data);
}

/**
 * Where the next marker is from here on, past the picture's data and the marks in it; the file's length for none. Those
 * below 0xc0 mean nothing, and a decoder that looks for where to go on in a pass skips them.
 */
function nextMarker(data: Uint8Array, from: number): number {
  for (let at = from; at + 1 < data.length; at++) {
    const marker = data[at + 1];
    if (
      data[at] === 0xff &&
      marker >= 0xc0 &&
      marker !== 0xff &&
      (marker < 0xd0 || marker > 0xd7)
    ) {
      return at;
    }
  }
  return data.length;
}

/** Tables, frame headers, passes, what applications add and comments: what has a length. */
function hasLength(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker < 0xd0 && marker !== 0xc8) ||
    (marker > END && marker < 0xf0) ||
    marker === 0xfe
  );
}

/** The frame headers, which hold the size: those from 0xc0 on but the tables among them. */
function isFrame(marker: number): boolean {
  return marker >= 0xc0 && marker < 0xd0 && ![0xc4, 0xc8, 0xcc].includes(marker);
}
