// Notes the sizes of the help's and the guides' pictures (public/help, public/guide) in src/app/pages/
// help-picture-sizes.json, so that each takes its room on the page before it is loaded. Run it when a picture is added,
// removed or taken again: node scripts/help-picture-sizes.mjs (the tutorial's generate.sh does). Its test
// (npm run test:scripts) fails while the file is out of date.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The file the app reads. */
export const SIZES_FILE = join(frontend, 'src/app/pages/help-picture-sizes.json');

/** A JPEG's or PNG's width and height in pixels, from its header. */
export function pictureSize(bytes) {
  if (bytes.length > 24 && bytes.toString('latin1', 1, 4) === 'PNG') {
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }
  if (bytes.length > 4 && bytes.readUInt16BE(0) === 0xffd8) {
    // Segment by segment (a marker, then its length) to the frame's header: any SOF, but not DHT, JPG and DAC
    for (let at = 2; at + 9 <= bytes.length && bytes[at] === 0xff;) {
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
      }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
  }
  throw new Error('no JPEG or PNG with a size');
}

/** The sizes of the pictures there are now, by the address the guides give them, as the text of the file. */
export function sizesText(folder = join(frontend, 'public')) {
  const lines = ['help', 'guide']
    .filter((kind) => existsSync(join(folder, kind)))
    .flatMap((kind) => readdirSync(join(folder, kind)).map((name) => `${kind}/${name}`))
    .filter((path) => /\.(png|jpe?g|webp)$/.test(path))
    .sort()
    .map((path) => {
      try {
        const [width, height] = pictureSize(readFileSync(join(folder, path)));
        return `  ${JSON.stringify(path)}: [${width}, ${height}]`;
      } catch (error) {
        throw new Error(`${path}: ${error.message}`, { cause: error });
      }
    });
  return `{\n${lines.join(',\n')}\n}\n`;
}

/** Writes the file anew. */
export function writeSizes() {
  writeFileSync(SIZES_FILE, sizesText());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeSizes();
}
