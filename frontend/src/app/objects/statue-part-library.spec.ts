import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetStatueParts, useStatuePartImages } from '../../testing/statue-part-images';
import { loadStatueParts, statuePartImage } from './statue-part-library';
import { STATUE_PARTS } from './statue-parts';

/** An Image whose pictures decode, except those of the files in {@code failing}. */
function images(failing: Set<string>) {
  const loads: string[] = [];
  class FakeImage {
    src = '';
    decode(): Promise<void> {
      loads.push(this.src);
      return [...failing].some((file) => this.src.endsWith(file))
        ? Promise.reject(new Error('offline'))
        : Promise.resolve();
    }
  }
  vi.stubGlobal('Image', FakeImage);
  return loads;
}

describe('the statue part library', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    forgetStatueParts();
    useStatuePartImages(new Map());
  });

  it('fails when a picture cannot be loaded, and loads only the missing ones next time', async () => {
    forgetStatueParts();
    const [broken, ...rest] = STATUE_PARTS;
    const failing = new Set([broken.file]);
    const loads = images(failing);

    await expect(loadStatueParts()).rejects.toThrow('could not be loaded');
    expect(statuePartImage(broken.id)).toBeUndefined();
    expect(statuePartImage(rest[0].id)).toBeDefined();

    failing.clear();
    loads.length = 0;
    await expect(loadStatueParts()).resolves.toBeUndefined();
    expect(loads).toEqual(['statue-parts/' + broken.file]);
    expect(statuePartImage(broken.id)).toBeDefined();
  });
});
