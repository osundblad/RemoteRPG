import { TestBed } from '@angular/core/testing';
import { provideRouter, withHashLocation } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { PictureMaker, SaveFormat } from '../pictures/picture-maker.service';
import { TokenPictures } from '../tokens/token-pictures.service';
import { Box, Source } from '../tokens/token-rendering';
import { ConfirmService } from '../ui/confirm';
import { UnsavedWork } from '../ui/unsaved-work';
import { WRITE_DELAY_MS } from '../pictures/picture-work';
import { PICTURE_TOOL_KEY, PictureToolPage, storedSaving } from './picture-tool-page';

const TYPES = { auto: 'jpeg', webp: 'webp', jpeg: 'jpeg', png: 'png' };

/** The page with stand-ins for what draws: pictures are 400 by 300, and a file is as large as it has pixels / 100. */
async function render({ webp = true, opaque = true, moves = false } = {}) {
  const maker = {
    open: vi.fn(async (file: File) => {
      if (!file.name.endsWith('.png')) {
        throw new Error('no picture');
      }
      const source = { image: document.createElement('img'), width: 400, height: 300 };
      return { source, moves };
    }),
    draw: vi.fn(async (_s: Source, _crop: Box, size: { width: number; height: number }) => ({
      canvas: Object.assign(document.createElement('canvas'), size),
      opaque,
    })),
    write: vi.fn(
      async ({ canvas }: { canvas: HTMLCanvasElement }, format: SaveFormat, _quality: number) =>
        new Blob(['x'.repeat((canvas.width * canvas.height) / 100)], {
          type: `image/${opaque ? TYPES[format] : 'webp'}`,
        }),
    ),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([], withHashLocation()),
      ...provideBoardStore({ me: () => null }),
      { provide: PictureMaker, useValue: maker },
      { provide: TokenPictures, useValue: { writesWebp: async () => webp } },
    ],
  });
  const fixture = TestBed.createComponent(PictureToolPage);
  const el = fixture.nativeElement as HTMLElement;
  const settle = async (ms = 0) => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  };
  await settle();
  const add = async (...files: File[]) => {
    const input = el.querySelector<HTMLInputElement>('input[name=picture]')!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle(WRITE_DELAY_MS);
  };
  const press = async (text: string) => {
    [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!.click();
    await settle(WRITE_DELAY_MS);
  };
  const pick = async (label: string) => {
    el.querySelector<HTMLInputElement>(`input[type=radio][aria-label="${label}"]`)!.click();
    await settle(WRITE_DELAY_MS);
  };
  const field = (name: string) => el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const type = async (name: string, value: string, event = 'change') => {
    field(name).value = value;
    field(name).dispatchEvent(new Event(event));
    await settle(WRITE_DELAY_MS);
  };
  const crop = () => ['x', 'y', 'width', 'height'].map((f) => Number(field(`crop-${f}`).value));
  const text = () => el.textContent!.replace(/\s+/g, ' ');
  return { fixture, el, maker, settle, add, press, pick, field, type, crop, text };
}

const cave = () => new File(['x'.repeat(5000)], 'cave.big.png', { type: 'image/png' });

describe('PictureToolPage', () => {
  const saved = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    saved.mockReset();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved(this.download);
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('starts empty, then shows a picture, all of it kept, and how large a file comes of it', async () => {
    const page = await render();
    expect(page.text()).toContain('Add a map, a portrait or any other picture');
    await page.add(cave());
    expect(page.crop()).toEqual([0, 0, 400, 300]);
    const sizes = [...page.el.querySelectorAll('.sizes > *')].map((e) => e.textContent);
    expect(sizes).toEqual(['Before', '4.9 KB', '400 × 300', 'After', '1.2 KB', '400 × 300']);
    expect(page.text()).toContain('Automatic saves it as JPEG.');
    expect(page.el.querySelector('[role=status].sr-only')?.textContent).toBe(
      'Crop 400 by 300. Saved as 400 by 300, 1.2 KB.',
    );
  });

  it('shows the picture as it was decoded, and makes no address for the file added', async () => {
    const page = await render();
    const file = cave();
    await page.add(file);
    const { source } = await page.maker.open.mock.results[0].value;
    expect(page.el.querySelector('app-picture-cropper img')).toBe(source.image);
    expect(URL.createObjectURL).toHaveBeenCalled(); // for what was written
    expect(URL.createObjectURL).not.toHaveBeenCalledWith(file);
  });

  it('downloads the picture cropped and made smaller, under its own name', async () => {
    const page = await render();
    await page.add(cave());
    await page.type('crop-width', '200');
    await page.type('crop-x', '50');
    await page.pick('50%');
    await page.press('Download');
    expect(page.maker.draw).toHaveBeenLastCalledWith(
      expect.anything(),
      { x: 50, y: 0, width: 200, height: 300 },
      { width: 100, height: 150 },
    );
    expect(saved).toHaveBeenCalledExactlyOnceWith('cave.big.jpg');
  });

  it('downloads what is set now, though the file shown is of a moment ago', async () => {
    const page = await render();
    await page.add(cave());
    page.field('crop-width').value = '100';
    page.field('crop-width').dispatchEvent(new Event('change'));
    [...page.el.querySelectorAll('button')]
      .find((b) => b.textContent!.trim() === 'Download')!
      .click();
    await page.settle();
    expect(page.maker.draw).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ width: 100 }),
      { width: 100, height: 300 },
    );
    expect(saved).toHaveBeenCalledOnce();
  });

  it('makes a square, and gives the free crop back while the square is untouched', async () => {
    const page = await render();
    await page.add(cave());
    await page.type('crop-height', '100');
    await page.pick('Square');
    expect(page.crop()).toEqual([150, 0, 100, 100]);
    await page.pick('Free');
    expect(page.crop()).toEqual([0, 0, 400, 100]);

    await page.pick('Square');
    await page.type('crop-width', '60');
    expect(page.crop()).toEqual([150, 0, 60, 60]);
    await page.pick('Free');
    expect(page.crop()).toEqual([150, 0, 60, 60]);
    await page.press('Whole picture');
    expect(page.crop()).toEqual([0, 0, 400, 300]);
  });

  it('puts a number back that the picture has no room for', async () => {
    const page = await render();
    await page.add(cave());
    await page.type('crop-width', '9999');
    expect(page.field('crop-width').value).toBe('400');
    await page.type('crop-x', '10');
    expect(page.field('crop-x').value).toBe('0');
  });

  it('takes a width or height to save in, the other following, never larger than the crop', async () => {
    const page = await render();
    await page.add(cave());
    await page.type('saveWidth', '100');
    expect(page.field('saveHeight').value).toBe('75');
    expect(page.text()).toContain('For a map: fewer pixels cover fewer squares.');
    await page.type('saveHeight', '9999');
    expect(page.field('saveWidth').value).toBe('400');
  });

  it('writes another quality or format of what is drawn already', async () => {
    const page = await render();
    await page.add(cave());
    await page.type('quality', '40', 'input');
    expect(page.maker.write).toHaveBeenLastCalledWith(expect.anything(), 'auto', 0.4);
    await page.pick('PNG');
    expect(page.maker.write).toHaveBeenLastCalledWith(expect.anything(), 'png', 0.4);
    expect(page.field('quality')).toBeNull();
    expect(page.maker.draw).toHaveBeenCalledOnce();
    expect(storedSaving()).toEqual({ format: 'png', quality: 0.4, shape: 'free' });
  });

  it('says when a file is not smaller, is written in another format, or would stand still', async () => {
    const page = await render({ opaque: false, moves: true });
    await page.add(new File(['x'], 'a.png'));
    expect(page.text()).toContain('Automatic saves it as WebP, as parts of it are see-through.');
    expect(page.text()).toContain('Not smaller than the file you added.');
    expect(page.text()).toContain('what is saved of it stands still');
    await page.pick('JPEG');
    expect(page.text()).toContain('A JPEG cannot be see-through');
  });

  it('offers no WebP where the browser cannot write it', async () => {
    localStorage.setItem(PICTURE_TOOL_KEY, '{"format":"webp","quality":7,"shape":"square"}');
    const page = await render({ webp: false });
    await page.add(cave());
    expect(page.el.querySelector('[aria-label=WebP]')).toBeNull();
    expect(page.text()).toContain('This browser cannot save WebP.');
    expect(page.maker.write).toHaveBeenLastCalledWith(expect.anything(), 'auto', 0.85);
    expect(page.crop()).toEqual([50, 0, 300, 300]); // the square is remembered
  });

  it('shows the result, and the same part before it was written', async () => {
    const page = await render();
    await page.add(cave());
    await page.pick('Result');
    expect(page.el.querySelector<HTMLElement>('.result img')!.hidden).toBe(false);
    await page.press('Show the original');
    expect(page.el.querySelector<HTMLElement>('.result img')!.hidden).toBe(true);
    expect(page.el.querySelector('.result canvas')).not.toBeNull();
  });

  it('says why nothing could be written, and tries again', async () => {
    const page = await render();
    page.maker.draw.mockRejectedValueOnce(new Error('It is too large for this browser.'));
    await page.add(cave());
    expect(page.el.querySelector('[role=alert]')?.textContent).toContain('too large');
    await page.press('Download');
    expect(saved).toHaveBeenCalledOnce();
    expect(page.el.querySelector('[role=alert]')).toBeNull();
  });

  it('takes one picture at a time, and says what it cannot read', async () => {
    const page = await render();
    await page.add(cave(), new File([], 'b.png'));
    expect(page.text()).toContain('cave.big.png is here, the others were left out.');
    await page.add(new File([], 'notes.txt'));
    expect(page.text()).toContain('Could not read notes.txt.');
    expect(page.crop()).toEqual([0, 0, 400, 300]);
  });

  it('asks before another picture takes the place of changes not downloaded', async () => {
    const page = await render();
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(false);
    await page.add(cave());
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    await page.add(cave());
    expect(ask).not.toHaveBeenCalled(); // nothing was done to it

    await page.type('crop-width', '200');
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    await page.add(cave());
    expect(ask).toHaveBeenCalledOnce();
    expect(page.crop()[2]).toBe(200);

    await page.press('Download');
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    await page.add(cave());
    expect(ask).toHaveBeenCalledOnce();
    expect(page.crop()[2]).toBe(400);
  });

  it('keeps a new version from loading over a picture', async () => {
    const page = await render();
    const work = TestBed.inject(UnsavedWork);
    expect(work.anyOpen()).toBe(false);
    await page.add(cave());
    expect(work.anyOpen()).toBe(true);
  });
});
