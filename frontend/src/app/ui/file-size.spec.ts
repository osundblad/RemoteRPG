import { describe, expect, it } from 'vitest';
import { fileSize } from './file-size';

describe('fileSize', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [1023, '1023 B'],
    [1024, '1 KB'],
    [1536, '1.5 KB'],
    [48 * 1024 + 300, '48 KB'],
    [1024 * 1024 - 1, '1 MB'],
    [1.25 * 1024 * 1024, '1.3 MB'],
    [2 * 1024 * 1024, '2 MB'],
    [150 * 1024 * 1024, '150 MB'],
    [3 * 1024 * 1024 * 1024, '3 GB'],
  ])('shows %d bytes as %s', (bytes, shown) => {
    expect(fileSize(bytes)).toBe(shown);
  });
});
