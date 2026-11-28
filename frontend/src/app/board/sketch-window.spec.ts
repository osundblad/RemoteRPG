import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SketchWindow } from './sketch-window';

describe('SketchWindow', () => {
  let made = 0;
  const revoked: string[] = [];

  beforeEach(() => {
    made = 0;
    revoked.length = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:picture-${++made}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setup(name = 'Old mill') {
    const fixture = TestBed.createComponent(SketchWindow);
    const picture = new Blob(['png'], { type: 'image/png' });
    fixture.componentRef.setInput('picture', picture);
    fixture.componentRef.setInput('name', name);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
    return { fixture, el, picture, button };
  }

  it('shows the picture under the map name, to download as a PNG named after the map', () => {
    const { el } = setup('Old mill: cellar?');
    expect(el.querySelector('.name')!.textContent).toContain('Old mill: cellar?');
    expect(el.querySelector('img')!.getAttribute('src')).toBe('blob:picture-1');
    const download = el.querySelector('a')!;
    expect(download.textContent).toContain('Download');
    expect(download.getAttribute('href')).toBe('blob:picture-1');
    // What a file name may not hold is left out.
    expect(download.getAttribute('download')).toBe('Old mill  cellar (hand-drawn).png');
  });

  it('lets go of the old picture when a new one comes, and of the last when it closes', () => {
    const { fixture, el } = setup();
    fixture.componentRef.setInput('picture', new Blob(['png2'], { type: 'image/png' }));
    fixture.detectChanges();
    expect(el.querySelector('img')!.getAttribute('src')).toBe('blob:picture-2');
    expect(revoked).toEqual(['blob:picture-1']);

    fixture.destroy();
    expect(revoked).toEqual(['blob:picture-1', 'blob:picture-2']);
  });

  it('asks for other options with its Options button, to draw the view anew', () => {
    const { fixture, button } = setup();
    const asked = vi.fn();
    fixture.componentInstance.optionsRequested.subscribe(asked);
    button('Options')!.click();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('closes with its close button', () => {
    const { fixture, el } = setup();
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    (el.querySelector('button[aria-label="Close the picture"]') as HTMLButtonElement).click();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('copies the picture to the clipboard as a PNG, where the browser lets it', async () => {
    const write = vi.fn(() => Promise.resolve());
    class FakeClipboardItem {
      constructor(readonly items: Record<string, Blob>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { write } });
    const { fixture, picture, button } = setup();

    button('Copy')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(write).toHaveBeenCalledTimes(1);
    const [items] = write.mock.calls[0] as unknown as [FakeClipboardItem[]];
    expect(items[0].items).toEqual({ 'image/png': picture });
    expect(button('Copied')).toBeDefined();
  });

  it('offers no copying where the browser cannot put a picture on the clipboard', () => {
    vi.stubGlobal('ClipboardItem', undefined);
    const { button } = setup();
    expect(button('Copy')).toBeUndefined();
  });
});
