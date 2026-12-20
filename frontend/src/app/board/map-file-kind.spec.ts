import { describe, expect, it } from 'vitest';
import { mapFileKind } from './map-file-kind';

const file = (name: string, type = '') => new File(['x'], name, { type });

describe('mapFileKind', () => {
  it('takes pictures for the map picture', () => {
    for (const name of ['cave.png', 'cave.JPG', 'cave.webp', 'cave.gif', 'no-extension']) {
      expect(mapFileKind(file(name)), name).toBe('picture');
    }
  });

  it('knows a RemoteRPG map by its .rrpgmap, also when the browser renamed a second download', () => {
    for (const name of ['Kryptan.rrpgmap.zip', 'Kryptan.RRPGMAP.ZIP', 'Kryptan.rrpgmap (1).zip']) {
      expect(mapFileKind(file(name, 'application/zip')), name).toBe('rrpg');
    }
  });

  it('takes Universal VTT files, and any other zip, for a Universal VTT map', () => {
    for (const name of ['cave.dd2vtt', 'cave.DF2VTT', 'cave.uvtt', 'cave.zip']) {
      expect(mapFileKind(file(name)), name).toBe('vtt');
    }
    expect(mapFileKind(file('download', 'application/zip'))).toBe('vtt');
  });
});
