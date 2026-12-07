import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob, downloadText, safeFileName, saveYaml, sheetFileName } from './download';

import { fakeSavePicker } from '../../testing/save-picker';

describe('downloads', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** Catches what a download offers: the link clicked, and the blob behind its address. */
  function catchDownloads() {
    vi.useFakeTimers();
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return `blob:${blobs.length}`;
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const links: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      links.push(this);
    });
    return { blobs, links, revoke };
  }

  it('offers a blob under its file name, and lets its address go once clicked', () => {
    const { blobs, links, revoke } = catchDownloads();
    const blob = new Blob(['x']);

    downloadBlob('maps.zip', blob);

    expect(blobs).toEqual([blob]);
    expect(links.map((l) => [l.download, l.href])).toEqual([['maps.zip', 'blob:1']]);
    expect(revoke).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledWith('blob:1');
  });

  it('offers text as a YAML file, or as the type given', async () => {
    const { blobs, links } = catchDownloads();

    downloadText('Orc.yaml', 'name: Orc');
    downloadText('loot.txt', 'A sword', 'text/plain');

    expect(links.map((l) => l.download)).toEqual(['Orc.yaml', 'loot.txt']);
    expect(blobs.map((b) => b.type)).toEqual(['application/yaml', 'text/plain']);
    expect(await blobs[0].text()).toBe('name: Orc');
  });

  describe('saving YAML through the Save dialog', () => {
    it('offers the name and the YAML type, and writes the text to the file picked', async () => {
      const { links } = catchDownloads();
      const { picker, written, closed } = fakeSavePicker();

      await saveYaml('Sasserine settings.yaml', 'stats: {}');

      expect(picker).toHaveBeenCalledWith({
        suggestedName: 'Sasserine settings.yaml',
        types: [{ description: 'YAML file', accept: { 'application/yaml': ['.yaml', '.yml'] } }],
      });
      expect(written).toEqual(['stats: {}']);
      expect(closed).toHaveBeenCalled();
      expect(links).toEqual([]);
    });

    it('saves nothing when the dialog is cancelled', async () => {
      const { links } = catchDownloads();
      const { written } = fakeSavePicker('cancel');

      await saveYaml('a.yaml', 'x');

      expect(written).toEqual([]);
      expect(links).toEqual([]);
    });

    it('downloads the file where the browser refuses the dialog, or has none', async () => {
      const { links } = catchDownloads();
      fakeSavePicker('refuse');
      await saveYaml('a.yaml', 'x');
      vi.unstubAllGlobals();
      await saveYaml('b.yaml', 'y');

      expect(links.map((l) => l.download)).toEqual(['a.yaml', 'b.yaml']);
    });
  });

  it('makes names safe as file names, keeping letters of any language', () => {
    expect(safeFileName('Åsa: the 2nd/3rd', 'table')).toBe('Åsa_ the 2nd_3rd');
    expect(safeFileName('a-b_c d', 'table')).toBe('a-b_c d');
    expect(safeFileName(' ?? ', 'table')).toBe('_');
    expect(safeFileName('   ', 'table')).toBe('table');
  });

  it("names a character's sheet file after the character", () => {
    expect(sheetFileName('Orc 2')).toBe('Orc 2.yaml');
    expect(sheetFileName('a/b:c')).toBe('a_b_c.yaml');
    expect(sheetFileName('  ')).toBe('character.yaml');
  });
});
