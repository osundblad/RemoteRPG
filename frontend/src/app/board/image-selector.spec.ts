import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideBoardStore } from '../../testing/board-store';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import { ImageInfo } from '../core/models';
import { chooseFile, clearImage } from '../../testing/dom-helpers';
import { tellTokensAdded, TOKEN_MAKER_TAB } from '../core/token-maker-tab';
import { PicturePrompt } from '../uploads/picture-prompt.service';
import { LARGE_BYTES, PictureUploads } from '../uploads/picture-uploads.service';
import { ImageSelector } from './image-selector';

/** The store's part for a GM in the campaign s1. */
const gm = { isGm: signal(true), me: signal({ participantId: 'p1', sessionId: 's1' }) };

const images: ImageInfo[] = [
  {
    id: 'i1',
    name: 'Dark Cave',
    folder: '',
    type: 'TOKEN',
    contentType: 'image/png',
    createdAt: '',
  },
  {
    id: 'i2',
    name: 'Forest Clearing',
    folder: '',
    type: 'TOKEN',
    contentType: 'image/png',
    createdAt: '',
  },
  {
    id: 'i3',
    name: 'Dungeon Entrance',
    folder: '',
    type: 'TOKEN',
    contentType: 'image/png',
    createdAt: '',
  },
  {
    id: 'i4',
    name: 'Skeleton',
    folder: 'Monsters/Undead',
    type: 'TOKEN',
    contentType: 'image/png',
    createdAt: '',
  },
];

async function setup(
  configure?: (fixture: ReturnType<typeof TestBed.createComponent<ImageSelector>>) => void,
) {
  const fixture = TestBed.createComponent(ImageSelector);
  fixture.componentRef.setInput('imageType', 'TOKEN');
  fixture.componentRef.setInput('loadImages', () => Promise.resolve(images));
  fixture.componentRef.setInput(
    'imageUrl',
    (id: string, size?: number) => `/img/${id}?size=${size}`,
  );
  configure?.(fixture);
  fixture.detectChanges();
  const chosen: string[] = [];
  const files: string[] = [];
  fixture.componentInstance.imageChosen.subscribe((image) => chosen.push(image.id));
  fixture.componentInstance.fileChosen.subscribe((file) => files.push(file.name));
  const el: HTMLElement = fixture.nativeElement;
  const field = el.querySelector('input[type=search]') as HTMLInputElement;
  field.dispatchEvent(new Event('focus'));
  await fixture.whenStable();
  fixture.detectChanges();
  const type = (value: string) => {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  return { fixture, el, chosen, files, type };
}

describe('ImageSelector', () => {
  it('filters the images by the text typed, in any case', async () => {
    const { el, type } = await setup();
    type('ENTR');
    const items = Array.from(el.querySelectorAll('ul.images li'));
    expect(items.map((li) => li.textContent?.trim())).toEqual(['Dungeon Entrance']);
  });

  it('finds the images that hold every word typed, in any order', async () => {
    const { el, type } = await setup();
    type('cave dark');
    const items = Array.from(el.querySelectorAll('ul.images li'));
    expect(items.map((li) => li.textContent?.trim())).toEqual(['Dark Cave']);
  });

  it('also finds images by their folder and shows the folder on hover', async () => {
    const { el, type } = await setup();
    type('undead');
    const items = Array.from(el.querySelectorAll('ul.images li'));
    expect(items.map((li) => li.textContent?.trim())).toEqual(['Skeleton']);
    expect(items[0].querySelector('button')?.getAttribute('title')).toBe(
      'Monsters/Undead/Skeleton',
    );
  });

  it('shows small copies of the images, loaded lazily', async () => {
    const { el, type } = await setup();
    type('forest');
    const img = el.querySelector('ul.images img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/img/i2?size=128');
    expect(img.getAttribute('loading')).toBe('lazy');
  });

  it('takes characters such as brackets as they are', async () => {
    const { el, type } = await setup();
    type('(');
    expect(el.querySelector('ul.images')).toBeNull();
    expect(el.textContent).toContain('No matching images.');
  });

  it('shows nothing until something is typed', async () => {
    const { el } = await setup();
    expect(el.querySelector('ul.images')).toBeNull();
  });

  it('emits the chosen existing image', async () => {
    const { el, chosen, type } = await setup();
    type('forest');
    (el.querySelector('ul.images button') as HTMLButtonElement).click();
    expect(chosen).toEqual(['i2']);
  });

  it('chooses a double-clicked image and clears the search', async () => {
    const { fixture, el, chosen, type } = await setup();
    type('forest');
    const button = el.querySelector('ul.images button') as HTMLButtonElement;
    button.click();
    button.click();
    button.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();

    expect(chosen).toContain('i2');
    expect((el.querySelector('input[type=search]') as HTMLInputElement).value).toBe('');
    expect(el.querySelector('ul.images')).toBeNull();
  });

  it('emits an uploaded file', async () => {
    const { el, files } = await setup();
    chooseFile(el, 'goblin.png');
    expect(files).toEqual(['goblin.png']);
  });

  it('shows an uploaded file under the DB name, without its extension', async () => {
    const { fixture, el } = await setup((f) => f.componentRef.setInput('title', 'Image'));
    chooseFile(el, 'Red Dragon.png');
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Image: Red Dragon');
  });

  it('shows the file picker as a button with an image icon and the word Upload', async () => {
    const { el } = await setup();
    expect(el.querySelector('.file-button app-icon')).toBeTruthy();
    expect(el.querySelector('.file-button')?.textContent?.trim()).toBe('Upload...');
  });

  it('keeps the file input reachable from the keyboard, only hidden from sight', async () => {
    const { el } = await setup();
    const file = el.querySelector<HTMLInputElement>('input[type=file]')!;
    // Not display: none, which would leave it out of the Tab order.
    expect(file.classList).toContain('sr-only');
  });

  it('says the search looks through the pictures the campaign has', async () => {
    const { el } = await setup();
    const search = el.querySelector('input[type=search]')!;
    expect(search.getAttribute('placeholder')).toBe('Search this campaign');
    expect(search.getAttribute('aria-label')).toBe('Search campaign token pictures');
  });

  it('tells its controls apart from those of a picture of the same kind beside it', async () => {
    const { fixture, el } = await setup((f) => {
      f.componentRef.setInput('imageType', 'OBJECT');
      f.componentRef.setInput('qualifier', 'over the tokens');
      f.componentRef.setInput('clearable', true);
    });
    const label = (selector: string) => el.querySelector(selector)?.getAttribute('aria-label');
    expect(label('input[type=file]')).toBe('Choose object image over the tokens');
    expect(label('input[type=search]')).toBe('Search campaign object pictures over the tokens');
    expect(label('button.trash')).toBe('Remove image over the tokens');
    (el.querySelector('button.trash') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('[role=dialog]')?.textContent).toContain(
      'The image over the tokens will be removed.',
    );
  });

  it("words a handout's picture as a handout's, not a token's", async () => {
    const { fixture, el } = await setup((f) => {
      f.componentRef.setInput('imageType', 'HANDOUT');
      f.componentRef.setInput('clearable', true);
    });
    const label = (selector: string) => el.querySelector(selector)?.getAttribute('aria-label');
    expect(label('input[type=file]')).toBe('Choose handout picture');
    expect(label('input[type=search]')).toBe('Search campaign handout pictures');
    expect(label('button.trash')).toBe('Remove picture');
    (el.querySelector('button.trash') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('[role=dialog]')?.textContent).toContain(
      'The picture will be removed from this handout; its text stays.',
    );
  });

  it('shows no heading without a title', async () => {
    const { el } = await setup();
    expect(el.querySelector('.hint')).toBeNull();
  });

  it('adds the chosen image name after the title', async () => {
    const { fixture, el, type } = await setup((f) => f.componentRef.setInput('title', 'Image'));
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Image');
    type('forest');
    (el.querySelector('ul.images button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Image: Forest Clearing');
  });

  it('keeps a picked name through a momentary null reset key, until the key truly changes', async () => {
    const { fixture, el, type } = await setup((f) => {
      f.componentRef.setInput('title', 'Image');
      f.componentRef.setInput('resetKey', 't1');
    });
    type('forest');
    (el.querySelector('ul.images button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Image: Forest Clearing');

    // A momentary null (a resync) keeps the name.
    fixture.componentRef.setInput('resetKey', null);
    fixture.detectChanges();
    fixture.componentRef.setInput('resetKey', 't1');
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Image: Forest Clearing');

    // A different key forgets it.
    fixture.componentRef.setInput('resetKey', 't2');
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Image');
  });

  it('shows the trashcan only when the image can be cleared', async () => {
    const { fixture, el } = await setup();
    expect(el.querySelector('button.trash')).toBeNull();
    fixture.componentRef.setInput('clearable', true);
    fixture.detectChanges();
    expect(el.querySelector('.file-row button.trash')).toBeTruthy();
  });

  it('clears the image only after the warning is confirmed', async () => {
    const { fixture, el } = await setup((f) => {
      f.componentRef.setInput('imageType', 'BACKGROUND');
      f.componentRef.setInput('clearable', true);
    });
    let cleared = 0;
    fixture.componentInstance.cleared.subscribe(() => cleared++);
    const dialog = () => el.querySelector('[role=dialog]');

    (el.querySelector('button.trash') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(dialog()?.textContent).toContain('Remove background?');
    (dialog()?.querySelector('button:not(.danger)') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(dialog()).toBeNull();
    expect(cleared).toBe(0);

    clearImage(fixture);
    expect(dialog()).toBeNull();
    expect(cleared).toBe(1);
  });

  it('names the current image in the heading once the list is loaded', async () => {
    const fixture = TestBed.createComponent(ImageSelector);
    fixture.componentRef.setInput('imageType', 'TOKEN');
    fixture.componentRef.setInput('title', 'Image');
    fixture.componentRef.setInput('loadImages', () => Promise.resolve(images));
    fixture.componentRef.setInput('currentImageId', 'i3');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Image: Dungeon Entrance');
  });
});

describe('ImageSelector, from the image library', () => {
  const lion = {
    id: 'lib1',
    name: 'Stone lion',
    contentType: 'image/png',
    width: 1,
    height: 1,
    labels: [],
    createdAt: '',
  };
  const copy: ImageInfo = {
    id: 'copy1',
    name: 'Stone lion',
    folder: 'Library',
    type: 'OBJECT',
    contentType: 'image/png',
    createdAt: '',
  };

  /** The selector with the library open; `pick` chooses the lion in it. */
  async function library(
    useLibraryImage: () => Promise<ImageInfo>,
    resetKey: string | null = null,
  ) {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({ ...gm, useLibraryImage }),
        ...provideApi({
          libraryLabels: () => of([]),
          libraryImages: () => of({ images: [lion], more: false }),
          libraryImageUrl: () => '',
        }),
      ],
    });
    const fixture = TestBed.createComponent(ImageSelector);
    fixture.componentRef.setInput('imageType', 'OBJECT');
    fixture.componentRef.setInput('title', 'Image');
    fixture.componentRef.setInput('resetKey', resetKey);
    const chosen: ImageInfo[] = [];
    fixture.componentInstance.imageChosen.subscribe((i) => chosen.push(i));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Library...')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const pick = () =>
      (
        document.querySelector('button[aria-label="Choose Stone lion"]') as HTMLButtonElement
      ).click();
    return { fixture, el, chosen, pick };
  }

  it('opens the library, copies the chosen picture into the campaign and chooses that copy', async () => {
    const useLibraryImage = vi.fn(async () => copy);
    const { fixture, el, chosen, pick } = await library(useLibraryImage);
    pick();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(useLibraryImage).toHaveBeenCalledWith(lion, 'OBJECT');
    expect(chosen).toEqual([copy]);
    expect(el.querySelector('app-library-picker')).toBeNull();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Image: Stone lion');
  });

  it('does not choose the copy for another map shown while it was being made', async () => {
    let finish!: (image: ImageInfo) => void;
    const { fixture, chosen, pick } = await library(
      () => new Promise((resolve) => (finish = resolve)),
      'map1',
    );
    pick();
    fixture.componentRef.setInput('resetKey', 'map2');
    fixture.detectChanges();
    finish(copy);
    await fixture.whenStable();

    expect(chosen).toEqual([]);
  });
});

describe('ImageSelector, from the sample pictures', () => {
  const sample = (key: string, name: string, type: 'TOKEN' | 'BACKGROUND') => ({
    key,
    name,
    type,
    contentType: 'image/webp',
    width: 4,
    height: 4,
    labels: [],
  });
  const dwarf = sample('dwarf-fighter', 'Dwarf fighter', 'TOKEN');
  const river = sample('river-crossing', 'River crossing', 'BACKGROUND');
  const copy: ImageInfo = {
    id: 'copy2',
    name: 'Dwarf fighter',
    folder: 'Samples',
    type: 'TOKEN',
    contentType: 'image/webp',
    createdAt: '',
  };

  /** A token's selector with the library open, which offers the token samples above the library's pictures. */
  async function opened(useSamplePicture: () => Promise<ImageInfo>) {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({ ...gm, useSamplePicture }),
        ...provideApi({
          libraryLabels: () => of([]),
          libraryImages: () => of({ images: [], more: false }),
          libraryImageUrl: () => '',
          samplePictures: () => of([dwarf, river]),
          samplePictureUrl: (key: string) => `/samples/${key}`,
        }),
      ],
    });
    const fixture = TestBed.createComponent(ImageSelector);
    fixture.componentRef.setInput('imageType', 'TOKEN');
    fixture.componentRef.setInput('title', 'Image');
    const chosen: ImageInfo[] = [];
    fixture.componentInstance.imageChosen.subscribe((i) => chosen.push(i));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Library...')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el, chosen };
  }

  it('offers the samples for its use, copies the chosen one into the campaign and chooses that copy', async () => {
    const useSamplePicture = vi.fn(async () => copy);
    const { fixture, el, chosen } = await opened(useSamplePicture);
    expect(el.querySelector('button[aria-label="Choose River crossing"]')).toBeNull();

    (el.querySelector('button[aria-label="Choose Dwarf fighter"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(useSamplePicture).toHaveBeenCalledWith(dwarf, 'TOKEN');
    expect(chosen).toEqual([copy]);
    expect(el.querySelector('app-library-picker')).toBeNull();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Image: Dwarf fighter');
  });

  it('says so when the copy could not be made', async () => {
    const { fixture, el, chosen } = await opened(async () => {
      throw new Error('full');
    });

    (el.querySelector('button[aria-label="Choose Dwarf fighter"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(chosen).toEqual([]);
    expect(el.querySelector('.problem')?.textContent?.trim()).toBe(
      'Could not use the chosen picture.',
    );
  });
});

describe('ImageSelector, with a source of its parent', () => {
  @Component({
    imports: [ImageSelector],
    template: `
      <app-image-selector imageType="BACKGROUND" [clearable]="true">
        <button type="button" extraButton>Generate...</button>
      </app-image-selector>
    `,
  })
  class Host {}

  it('shows its button after Library..., before the trashcan', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const row = (fixture.nativeElement as HTMLElement).querySelector('.file-row')!;
    const buttons = [...row.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Library...', 'Generate...', '']);
    expect(buttons[2].classList).toContain('trash');
  });
});

describe('ImageSelector map files', () => {
  /** Chooses the file with Upload.... */
  function upload(el: HTMLElement, file: File) {
    const input = el.querySelector('.file-row input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  it('takes pictures only, unless asked to take map files too', () => {
    const fixture = TestBed.createComponent(ImageSelector);
    fixture.componentRef.setInput('imageType', 'BACKGROUND');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const input = () => el.querySelector('.file-row input[type="file"]') as HTMLInputElement;
    expect(input().accept).toBe('image/png,image/jpeg,image/gif,image/webp');
    expect(el.querySelector('.file-row label')?.getAttribute('title')).toBe(
      'Upload a picture from your computer',
    );

    fixture.componentRef.setInput('acceptMapFiles', true);
    fixture.detectChanges();
    expect(input().accept).toContain('.dd2vtt');
    expect(input().accept).toContain('.rrpgmap.zip');
  });

  it('hands a map file on as one, and a picture as the picture to upload', () => {
    const fixture = TestBed.createComponent(ImageSelector);
    fixture.componentRef.setInput('imageType', 'BACKGROUND');
    fixture.componentRef.setInput('acceptMapFiles', true);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const maps: string[] = [];
    const pictures: string[] = [];
    fixture.componentInstance.mapFileChosen.subscribe((f) => maps.push(f.name));
    fixture.componentInstance.fileChosen.subscribe((f) => pictures.push(f.name));

    upload(el, new File(['{}'], 'cave.dd2vtt'));
    upload(el, new File(['x'], 'Kryptan.rrpgmap.zip'));
    upload(el, new File(['x'], 'cave.png', { type: 'image/png' }));

    expect(maps).toEqual(['cave.dd2vtt', 'Kryptan.rrpgmap.zip']);
    expect(pictures).toEqual(['cave.png']);
  });

  it('takes a dd2vtt for a picture where map files are not asked for, as before', () => {
    const fixture = TestBed.createComponent(ImageSelector);
    fixture.componentRef.setInput('imageType', 'TOKEN');
    fixture.detectChanges();
    const maps: string[] = [];
    const pictures: string[] = [];
    fixture.componentInstance.mapFileChosen.subscribe((f) => maps.push(f.name));
    fixture.componentInstance.fileChosen.subscribe((f) => pictures.push(f.name));
    upload(fixture.nativeElement, new File(['{}'], 'cave.dd2vtt'));
    expect(maps).toEqual([]);
    expect(pictures).toEqual(['cave.dd2vtt']); // the upload refuses it, as any file not a picture
  });
});

describe('ImageSelector, with the token maker', () => {
  const token = (id: string): ImageInfo => ({
    id,
    name: `Token ${id}`,
    folder: '',
    type: 'TOKEN',
    contentType: 'image/webp',
    createdAt: '',
  });

  /** A token's selector for a GM or a player of the campaign s1, whose pictures are read with {@code loadImages}. */
  function opened({ isGm = true, imageType = 'TOKEN' } = {}) {
    const loadImages = vi.fn(async () => images);
    TestBed.configureTestingModule({
      providers: [...provideBoardStore({ ...gm, isGm: signal(isGm) })],
    });
    const show = () => {
      const fixture = TestBed.createComponent(ImageSelector);
      fixture.componentRef.setInput('imageType', imageType);
      fixture.componentRef.setInput('loadImages', loadImages);
      const chosen: string[] = [];
      fixture.componentInstance.imageChosen.subscribe((image) => chosen.push(image.id));
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const offered = () => {
        fixture.detectChanges();
        return [...el.querySelectorAll('ul[aria-label="Just added"] button')].map((b) =>
          b.textContent!.trim(),
        );
      };
      return { fixture, el, chosen, offered };
    };
    return { ...show(), show, loadImages };
  }
  const link = (el: HTMLElement) => el.querySelector<HTMLAnchorElement>('a[href="#/tokens"]');
  /** Long enough for what was sent to the other tabs to have come. */
  const heard = () => new Promise((resolve) => setTimeout(resolve, 50));

  it('has a link to it that opens beside the game, in a tab of this login', () => {
    const { el } = opened();
    expect(link(el)!.textContent).toBe('Token maker (opens in another tab)');
    expect(link(el)!.target).toBe(`${TOKEN_MAKER_TAB}p1`);
    expect(link(el)!.title).toContain('Add to campaign there brings it back here.');
  });

  it('opens in that tab with Ctrl or Cmd too, as a tab the browser opens would not be in the campaign', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { el } = opened();
    for (const key of [{ ctrlKey: true }, { metaKey: true }]) {
      link(el)!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...key }));
      expect(open).toHaveBeenLastCalledWith(link(el)!.href, `${TOKEN_MAKER_TAB}p1`);
    }
    expect(open).toHaveBeenCalledTimes(2);
    open.mockRestore();
  });

  it('tells a player to come back with a file', () => {
    const { el } = opened({ isGm: false });
    expect(link(el)!.title).toContain('Download it there, then choose Upload... here.');
  });

  it('has no link to it, and offers no tokens, for another kind of picture', async () => {
    const { el, offered } = opened({ imageType: 'OBJECT' });
    tellTokensAdded('s1', [token('a')]);
    await heard();
    expect(link(el)).toBeNull();
    expect(offered()).toEqual([]);
  });

  it('offers the five tokens added last, newest first, until something is searched for', async () => {
    const { fixture, el, chosen, offered } = opened();
    expect(offered()).toEqual([]);
    tellTokensAdded('s1', [token('1'), token('2')]);
    tellTokensAdded('s1', ['3', '4', '5', '6'].map(token));
    await vi.waitFor(() =>
      expect(offered()).toEqual(['Token 6', 'Token 5', 'Token 4', 'Token 3', 'Token 2']),
    );
    el.querySelector<HTMLButtonElement>('ul[aria-label="Just added"] button')!.click();
    expect(chosen).toEqual(['6']);

    const field = el.querySelector<HTMLInputElement>('input[type=search]')!;
    field.value = 'cave';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(offered()).toEqual([]);
  });

  it('offers no picture of another kind, and the same token once', async () => {
    const { offered } = opened();
    tellTokensAdded('s1', [token('a'), { ...token('b'), type: 'OBJECT' }]);
    tellTokensAdded('s1', [token('a')]);
    await vi.waitFor(() => expect(offered()).toEqual(['Token a']));
  });

  it('still offers them where a token is edited later', async () => {
    const { fixture, offered, show } = opened();
    fixture.destroy();
    tellTokensAdded('s1', [token('a')]);
    await heard();
    expect(show().offered()).toEqual(['Token a']);
    expect(offered()).toEqual([]);
  });

  it('offers none of another campaign, and none to a player', async () => {
    const { offered } = opened();
    tellTokensAdded('s2', [token('a')]);
    await heard();
    expect(offered()).toEqual([]);

    TestBed.resetTestingModule();
    const player = opened({ isGm: false });
    tellTokensAdded('s1', [token('a')]);
    await heard();
    expect(player.offered()).toEqual([]);
  });

  it.each(['TOKEN', 'OBJECT'] as const)(
    'reads the pictures it searches again, for a %s too',
    async (imageType) => {
      const { fixture, el, loadImages } = opened({ imageType });
      el.querySelector('input[type=search]')!.dispatchEvent(new Event('focus'));
      await fixture.whenStable();
      expect(loadImages).toHaveBeenCalledTimes(1);
      tellTokensAdded('s1', []);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(loadImages).toHaveBeenCalledTimes(2);
      });
    },
  );

  describe('with the picture tool shown at uploads', () => {
    const cropped = new File(['c'], 'cropped.webp');

    /** Chooses a file, and gives what the tool is asked about and a way to answer it. */
    async function choosing() {
      let answer!: (file: File | null) => void;
      const choose = vi.fn(() => new Promise<File | null>((resolve) => (answer = resolve)));
      TestBed.overrideProvider(PicturePrompt, { useValue: { shows: () => true, choose } });
      const made = await setup((fixture) => fixture.componentRef.setInput('resetKey', 't1'));
      const tellGivenUp = vi.spyOn(TestBed.inject(PictureUploads), 'tellGivenUp').mockReturnValue();
      chooseFile(made.el, 'orc.png');
      return {
        ...made,
        choose,
        tellGivenUp,
        answer: async (file: File | null) => {
          answer(file);
          await Promise.resolve();
          await Promise.resolve();
        },
      };
    }

    it('hands on what was made of the picture', async () => {
      const { files, choose, answer } = await choosing();
      expect(choose).toHaveBeenCalledWith(expect.anything(), 'TOKEN', {
        large: LARGE_BYTES,
        isMap: false,
      });
      expect(files).toEqual([]);
      await answer(cropped);
      expect(files).toEqual(['cropped.webp']);
    });

    it('hands on nothing when it is canceled', async () => {
      const { files, answer, tellGivenUp } = await choosing();
      await answer(null);
      expect(files).toEqual([]);
      expect(tellGivenUp).not.toHaveBeenCalled();
    });

    it('does not give the picture to another token selected meanwhile, or to none', async () => {
      const first = await choosing();
      first.fixture.componentRef.setInput('resetKey', 't2');
      await first.answer(cropped);
      expect(first.files).toEqual([]);
      expect(first.tellGivenUp).toHaveBeenCalledOnce();

      TestBed.resetTestingModule();
      const second = await choosing();
      second.fixture.destroy();
      await second.answer(cropped);
      expect(second.files).toEqual([]);
    });
  });
});
