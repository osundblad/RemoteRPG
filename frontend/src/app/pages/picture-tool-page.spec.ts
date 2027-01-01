import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
  withHashLocation,
} from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CampaignApiService } from '../core/campaign-api.service';
import { ImageType } from '../core/models';
import { setTabParticipant } from '../core/tab-login';
import { NoticeService } from '../ui/notices';
import { PictureMaker, SaveFormat } from '../pictures/picture-maker.service';
import { TokenPictures } from '../tokens/token-pictures.service';
import { Box, Source } from '../tokens/token-rendering';
import { ConfirmService } from '../ui/confirm';
import { UnsavedWork } from '../ui/unsaved-work';
import { WRITE_DELAY_MS } from '../pictures/picture-work';
import { PICTURE_TOOL_KEY, PictureToolPage, storedSaving } from './picture-tool-page';

const TYPES = { auto: 'jpeg', webp: 'webp', jpeg: 'jpeg', png: 'png' };

/** The page with stand-ins for what draws: pictures are 400 by 300, and a file is as large as it has pixels / 100. */
async function render({
  webp = true,
  opaque = true,
  moves = false,
  role = null as 'GM' | 'PLAYER' | null,
  query = {} as Record<string, string>,
} = {}) {
  const store = {
    me: signal(role && { role, sessionId: 's1', sessionName: 'Lost Mine', participantId: 'p1' }),
    board: signal(null),
    restore: vi.fn(async () => role !== null),
    boardIsCurrent: () => true,
    viewAsPlayers: () => false,
    uploadImage: vi.fn(async (_file: File, _type: ImageType) => 'i1'),
  };
  const campaignApi = {
    board: vi.fn((_id: string): Observable<unknown> => of({ settings: { tokenPictureSize: 128 } })),
  };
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
      ...provideBoardStore(store),
      { provide: CampaignApiService, useValue: campaignApi },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
      },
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
  const use = async (kind: ImageType) => {
    const select = el.querySelector('select')!;
    select.value = kind;
    select.dispatchEvent(new Event('change'));
    await settle(WRITE_DELAY_MS);
  };
  const told = () =>
    TestBed.inject(NoticeService)
      .notices()
      .map((n) => n.text);
  const problem = () => el.querySelector('[role=alert]')?.textContent?.trim();
  return {
    store,
    campaignApi,
    use,
    told,
    problem,
    fixture,
    el,
    maker,
    settle,
    add,
    press,
    pick,
    field,
    type,
    crop,
    text,
  };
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

  describe('Add to campaign', () => {
    const heard = vi.fn();
    beforeEach(() => {
      heard.mockReset();
      const post = (...[message]: unknown[]) => heard(message);
      vi.stubGlobal(
        'BroadcastChannel',
        class {
          postMessage = post;
          close = () => undefined;
        },
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    it.each([
      { role: null },
      { role: 'PLAYER' as const },
      { role: 'GM' as const, query: { for: 'another' } },
    ])('is not there with %o', async (who) => {
      const page = await render(who);
      await page.add(cave());
      expect(page.el.querySelector('select')).toBeNull();
      expect(page.text()).not.toContain('Add to Lost Mine');
      expect(page.text()).toContain('choose Upload... where the picture is picked');
    });

    it('adds the picture as it is set, under the name typed, and says where it is found', async () => {
      const page = await render({ role: 'GM' });
      await page.add(cave());
      expect(page.field('pictureName').value).toBe('cave.big');
      await page.type('pictureName', '"Cave"/east', 'input');
      await page.use('OBJECT');
      await page.pick('50%');
      expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(true);
      await page.press('Add to Lost Mine');
      const [file, type] = page.store.uploadImage.mock.calls[0];
      expect([file.name, file.size, type]).toEqual(["'Cave'-east.jpeg", 300, 'OBJECT']);
      expect(page.told()).toEqual([
        "Added 'Cave'-east to the object pictures of Lost Mine. Search for it where you choose an object's picture.",
      ]);
      expect(heard).toHaveBeenCalledExactlyOnceWith({
        campaign: 's1',
        images: [expect.objectContaining({ id: 'i1', name: "'Cave'-east", type: 'OBJECT' })],
      });
      expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    });

    it('suggests another name for the next part, and adds the same one once', async () => {
      const page = await render({ role: 'GM', query: { for: 's1', kind: 'HANDOUT' } });
      await page.add(cave());
      await page.press('Add to Lost Mine');
      expect(page.field('pictureName').value).toBe('cave.big 2');
      await page.press('Add to Lost Mine');
      // Sent again under the same name, as it may be deleted since: the server keeps one of the two.
      expect(page.store.uploadImage.mock.lastCall![0].name).toBe('cave.big.jpeg');
      expect(page.told()).toContain('cave.big is among the handout pictures of Lost Mine already.');
      expect(page.field('pictureName').value).toBe('cave.big 2');
      expect(heard).toHaveBeenCalledOnce();

      page.store.uploadImage.mockResolvedValue('i2');
      await page.press('Add to Lost Mine');
      expect(heard).toHaveBeenCalledTimes(2);
      expect(heard.mock.lastCall![0].images[0]).toMatchObject({ id: 'i2', name: 'cave.big' });
      await page.type('crop-width', '100');
      await page.press('Add to Lost Mine');
      expect(page.store.uploadImage.mock.lastCall![0].name).toBe('cave.big 2.jpeg');
      expect(page.field('pictureName').value).toBe('cave.big 3');
    });

    it('leaves characters nobody sees out of the name of a file', async () => {
      const page = await render({ role: 'GM', query: { kind: 'OBJECT' } });
      await page.add(new File(['x'], ['a', 'b.png'].join(String.fromCharCode(10))));
      await page.press('Add to Lost Mine');
      expect(page.store.uploadImage.mock.calls[0][0].name).toBe('ab.jpeg');
    });

    it('asks what the picture is for before it is added', async () => {
      const page = await render({ role: 'GM' });
      await page.add(cave());
      await page.press('Add to Lost Mine');
      expect(page.problem()).toBe('Choose what it is for first.');
      expect(page.store.uploadImage).not.toHaveBeenCalled();
      await page.use('BACKGROUND');
      expect(page.problem()).toBeUndefined();
    });

    it("gives a token the campaign's size, which can be changed, and anything else its own again", async () => {
      const page = await render({ role: 'GM' });
      await page.add(cave());
      await page.use('TOKEN');
      expect(page.campaignApi.board).toHaveBeenCalledExactlyOnceWith('s1');
      expect(page.field('saveHeight').value).toBe('128');
      await page.type('crop-height', '100');
      expect(page.field('saveHeight').value).toBe('100'); // never larger than the crop
      await page.use('OBJECT');
      expect(page.field('saveHeight').value).toBe('100');
      await page.press('Whole picture');
      expect(page.field('saveHeight').value).toBe('300');
      await page.use('TOKEN');
      await page.pick('50%');
      expect(page.field('saveHeight').value).toBe('150');
      vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
      await page.add(cave());
      expect(page.field('saveHeight').value).toBe('128');
      expect(page.campaignApi.board).toHaveBeenCalledOnce();
    });

    it("waits for the campaign's size before a token is added", async () => {
      const page = await render({ role: 'GM' });
      const answer = new Subject<unknown>();
      page.campaignApi.board.mockReturnValue(answer);
      await page.add(cave());
      await page.use('TOKEN');
      await page.press('Add to Lost Mine');
      expect(page.store.uploadImage).not.toHaveBeenCalled();
      // Until it is there, what it is for stays, and leaving asks first.
      expect(page.el.querySelector('select')!.disabled).toBe(true);
      expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(true);
      answer.next({ settings: { tokenPictureSize: 128 } });
      answer.complete();
      await page.settle(WRITE_DELAY_MS);
      expect(page.maker.draw.mock.lastCall![2].height).toBe(128);
      expect(page.store.uploadImage).toHaveBeenCalledOnce();
      expect(page.el.querySelector('select')!.disabled).toBe(false);
      expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    });

    it.each(['another picture', 'another crop'])(
      "adds nothing, and says so, when %s was chosen while the campaign's size was awaited",
      async (chosen) => {
        const page = await render({ role: 'GM' });
        vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
        const answer = new Subject<unknown>();
        page.campaignApi.board.mockReturnValue(answer);
        await page.add(cave());
        await page.type('crop-width', '100');
        await page.use('TOKEN');
        await page.press('Add to Lost Mine');
        if (chosen === 'another picture') {
          await page.add(new File(['x'], 'secret.png'));
        } else {
          await page.press('Whole picture');
        }
        answer.next({ settings: { tokenPictureSize: 128 } });
        answer.complete();
        await page.settle(WRITE_DELAY_MS);
        expect(page.store.uploadImage).not.toHaveBeenCalled();
        expect(page.problem()).toBe(
          'The picture was changed meanwhile, so it was not added. Add it again.',
        );
      },
    );

    it("gives a token the campaign's size once it is known which one the tab is in", async () => {
      const page = await render({ role: 'GM', query: { kind: 'TOKEN' } });
      const me = page.store.me();
      page.store.me.set(null);
      await page.add(cave());
      expect(page.campaignApi.board).not.toHaveBeenCalled();
      page.store.me.set(me);
      await page.settle(WRITE_DELAY_MS);
      await page.settle();
      expect(page.field('saveHeight').value).toBe('128');
    });

    it('says so when the picture was changed while it was being added', async () => {
      const page = await render({ role: 'GM', query: { kind: 'OBJECT' } });
      await page.add(cave());
      let written!: (blob: Blob) => void;
      page.maker.write.mockReturnValueOnce(new Promise((resolve) => (written = resolve)));
      await page.pick('50%');
      await page.press('Add to Lost Mine');
      await page.pick('25%');
      written(new Blob(['x'], { type: 'image/png' }));
      await page.settle(WRITE_DELAY_MS);
      expect(page.problem()).toBe(
        'The picture was changed meanwhile, so it was not added. Add it again.',
      );
      expect(page.store.uploadImage).not.toHaveBeenCalled();
    });

    it('leaves a token its size when that of the campaign is not known, and asks again', async () => {
      const page = await render({ role: 'GM' });
      page.campaignApi.board.mockReturnValueOnce(throwError(() => new Error('away')));
      await page.add(cave());
      await page.use('TOKEN');
      expect(page.field('saveHeight').value).toBe('300');
      await page.use('TOKEN');
      expect(page.field('saveHeight').value).toBe('128');
    });

    it('keeps the picture, and says why, when it is too large or cannot be added', async () => {
      const page = await render({ role: 'GM', query: { kind: 'TOKEN' } });
      page.maker.write.mockResolvedValue(
        new Blob([new Uint8Array(3 * 1024 * 1024)], { type: 'image/png' }),
      );
      await page.add(cave());
      await page.press('Add to Lost Mine');
      expect(page.problem()).toBe("A token's picture can be at most 2 MB. This is 3 MB.");
      expect(page.store.uploadImage).not.toHaveBeenCalled();

      await page.use('BACKGROUND');
      page.store.uploadImage.mockRejectedValueOnce(new Error('the server is away'));
      await page.press('Add to Lost Mine');
      expect(page.problem()).toBe(
        'Could not add the picture: the server is away. It is still here: try again, or download it.',
      );
      await page.press('Add to Lost Mine');
      expect(page.problem()).toBeUndefined();
      expect(page.store.uploadImage).toHaveBeenCalledTimes(2);
    });

    it('leads back to the pictures it was opened from, with the one added selected', async () => {
      const page = await render({
        role: 'GM',
        query: { for: 's1', kind: 'OBJECT', from: 'campaign' },
      });
      const back = () => page.el.querySelector('a.back')!.getAttribute('href');
      expect(back()).toBe('#/admin/pictures/s1?from=campaign');
      await page.add(cave());
      await page.press('Add to Lost Mine');
      expect(back()).toBe('#/admin/pictures/s1?from=campaign&picture=i1');
    });

    it('asks who is here only when the tab has a campaign login', async () => {
      expect((await render()).store.restore).not.toHaveBeenCalled();
      TestBed.resetTestingModule();
      setTabParticipant('p1');
      expect((await render({ role: 'GM' })).store.restore).toHaveBeenCalledOnce();
      setTabParticipant(null);
    });
  });
});
