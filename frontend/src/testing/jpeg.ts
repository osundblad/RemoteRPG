/** A JPEG's part: its marker, its length and its data. */
export function jpegPart(marker: number, data: readonly number[]): number[] {
  const length = data.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...data];
}

/** A JPEG in parts, without a picture anybody could see: its size, so many passes, and its end. */
export function jpegOf({
  width,
  height,
  passes,
  before = [],
  after = [],
}: {
  width: number;
  height: number;
  passes: number;
  before?: readonly number[];
  after?: readonly number[];
}): Uint8Array<ArrayBuffer> {
  const size = [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0];
  // The data of a pass may hold a 0xff, with a zero after it, and marks to start again from, which have no length.
  const pass = [...jpegPart(0xda, [1, 1, 0, 0, 0, 0]), 0x12, 0xff, 0, 0xff, 0xd0, 0x34];
  return Uint8Array.from([
    0xff,
    0xd8,
    ...before,
    ...jpegPart(0xc2, size),
    ...Array.from({ length: passes }, () => pass).flat(),
    0xff,
    0xd9,
    ...after,
  ]);
}
