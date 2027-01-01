import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, withHashLocation } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { recordingContext } from '../../testing/recording-context';
import { unzip } from '../../testing/zip';
import { AdminApiService } from '../core/admin-api.service';
import { AuthService } from '../core/auth.service';
import { LibraryApiService } from '../core/library-api.service';
import { LIBRARY_TAB, onLibraryAdded } from '../core/library-tab';
import { TOKEN_MAKER_TAB } from '../core/token-maker-tab';
import { CLOSE_WAIT_MS } from '../ui/back-to-game';
import { setTabParticipant } from '../core/tab-login';
import { TokenPicture } from '../tokens/token-batch';
import { TokenEditor } from '../tokens/token-editor';
import { TokenPictures } from '../tokens/token-pictures.service';
import { Cut, DEFAULT_LOOK, TokenLook } from '../tokens/token-rendering';
import { NoticeService } from '../ui/notices';
import { LOOK_KEY, PREVIEW_DELAY_MS, storedLook, TokenMakerPage } from './token-maker-page';
import { UnsavedWork } from '../ui/unsaved-work';

interface Options {
  role?: 'GM' | 'PLAYER' | null;
  email?: string | null;
  canEdit?: boolean;
  webp?: boolean;
  /** Whether the example the page starts with can be read; without it the page starts empty. */
  example?: boolean;
}

/** The page for a visitor, or whoever the options say. */
async function render({
  role = null,
  email = null,
  canEdit = false,
  webp = true,
  example = false,
}: Options = {}) {
  setTabParticipant(role && 'p1');
  const store = {
    me: signal(role && { role, sessionId: 's1', sessionName: 'Lost Mine' }),
    isGm: signal(role === 'GM'),
    restore: vi.fn(async () => role !== null),
  };
  const auth = { load: vi.fn(async () => null), signedIn: signal(!!email) };
  const adminApi = {
    importImages: vi.fn((_id: string, _file: File) =>
      of({ images: [{}, {}], skipped: 0, existing: 1 }),
    ),
  };
  const libraryApi = {
    libraryAccess: vi.fn(() => of({ canEdit, canDownloadSeveral: false })),
    libraryLabels: vi.fn(() => of([])),
    uploadLibraryImage: vi.fn((_file: File) => of({})),
  };
  const pictures = {
    open: vi.fn(async (blob: Blob) => {
      if (!(await blob.text()).startsWith('pic')) {
        throw new Error('no picture');
      }
      return { width: 400, height: 400, thumbnail: 'data:p' };
    }),
    example: vi.fn(async () => {
      if (!example) {
        throw new Error('no example');
      }
      return { name: 'wizard', blob: new Blob(['pic']), width: 400, height: 400, thumbnail: '' };
    }),
    source: vi.fn(async () => ({ image: document.createElement('img'), width: 400, height: 400 })),
    thumbnail: vi.fn(async () => 'data:t'),
    token: vi.fn(
      async (_p: TokenPicture, { circle }: Cut, look: TokenLook) =>
        new Blob([`x=${circle.x}`], { type: `image/${look.format}` }),
    ),
    writesWebp: vi.fn(async () => webp),
    forget: vi.fn(),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([], withHashLocation()),
      ...provideBoardStore(store),
      { provide: AuthService, useValue: auth },
      { provide: AdminApiService, useValue: adminApi },
      { provide: LibraryApiService, useValue: libraryApi },
      { provide: TokenPictures, useValue: pictures },
    ],
  });
  const fixture = TestBed.createComponent(TokenMakerPage);
  const el = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve));
    }
    fixture.detectChanges();
  };
  await settle();
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text);
  const click = async (text: string) => {
    button(text)!.click();
    await settle();
  };
  const press = async (label: string) => {
    el.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
    await settle();
  };
  const add = async (...files: File[]) => {
    const input = el.querySelector<HTMLInputElement>('input[name=tokenPictures]')!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle();
  };
  /** A key pressed on the picture in the frame. */
  const key = async (name: string, shiftKey = false) => {
    el.querySelector('canvas')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, shiftKey }),
    );
    await settle();
  };
  const change = async (name: string, value: string, event = 'change') => {
    const field = el.querySelector<HTMLInputElement>(`[name=${name}]`)!;
    field.value = value;
    field.dispatchEvent(new Event(event));
    await settle();
  };
  const name = () => el.querySelector<HTMLInputElement>('input.name')!;
  const notices = () =>
    TestBed.inject(NoticeService)
      .notices()
      .map((n) => n.text);
  return {
    fixture,
    el,
    store,
    auth,
    adminApi,
    libraryApi,
    pictures,
    settle,
    button,
    click,
    press,
    add,
    key,
    change,
    name,
    notices,
  };
}

const file = (name: string, content = 'pic') => new File([content], name);

describe('TokenMakerPage', () => {
  let saved: { name: string; blob: Blob }[];

  beforeEach(() => {
    saved = [];
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => `blob:${blobs.push(blob) - 1}`) as never;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push({ name: this.download, blob: blobs[Number(this.href.split(':')[1])] });
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      recordingContext(100, 100).ctx as never,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  /** The names and contents of the files in the zip saved last. */
  const zipped = async () =>
    [...unzip(new Uint8Array(await saved.at(-1)!.blob.arrayBuffer()))].map(
      ([name, data]) => `${name}: ${new TextDecoder().decode(data)}`,
    );

  it('starts with an example to try the tools on, which the first pictures added replace', async () => {
    const page = await render({ example: true });
    expect(page.name().value).toBe('wizard');
    expect(page.el.textContent).toContain('This one is an example');
    expect(page.button('Add pictures')!.classList).toContain('primary');
    expect(page.button('Done')!.classList).not.toContain('primary');
    await page.click('Done');
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);

    await page.add(file('a.txt', 'text'));
    expect(page.name().value).toBe('wizard'); // nothing to replace it with
    await page.add(file('elf.png'));
    expect(page.name().value).toBe('elf');
    expect(page.el.querySelectorAll('.pictures li')).toHaveLength(1);
    expect(page.el.textContent).not.toContain('This one is an example');
    expect(page.button('Done')!.classList).toContain('primary');
  });

  it('makes a token of one picture with nothing but Download', async () => {
    const page = await render();
    expect(page.el.textContent).toContain('Add a portrait, a monster');
    await page.add(file('elf.png'));

    expect(page.button('Done, next image')).toBeUndefined();
    expect(page.name().value).toBe('elf');
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    await page.click('Download');

    expect(saved.map((s) => s.name)).toEqual(['elf.webp']);
    expect(page.el.textContent).toContain('Kept. Move the picture to make another token from it.');
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);
  });

  it('makes several tokens of a picture, goes on to the next, and saves them all in a zip', async () => {
    const page = await render();
    await page.add(file('goblins.png'), file('elf.png'), file('a.txt', 'text'));
    expect(page.el.querySelector('.message')!.textContent).toContain(
      'Added 2 pictures. 1 file could not be read as a picture: a.txt',
    );
    await page.press('Close the message');
    expect(page.el.querySelector('.message')).toBeNull();
    expect(page.button('Download all (0)')!.disabled).toBe(true);

    await page.key('Enter', true); // Done
    expect(page.button('Done')!.disabled).toBe(true);
    await page.key('ArrowLeft', true);
    expect(page.name().value).toBe('goblins 2');
    await page.click('Done, next image');
    expect(page.name().value).toBe('elf');
    expect(page.el.textContent).toContain('Picture 2 of 2');
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    await page.key('Enter');
    expect(page.button('Done, next image')!.disabled).toBe(true);

    await page.click('Download all (3)');
    expect(saved[0].name).toBe('tokens.zip');
    const [first, second, third] = await zipped();
    expect(first).toBe('goblins 1.webp: x=200');
    expect(second).toMatch(/^goblins 2\.webp: x=2\d\d/);
    expect(third).toBe('elf.webp: x=200');
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);
  });

  it('gives tokens of one name files of their own in the zip', async () => {
    const page = await render();
    await page.add(file('a.png'), file('b.png'));
    for (const goOn of [true, false]) {
      page.name().value = 'Orc: chief';
      page.name().dispatchEvent(new Event('change'));
      await page.settle();
      await page.key('Enter', !goOn);
    }
    await page.click('Download all (2)');
    expect(await zipped()).toEqual(['Orc_ chief.webp: x=200', 'Orc_ chief-2.webp: x=200']);
  });

  it('opens a kept token from the list, and removes tokens and pictures with Undo', async () => {
    const page = await render();
    const undo = () => {
      const notices = TestBed.inject(NoticeService);
      notices.act(notices.notices().at(-1)!.id);
      return page.settle();
    };
    await page.add(file('orc.png'), file('elf.png'));
    await page.key('Enter');
    expect(page.name().value).toBe('elf');

    await page.press('Change orc');
    expect(page.name().value).toBe('orc');
    await page.press('Remove orc');
    expect(page.notices()).toEqual(['Removed orc.']);
    expect(page.el.querySelector('[aria-label="Change orc"]')).toBeNull();
    await undo();
    expect(page.el.querySelector('[aria-label="Change orc"]')).not.toBeNull();

    await page.press('Remove the picture orc');
    expect(page.el.querySelectorAll('.pictures li')).toHaveLength(1);
    await undo();
    expect(page.el.querySelectorAll('.pictures li')).toHaveLength(2);
    page.el.querySelectorAll<HTMLButtonElement>('.open')[1].click();
    await page.settle();
    expect(page.name().value).toBe('elf');
  });

  it('sets how all tokens look, and remembers it', async () => {
    const page = await render();
    await page.add(file('orc.png'));
    await page.change('size', '128');
    expect(page.el.querySelector<HTMLInputElement>('[name=border]')!.value).toBe('3.5'); // its share
    await page.change('border', '500');
    await page.change('format', 'png');
    expect(page.el.querySelector('[name=quality]')).toBeNull();
    await page.change('format', 'webp');
    await page.change('quality', '55', 'input');

    const look = storedLook();
    expect(look).toMatchObject({ size: 128, border: 0.25, format: 'webp', quality: 0.55 });
    await page.click('Download');
    expect(page.pictures.token.mock.calls.at(-1)![2]).toEqual(look);
  });

  it('leaves out what is kept and cannot be used', () => {
    localStorage.setItem(
      LOOK_KEY,
      '{"size":99,"border":3,"borderColor":"red","format":"gif","quality":0}',
    );
    expect(storedLook()).toEqual(DEFAULT_LOOK);
  });

  it('saves PNG where the browser cannot write WebP, and says so', async () => {
    const page = await render({ webp: false });
    await page.add(file('orc.png'));
    expect(page.el.textContent).toContain(
      'This browser cannot save WebP, so tokens are saved as PNG.',
    );
    expect(page.el.querySelector('[name=quality]')).toBeNull();
    await page.click('Download');
    expect(saved[0].name).toBe('orc.png');
  });

  it('shows the token as its file will be once it rests, with the size of the file', async () => {
    const page = await render();
    await page.add(file('orc.png'));
    await new Promise((resolve) => setTimeout(resolve, PREVIEW_DELAY_MS + 30));
    await page.settle();
    expect(page.el.querySelector('app-token-preview img')).not.toBeNull();
    expect(page.el.textContent).toContain('The file is about 5 B.');
    expect(page.el.textContent).not.toContain('may look blurry');
    await page.change('size', '512');
    expect(page.el.textContent).not.toContain('may look blurry'); // 400 of 512
    for (let i = 0; i < 5; i++) {
      await page.press('Zoom in');
    }
    expect(page.el.textContent).toContain('may look blurry at 512 pixels');
    await page.press('Start over');
    await page.press('Zoom out');
    expect(page.el.textContent).not.toContain('may look blurry');
  });

  it('has the link to the feedback page in a new tab, so the pictures stay', async () => {
    const { el } = await render();
    const link = el.querySelector<HTMLAnchorElement>('app-page-header app-feedback-link a')!;
    expect([link.getAttribute('href'), link.target]).toEqual(['#/feedback', '_blank']);
  });

  /** The link to the image library in the page's header, if it is there. */
  const libraryLink = (el: HTMLElement) =>
    el.querySelector<HTMLAnchorElement>('app-page-header a[href="#/library"]');

  it.each([
    ['an admin', { email: 'admin@example.com' }],
    ['a GM without the sign-in gate', { role: 'GM' as const }],
  ])('has a link to the image library for %s who may add to it', async (_who, who) => {
    const { el } = await render({ ...who, canEdit: true });
    const link = libraryLink(el)!;
    expect(link.textContent).toBe('Image library (opens in another tab)');
    expect([link.target, link.rel]).toEqual([LIBRARY_TAB, 'noopener']); // the pictures stay
  });

  it.each([
    ['a visitor', {}],
    ['a player', { role: 'PLAYER' as const }],
    ['a GM who may not add to it', { role: 'GM' as const }],
    ['an account that may not add to it', { email: 'gm@example.com' }],
  ])('has no link to the image library for %s', async (_who, who) => {
    const { el } = await render(who);
    expect(libraryLink(el)).toBeNull();
  });

  it('has the link for buying the developer a tea before the way back', async () => {
    const { el } = await render();
    const tea = el.querySelector<HTMLAnchorElement>('app-page-header app-tea-link a')!;
    expect(tea.textContent).toContain('Buy me a tea');
    expect(tea.target).toBe('_blank'); // the pictures stay
    expect(tea.closest('app-tea-link')!.nextElementSibling!.classList).toContain('back');
  });

  describe('when something is under way', () => {
    /** Holds back every token drawn from now on; what it gives draws the one asked for last. */
    const holdBack = (page: Awaited<ReturnType<typeof render>>) => {
      let finish!: (blob: Blob) => void;
      page.pictures.token.mockImplementation(() => new Promise<Blob>((r) => (finish = r)));
      return () => finish;
    };
    const drawn = new Blob(['x'], { type: 'image/webp' });
    const passing = () => new Promise((resolve) => setTimeout(resolve, 20));

    it('sends nothing to the campaign once it is left', async () => {
      const page = await render({ role: 'GM' });
      await page.add(file('orc.png'));
      await page.click('Done');
      const finish = holdBack(page);
      await page.click('Add to campaign');
      page.fixture.destroy();
      finish()(drawn);
      await passing();
      expect(page.adminApi.importImages).not.toHaveBeenCalled();
    });

    it.each(['Download', 'Download all (1)'])(
      '%s saves nothing once it is left',
      async (button) => {
        const page = await render();
        await page.add(file('orc.png'), file('elf.png'));
        await page.click('Done');
        const finish = holdBack(page);
        await page.click(button);
        page.fixture.destroy();
        finish()(drawn);
        await passing();
        expect(saved).toEqual([]);
      },
    );

    it('reads no more pictures once it is left', async () => {
      const page = await render();
      let finish!: () => void;
      page.pictures.open.mockImplementation(
        () => new Promise((r) => (finish = () => r({ width: 1, height: 1, thumbnail: '' }))),
      );
      await page.add(file('a.png'), file('b.png'), file('c.png'));
      page.fixture.destroy();
      finish();
      await passing();
      expect(page.pictures.open).toHaveBeenCalledOnce();
    });

    it('still counts a token changed meanwhile as not saved', async () => {
      const page = await render();
      await page.add(file('orc.png'), file('elf.png'));
      await page.click('Done, next image');
      const finish = holdBack(page);
      await page.click('Download all (1)');
      const release = finish();
      await page.press('Change orc');
      const behind = page.el.querySelector<HTMLInputElement>('input[name=behind]')!;
      behind.checked = true;
      behind.dispatchEvent(new Event('change'));
      await page.settle();
      release(drawn);
      await page.settle();
      expect(saved).toHaveLength(1);
      expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    });
  });

  it('lets go of the pictures when it is left', async () => {
    const page = await render();
    expect(page.pictures.forget).not.toHaveBeenCalled();
    page.fixture.destroy();
    expect(page.pictures.forget).toHaveBeenCalledOnce();
  });

  it('takes files dropped anywhere on the page, but not other things dragged over it', async () => {
    const page = await render();
    const drag = (type: string, types: string[], files: File[] = []) => {
      const event = Object.assign(new Event(type, { cancelable: true }), {
        dataTransfer: { types, files },
      });
      page.el.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(drag('dragover', ['text/plain'])).toBe(false);
    expect(drag('drop', ['text/plain'])).toBe(false);
    expect(drag('dragover', ['Files'])).toBe(true);
    await page.settle();
    expect(page.el.querySelector('.dropping')).not.toBeNull();
    page.el.dispatchEvent(new Event('dragleave'));
    expect(drag('drop', ['Files'], [file('orc.png')])).toBe(true);
    await page.settle();
    expect(page.name().value).toBe('orc');
  });

  it('says when a picture cannot be shown, or a token not made', async () => {
    const page = await render();
    page.pictures.source.mockRejectedValue(new Error('gone'));
    page.pictures.token.mockRejectedValue(new Error('This browser cannot save the picture.'));
    page.pictures.thumbnail.mockRejectedValue(new Error('gone'));
    await page.add(file('orc.png'));
    await page.click('Download');
    expect(page.notices()).toEqual([
      'Could not show orc.',
      'Could not make the token: This browser cannot save the picture.',
    ]);
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    expect(page.el.querySelector('.token')!.textContent!.trim()).toBe('1'); // no small picture
  });

  describe('the color behind the picture', () => {
    /** The editor's side of taking a color: what a click on the picture gives. */
    const editor = (page: Awaited<ReturnType<typeof render>>) =>
      page.fixture.debugElement.query(By.directive(TokenEditor)).componentInstance as TokenEditor;
    const takes = async (page: Awaited<ReturnType<typeof render>>, color: string) => {
      await page.press('Take a color from the picture');
      expect(editor(page).picking()).toBe(true);
      editor(page).picking.set(false);
      editor(page).picked.emit(color);
      await page.settle();
    };
    const status = (page: Awaited<ReturnType<typeof render>>) =>
      page.el.querySelector('.placing [role=status]')!.textContent!.trim();
    /** The colors of the kept tokens drawn, in turn; the preview draws too, a little later, but no kept token. */
    const colors = (page: Awaited<ReturnType<typeof render>>) =>
      page.pictures.token.mock.calls.filter(([, cut]) => 'id' in cut).map(([, cut]) => cut.behind);
    const box = (page: Awaited<ReturnType<typeof render>>) =>
      page.el.querySelector<HTMLInputElement>('[name=behind]')!;
    const forAll = (page: Awaited<ReturnType<typeof render>>) => page.button('Use for all')!;

    it('is taken from each picture on the way through them, and saved with each token', async () => {
      const page = await render();
      await page.add(file('a.png'), file('b.png'));
      expect(box(page).checked).toBe(false);
      await takes(page, '#8a7765');
      expect(box(page).checked).toBe(true);
      expect(status(page)).toBe('Color taken: #8a7765.');
      await page.key('Enter');
      expect(status(page)).toBe('');
      expect(box(page).checked).toBe(true); // the next starts with it
      await takes(page, '#112233');
      await page.key('Enter');
      await page.click('Download all (2)');

      expect(colors(page).slice(-2)).toEqual(['#8a7765', '#112233']);
      const small = [...page.el.querySelectorAll<HTMLElement>('button.token img')];
      expect(small.map((i) => i.style.backgroundColor)).toEqual([
        'rgb(138, 119, 101)',
        'rgb(17, 34, 51)',
      ]);
      expect(localStorage.getItem(LOOK_KEY) ?? '').not.toContain('112233');
    });

    it('says what to do while one is picked, where there is none, and stops at the next thing done', async () => {
      const page = await render();
      await page.add(file('a.png'), file('b.png'));
      const dropper = page.el.querySelector('[aria-label="Take a color from the picture"]')!;
      await page.press('Take a color from the picture');
      expect(dropper.getAttribute('aria-pressed')).toBe('true');
      expect(
        document.activeElement === page.el.querySelector('canvas') || !page.el.isConnected,
      ).toBe(true);
      expect(status(page)).toBe('Click a color in the picture. Esc cancels.');
      editor(page).missed.emit();
      await page.settle();
      expect(status(page)).toBe('No color there. Click on the picture itself.');

      const stops = [
        () => page.press('Take a color from the picture'),
        () => page.press('Start over'),
        () => page.click('Done'),
        () => page.press('Change a'),
        () => page.press('Remove a'),
        () => page.press('Remove the picture b'),
      ];
      for (const stop of stops) {
        if (!editor(page).picking()) {
          await page.press('Take a color from the picture');
        }
        await stop();
        expect(editor(page).picking(), String(stop)).toBe(false);
      }
      expect(box(page).checked).toBe(false);
    });

    it('is switched off and on again with the same color', async () => {
      const page = await render();
      await page.add(file('a.png'));
      await takes(page, '#8a7765');
      box(page).click();
      await page.settle();
      const picker = page.el.querySelector('app-color-picker[name=behindColor]')!;
      expect(picker.classList).toContain('unseen');
      box(page).click();
      await page.settle();
      expect(picker.classList).not.toContain('unseen');
      await page.click('Download');
      expect(colors(page).at(-1)).toBe('#8a7765');
    });

    it('is given to all the tokens at once, with Undo', async () => {
      const page = await render();
      const undo = async () => {
        const notices = TestBed.inject(NoticeService);
        notices.act(notices.notices().at(-1)!.id);
        await page.settle();
      };
      await page.add(file('a.png'), file('b.png'));
      await page.key('Enter');
      expect(forAll(page).classList).toContain('unseen');
      await takes(page, '#112233');
      expect(forAll(page).classList).not.toContain('unseen');
      await page.click('Use for all');
      expect(page.notices().at(-1)).toBe(
        'The token you are done with now has this color behind the picture.',
      );
      await page.key('Enter');
      expect(forAll(page).classList).toContain('unseen');

      box(page).click(); // off, of the one just kept
      await page.settle();
      await page.click('Use for all');
      expect(page.notices().at(-1)).toBe('All 2 tokens now have no color behind the picture.');
      await undo();
      await page.click('Download all (2)');
      expect(colors(page).slice(-2)).toEqual(['#112233', null]);
    });
  });

  describe('beyond downloading', () => {
    it('a visitor is asked nothing and offered nothing', async () => {
      const page = await render();
      await page.add(file('orc.png'));
      expect(page.libraryApi.libraryAccess).not.toHaveBeenCalled();
      expect(page.store.restore).not.toHaveBeenCalled();
      expect(page.button('Add to campaign')).toBeUndefined();
      expect(page.button('Add to Library...')).toBeUndefined();
    });

    it('a player gets neither', async () => {
      const page = await render({ role: 'PLAYER' });
      await page.add(file('orc.png'));
      expect(page.button('Add to campaign')).toBeUndefined();
      expect(page.button('Add to Library...')).toBeUndefined();
    });

    it('a GM adds the kept tokens to the campaign as a zip', async () => {
      const page = await render({ role: 'GM' });
      await page.add(file('orc.png'));
      expect(page.button('Add to campaign')!.disabled).toBe(true);
      await page.click('Done');
      await page.click('Add to campaign');

      const [id, sent] = page.adminApi.importImages.mock.calls[0];
      expect(id).toBe('s1');
      expect([...unzip(new Uint8Array(await sent.arrayBuffer())).keys()]).toEqual(['orc.webp']);
      expect(page.notices()).toEqual([
        "Added 2 token pictures to Lost Mine; 1 was already there. Find them by name where you choose a token's picture.",
      ]);
      expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    });

    it('opened from the campaign, tells its board of the tokens and says where they are', async () => {
      const images = [{ id: 'i1' }, { id: 'i2' }];
      const board = new BroadcastChannel('rrpg.tokens');
      const told = new Promise((resolve) => (board.onmessage = ({ data }) => resolve(data)));
      window.name = `${TOKEN_MAKER_TAB}p1`;
      try {
        const page = await render({ role: 'GM' });
        // Its Board closes the tab: a second board would not list the tokens.
        expect(page.el.querySelector('app-page-header a.back')).toBeNull();
        expect(page.button('Board')!.title).toContain('this closes the Token maker.');
        page.adminApi.importImages.mockReturnValue(of({ images, skipped: 0, existing: 0 }));
        await page.add(file('orc.png'));
        await page.click('Done');
        await page.click('Add to campaign');
        expect(await told).toEqual({ campaign: 's1', images });
        expect(page.notices()).toEqual([
          "Added 2 token pictures to Lost Mine. Pick them under Just added, where you choose a token's picture.",
        ]);
      } finally {
        window.name = '';
        board.close();
      }
    });

    it('keeps Board when the browser asked about tokens not saved and its user stayed', async () => {
      const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
      window.name = `${TOKEN_MAKER_TAB}p1`;
      try {
        const page = await render({ role: 'GM' });
        await page.add(file('orc.png'));
        await page.click('Done');
        vi.useFakeTimers();
        page.button('Board')!.click();
        vi.advanceTimersByTime(CLOSE_WAIT_MS);
        vi.useRealTimers();
        await page.settle();
        expect(close).toHaveBeenCalledOnce();
        expect(page.button('Board')).toBeDefined();
        expect(page.el.textContent).not.toContain('You can close this one');
      } finally {
        vi.useRealTimers();
        window.name = '';
      }
    });

    it('says why the campaign did not take them, and still asks before leaving', async () => {
      const page = await render({ role: 'GM' });
      page.adminApi.importImages.mockReturnValue(throwError(() => new Error('no room')));
      await page.add(file('orc.png'));
      await page.click('Done');
      await page.click('Add to campaign');
      expect(page.notices()).toEqual(['Could not add the tokens to Lost Mine: no room']);
      expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    });

    it('still counts a token changed while it goes to the library as not saved', async () => {
      const page = await render({ role: 'GM', canEdit: true });
      const answer = new Subject<object>();
      page.libraryApi.uploadLibraryImage.mockReturnValue(answer as never);
      await page.add(file('orc.png'));
      await page.click('Done');
      await page.click('Add to Library...');
      await page.click('Add to Library');
      page.name().value = 'Grishnak';
      page.name().dispatchEvent(new Event('change'));
      await page.settle();
      answer.next({});
      answer.complete();
      await page.settle();
      expect(page.libraryApi.uploadLibraryImage.mock.calls[0][0].name).toBe('orc.webp');
      expect(page.name().value).toBe('Grishnak');
      expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    });

    it('whoever may change the library adds the tokens there', async () => {
      const page = await render({ email: 'admin@example.com', canEdit: true });
      const added = vi.fn(); // the image library open in another tab
      TestBed.runInInjectionContext(() => onLibraryAdded(added));
      await page.add(file('orc.png'));
      await page.click('Done');
      await page.click('Add to Library...');
      expect(added).not.toHaveBeenCalled();
      await page.click('Add to Library');
      await vi.waitFor(() => expect(added).toHaveBeenCalledOnce());

      expect(page.libraryApi.uploadLibraryImage.mock.calls[0][0].name).toBe('orc.webp');
      expect(page.notices()).toEqual(['Added 1 token to the image library.']);
      expect(page.el.querySelector('app-add-to-library-dialog')).toBeNull();
      expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    });
  });

  describe('while a made token is read', () => {
    let waiting: (() => void)[];
    let reading: MockInstance;

    beforeEach(() => {
      waiting = [];
      const real = Blob.prototype.arrayBuffer;
      reading = vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) {
        return new Promise((resolve) => waiting.push(() => void real.call(this).then(resolve)));
      });
    });
    afterEach(() => reading.mockRestore());

    it('sends nothing to the campaign when the page is left', async () => {
      const page = await render({ role: 'GM' });
      await page.add(file('orc.png'));
      await page.click('Done');
      await page.click('Add to campaign');
      expect(waiting).toHaveLength(1);
      page.fixture.destroy();
      waiting[0]();
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(page.adminApi.importImages).not.toHaveBeenCalled();
    });

    it('draws no more tokens when the page is left', async () => {
      const page = await render();
      await page.add(file('orc.png'), file('elf.png'));
      await page.click('Done, next image');
      await page.click('Done');
      await page.click('Download all (2)');
      expect(waiting).toHaveLength(1);
      page.pictures.token.mockClear();
      page.fixture.destroy();
      waiting[0]();
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(page.pictures.token).not.toHaveBeenCalled();
    });
  });

  it('tells how many tokens the campaign did not take, and counts none as saved', async () => {
    const page = await render({ role: 'GM' });
    page.adminApi.importImages.mockReturnValue(
      of({ images: [{}], skipped: 1, existing: 0 }) as never,
    );
    await page.add(file('orc.png'), file('elf.png'));
    await page.click('Done, next image');
    await page.click('Done');
    await page.click('Add to campaign');
    expect(page.notices()).toContain(
      'Added 1 token picture to Lost Mine; 1 could not be added. Download the tokens to keep them.',
    );
    expect(page.fixture.componentInstance.hasUnsavedChanges()).toBe(true);
  });

  it('keeps a new version from loading by itself over the pictures added, but not over the example', async () => {
    const page = await render();
    const work = TestBed.inject(UnsavedWork);
    expect(work.anyOpen()).toBe(false);

    await page.add(file('orc.png'));
    expect(work.anyOpen()).toBe(true);
    // Nothing is kept yet, so leaving still asks nothing.
    expect(work.anyDraft()).toBe(false);

    page.fixture.destroy();
    expect(work.anyOpen()).toBe(false);
  });
});
