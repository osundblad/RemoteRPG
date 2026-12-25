import { describe, expect, it } from 'vitest';
import { crc32 } from '../objects/zip-writer';
import { credited } from './token-credit';

const CREDIT = 'Created by Token Maker at eris.se/#/tokens';

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
/** A see-through PNG of one pixel. */
const PNG = bytesOf(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
);
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
const number = (value: number) => [0, 8, 16, 24].map((shift) => (value >>> shift) & 0xff);
const part = (name: string, data: number[]) => [
  ...ascii(name),
  ...number(data.length),
  ...data,
  ...(data.length % 2 ? [0] : []),
];
const webp = (...parts: number[][]) => {
  const all = [...ascii('WEBP'), ...parts.flat()];
  return new Uint8Array([...ascii('RIFF'), ...number(all.length), ...all]);
};
/** 300 by 200 pixels each: lossy, and without loss. */
const LOSSY = part('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x2c, 0x01, 0xc8, 0x00, 7]);
const lossless = (seeThrough: boolean) =>
  part('VP8L', [
    0x2f,
    ...number((299 | (199 << 14) | (seeThrough ? 1 << 28 : 0)) >>> 0),
    7,
    7,
    7,
    7,
    7,
  ]);

const credit = async (bytes: Uint8Array<ArrayBuffer>, type: string) => {
  const blob = await credited(new Blob([bytes], { type }), 'eris.se');
  expect(blob.type).toBe(type);
  return new Uint8Array(await blob.arrayBuffer());
};
const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

/** The parts of a WebP by name, whose lengths must add up to the file's. */
function webpParts(file: Uint8Array): [string, number[]][] {
  const view = new DataView(file.buffer);
  expect(view.getUint32(4, true)).toBe(file.length - 8);
  const parts: [string, number[]][] = [];
  let at = 12;
  while (at < file.length) {
    const length = view.getUint32(at + 4, true);
    parts.push([text(file.slice(at, at + 4)), [...file.slice(at + 8, at + 8 + length)]]);
    at += 8 + length + (length % 2);
  }
  expect(at).toBe(file.length);
  return parts;
}

describe('credited', () => {
  it('says in a PNG where it was made, twice, and leaves the rest as it is', async () => {
    const file = await credit(PNG, 'image/png');
    const view = new DataView(file.buffer);
    const parts: string[] = [];
    let others = [...file.slice(0, 8)];
    for (let at = 8; at < file.length;) {
      const end = at + 12 + view.getUint32(at);
      const name = text(file.slice(at + 4, at + 8));
      parts.push(name);
      expect(view.getUint32(end - 4)).toBe(crc32(file.slice(at + 4, end - 4)));
      if (name === 'tEXt') {
        expect(text(file.slice(at + 8, end - 4))).toBe(`Software\0${CREDIT}`);
      } else if (name === 'iTXt') {
        const data = text(file.slice(at + 8, end - 4));
        expect(data.startsWith('XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta')).toBe(true);
        expect(data).toContain(`>${CREDIT}<`);
      } else {
        others = [...others, ...file.slice(at, end)];
      }
      at = end;
    }
    expect(parts).toEqual(['IHDR', 'tEXt', 'iTXt', 'IDAT', 'IEND']);
    expect(others).toEqual([...PNG]);
  });

  it.each([
    ['lossy', LOSSY, 0x04],
    ['without loss', lossless(false), 0x04],
    ['see-through', lossless(true), 0x14],
  ])('makes a simple WebP (%s) an extended one that holds it', async (_, picture, flags) => {
    const [extended, kept, xmp, ...more] = webpParts(await credit(webp(picture), 'image/webp'));

    expect(extended).toEqual(['VP8X', [flags, 0, 0, 0, 0x2b, 0x01, 0, 0xc7, 0, 0]]);
    expect(part(kept[0], kept[1])).toEqual(picture);
    expect(xmp[0]).toBe('XMP ');
    const description = new DOMParser().parseFromString(
      text(new Uint8Array(xmp[1])),
      'application/xml',
    );
    expect(description.documentElement.textContent).toBe(CREDIT);
    expect(more).toEqual([]);
  });

  it('adds it to an extended WebP, whose other marks stay', async () => {
    const size = [0x2b, 0x01, 0, 0xc7, 0, 0];
    const file = webp(part('VP8X', [0x30, 0, 0, 0, ...size]), part('ICCP', [1]), LOSSY);

    const parts = webpParts(await credit(file, 'image/webp'));

    expect(parts.map(([name]) => name)).toEqual(['VP8X', 'ICCP', 'VP8 ', 'XMP ']);
    expect(parts[0][1]).toEqual([0x34, 0, 0, 0, ...size]);
  });

  it('can hold every name a site may have', async () => {
    const made = await credited(new Blob([webp(LOSSY)], { type: 'image/webp' }), 'a&b.example');
    const xmp = webpParts(new Uint8Array(await made.arrayBuffer()))[2][1];
    const description = new DOMParser().parseFromString(
      text(new Uint8Array(xmp)),
      'application/xml',
    );
    expect(description.documentElement.textContent).toBe(
      'Created by Token Maker at a&b.example/#/tokens',
    );
  });

  it('makes the same file of the same token', async () => {
    expect(await credit(PNG, 'image/png')).toEqual(await credit(PNG, 'image/png'));
  });

  it.each([
    ['image/jpeg', PNG],
    ['image/png', new Uint8Array([1, 2, 3])],
    ['image/png', webp(LOSSY)],
    ['image/webp', PNG],
    ['image/webp', webp(LOSSY).slice(0, -1)],
    ['image/webp', webp(part('ANIM', Array<number>(20).fill(0)))],
    ['image/webp', new Uint8Array([1, 2, 3])],
  ])('leaves a file it does not know as it is (%s)', async (type, file) => {
    expect(await credit(file, type)).toEqual(file);
  });
});
