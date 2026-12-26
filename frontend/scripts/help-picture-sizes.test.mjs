import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pictureSize, SIZES_FILE, sizesText } from './help-picture-sizes.mjs';

/** A JPEG's start: a segment of 4 bytes, a Huffman table, then a frame's header of the kind given. */
const jpeg = (frame) =>
  Buffer.from([
    ...[0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc4, 0, 3, 9],
    ...[0xff, frame, 0, 11, 8, 0x02, 0x58, 0x03, 0x20, 1, 0, 0, 0],
  ]);

test("the file has the size of each of the help's pictures: node scripts/help-picture-sizes.mjs", () => {
  assert.equal(readFileSync(SIZES_FILE, 'utf8'), sizesText());
});

test('a size is read from a JPEG, progressive or not, and from a PNG', () => {
  assert.deepEqual(pictureSize(jpeg(0xc0)), [800, 600]);
  assert.deepEqual(pictureSize(jpeg(0xc2)), [800, 600]);
  const png = Buffer.alloc(33);
  png.write('\x89PNG\r\n\x1a\n', 'latin1');
  png.writeUInt32BE(1170, 16);
  png.writeUInt32BE(72, 20);
  assert.deepEqual(pictureSize(png), [1170, 72]);
});

test('a picture whose size cannot be read is named', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sizes-'));
  try {
    mkdirSync(join(folder, 'help'));
    writeFileSync(join(folder, 'help', 'a.jpg'), jpeg(0xc0));
    writeFileSync(join(folder, 'help', 'notes.txt'), 'no picture');
    assert.equal(sizesText(folder), '{\n  "help/a.jpg": [800, 600]\n}\n');
    for (const bytes of [
      Buffer.alloc(0),
      jpeg(0xc0).subarray(0, 14),
      Buffer.from('RIFF....WEBPVP8 '),
    ]) {
      writeFileSync(join(folder, 'help', 'b.webp'), bytes);
      assert.throws(() => sizesText(folder), /help\/b\.webp: no JPEG or PNG/);
    }
  } finally {
    rmSync(folder, { recursive: true });
  }
});
