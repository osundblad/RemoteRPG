const END = 0xd9;
const PASS = 0xda;

/**
 * How much there is to read in the JPEG's first picture, by its parts, as the server goes through them (JpegParts):
 * the width and height its data has, which a browser may tell otherwise when the file's notes do, and how many passes
 * over them the data takes. What follows the picture, such as a phone's film, does not count. Null when it is no JPEG,
 * or one without a size.
 */
export function jpegReading(
  data: Uint8Array,
): { width: number; height: number; passes: number } | null {
  if (data[0] !== 0xff || data[1] !== 0xd8) {
    return null;
  }
  let width = 0;
  let height = 0;
  let passes = 0;
  let at = nextMarker(data, 2);
  while (at < data.length && hasLength(data[at + 1])) {
    const marker = data[at + 1];
    if (marker === PASS) {
      passes++;
    } else if (isFrame(marker) && at + 8 < data.length) {
      // A file has one; should there be more, the largest counts.
      height = Math.max(height, (data[at + 5] << 8) | data[at + 6]);
      width = Math.max(width, (data[at + 7] << 8) | data[at + 8]);
    }
    const length = (data[at + 2] << 8) | data[at + 3];
    at = nextMarker(data, at + 2 + Math.max(2, length));
  }
  return width && height ? { width, height, passes } : null;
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
