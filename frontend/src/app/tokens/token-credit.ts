import { crc32 } from '../objects/zip-writer';

/** The page that makes tokens, as an address people can type: that of the site the token is made on. */
const PAGE = '/#/tokens';

const ascii = (text: string) => new TextEncoder().encode(text);

/** Says in a token's file where it was made; the picture is the same. A file of another kind is left as it is. */
export async function credited(token: Blob, host = location.host): Promise<Blob> {
  const credit = `Created by Token Maker at ${host}${PAGE}`;
  const file = new Uint8Array(await token.arrayBuffer());
  const parts =
    token.type === 'image/png'
      ? pngWith(file, credit)
      : token.type === 'image/webp'
        ? webpWith(file, credit)
        : null;
  return parts ? new Blob(parts, { type: token.type }) : token;
}

/** The text as a file's description, in the one form that both kinds of picture can hold (XMP). */
const described = (text: string) =>
  ascii(
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description><rdf:Alt>' +
      `<rdf:li xml:lang="x-default">${text.replace(/&/g, '&amp;')}</rdf:li>` +
      '</rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta>',
  );

type Bytes = Uint8Array<ArrayBuffer>;

function joined(...parts: Uint8Array[]): Bytes {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const textAt = (bytes: Uint8Array, at: number, length = 4) =>
  String.fromCharCode(...bytes.subarray(at, at + length));

/** Where a PNG's first part, its header, ends. */
const PNG_HEADER_END = 33;

/** The PNG with the text after its header, also as the program that made it, which more programs show. */
function pngWith(file: Bytes, credit: string): Bytes[] | null {
  if (file.length < PNG_HEADER_END || textAt(file, 12) !== 'IHDR') {
    return null;
  }
  return [
    file.slice(0, PNG_HEADER_END),
    pngPart('tEXt', ascii(`Software\0${credit}`)),
    // The name of the field, not compressed, in no language.
    pngPart('iTXt', joined(ascii('XML:com.adobe.xmp\0\0\0\0\0'), described(credit))),
    file.slice(PNG_HEADER_END),
  ];
}

function pngPart(name: string, data: Uint8Array): Bytes {
  const named = joined(ascii(name), data);
  const part = joined(new Uint8Array(4), named, new Uint8Array(4));
  view(part).setUint32(0, data.length);
  view(part).setUint32(4 + named.length, crc32(named));
  return part;
}

const WEBP_HEADER = 12;
const HAS_TEXT = 0x04;
const HAS_ALPHA = 0x10;

/** The WebP with the text at its end. A simple one, with its picture alone, becomes an extended one to hold it. */
function webpWith(file: Bytes, credit: string): Bytes[] | null {
  if (
    file.length < 30 ||
    textAt(file, 0) !== 'RIFF' ||
    textAt(file, 8) !== 'WEBP' ||
    view(file).getUint32(4, true) + 8 !== file.length
  ) {
    return null;
  }
  const extended = textAt(file, WEBP_HEADER) === 'VP8X';
  const first = extended ? file.slice(WEBP_HEADER, 30) : extension(file);
  if (!first) {
    return null;
  }
  first[8] |= HAS_TEXT;
  const rest = file.slice(extended ? 30 : WEBP_HEADER);
  const text = webpPart('XMP ', described(credit));
  const header = file.slice(0, WEBP_HEADER);
  view(header).setUint32(4, 4 + first.length + rest.length + text.length, true);
  return [header, first, rest, text];
}

/** The part that makes a simple WebP an extended one: how large it is, and whether something of it is see-through. */
function extension(file: Uint8Array): Bytes | null {
  const bytes = view(file);
  const kind = textAt(file, WEBP_HEADER);
  let width: number;
  let height: number;
  let flags = 0;
  if (kind === 'VP8 ') {
    width = bytes.getUint16(26, true) & 0x3fff;
    height = bytes.getUint16(28, true) & 0x3fff;
  } else if (kind === 'VP8L') {
    const bits = bytes.getUint32(21, true);
    width = (bits & 0x3fff) + 1;
    height = ((bits >>> 14) & 0x3fff) + 1;
    flags = (bits >>> 28) & 1 ? HAS_ALPHA : 0;
  } else {
    return null;
  }
  const data = new Uint8Array(10);
  data[0] = flags;
  // 24 bits each; a simple one is at most 16,384 pixels wide and high.
  view(data).setUint16(4, width - 1, true);
  view(data).setUint16(7, height - 1, true);
  return webpPart('VP8X', data);
}

/** A part of a WebP, filled up to an even length. */
function webpPart(name: string, data: Uint8Array): Bytes {
  const part = joined(ascii(name), new Uint8Array(4), data, new Uint8Array(data.length % 2));
  view(part).setUint32(4, data.length, true);
  return part;
}
