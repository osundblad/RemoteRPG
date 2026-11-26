import { describe, expect, it } from 'vitest';
import { drawingChecksum, fnv1a, hex, pixelChecksum } from './checksum';

describe('checksums', () => {
  it('are FNV-1a, which can go on from where it was', () => {
    expect(hex(fnv1a([]))).toBe('811c9dc5');
    expect(hex(fnv1a(new TextEncoder().encode('a')))).toBe('e40c292c');
    expect(hex(fnv1a(new TextEncoder().encode('foobar')))).toBe('bf9cf968');
    expect(fnv1a([3, 4], fnv1a([1, 2]))).toBe(fnv1a([1, 2, 3, 4]));
    expect(pixelChecksum(new Uint8ClampedArray([1, 2, 3, 4]))).toBe(hex(fnv1a([1, 2, 3, 4])));
  });

  it('take drawing calls to a thousandth of a pixel, so the same picture drawn another way keeps its checksum', () => {
    const line = (x: number) => [{ name: 'lineTo', args: [x, 2] }];
    expect(drawingChecksum(line(0.1 + 0.2))).toBe(drawingChecksum(line(0.3)));
    expect(drawingChecksum(line(1.0001))).toBe(drawingChecksum(line(1)));
    expect(drawingChecksum(line(1.002))).not.toBe(drawingChecksum(line(1)));
    expect(drawingChecksum([{ name: 'moveTo', args: [1, 2] }])).not.toBe(drawingChecksum(line(1)));
  });

  it('take the pixels put in image data, gradients by their stops, and objects whatever the order of their keys', () => {
    const image = (byte: number) => [
      {
        name: 'putImageData',
        args: [{ width: 1, height: 1, data: new Uint8ClampedArray([byte, 0, 0, 255]) }],
      },
    ];
    expect(drawingChecksum(image(9))).not.toBe(drawingChecksum(image(8)));
    expect(drawingChecksum([{ name: 'fill', args: [{ a: 1, b: 'x' }] }])).toBe(
      drawingChecksum([{ name: 'fill', args: [{ b: 'x', a: 1 }] }]),
    );
    const gradient = (color: string) => [
      { name: 'set fillStyle', args: [{ stops: [[0, color]] }] },
    ];
    expect(drawingChecksum(gradient('#fff'))).not.toBe(drawingChecksum(gradient('#000')));
  });
});
