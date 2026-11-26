/**
 * For tests: checksums that pin what a generator draws, so a change to the code that draws it shows as a changed
 * number. A picture made again from its seed must stay the same picture: change a pinned number only on purpose.
 */

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a of bytes, continuing from {@code hash} (by default, starting afresh). */
export function fnv1a(bytes: Iterable<number>, hash = FNV_OFFSET): number {
  let h = hash;
  for (const byte of bytes) {
    h = Math.imul(h ^ (byte & 0xff), FNV_PRIME) >>> 0;
  }
  return h;
}

/** A checksum as eight hex digits. */
export function hex(hash: number): string {
  return hash.toString(16).padStart(8, '0');
}

/** The checksum of pixels (or any bytes), as eight hex digits. */
export function pixelChecksum(pixels: ArrayLike<number> & Iterable<number>): string {
  return hex(fnv1a(pixels));
}

/**
 * The checksum of recorded drawing calls (see recording-context.ts), as eight hex digits: each call's name and
 * arguments, numbers to a thousandth (finer than any pixel, so arithmetic done in another order keeps the checksum),
 * pixels written into image data byte for byte, gradients by their stops, and pictures by what they are.
 */
export function drawingChecksum(calls: readonly { name: string; args: unknown[] }[]): string {
  const encoder = new TextEncoder();
  let h = FNV_OFFSET;
  const text = (s: string) => (h = fnv1a(encoder.encode(s), h));
  const value = (v: unknown): void => {
    if (typeof v === 'number') {
      text(Number.isFinite(v) ? (Math.round(v * 1000) / 1000).toString() : String(v));
    } else if (typeof v === 'string' || typeof v === 'boolean' || v == null) {
      text(String(v));
    } else if (ArrayBuffer.isView(v)) {
      text('[bytes]');
      h = fnv1a(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), h);
    } else if (Array.isArray(v)) {
      text('[');
      v.forEach(value);
      text(']');
    } else if (typeof v === 'object') {
      text('{');
      for (const key of Object.keys(v).sort()) {
        text(key);
        value((v as Record<string, unknown>)[key]);
      }
      text('}');
    } else {
      text(typeof v);
    }
  };
  for (const call of calls) {
    text(call.name);
    value(call.args);
  }
  return hex(h);
}
