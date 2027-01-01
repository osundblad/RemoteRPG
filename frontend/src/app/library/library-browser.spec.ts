import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { zip } from '../objects/zip-writer';
import { ConfirmService } from '../ui/confirm';
import { NoticeService } from '../ui/notices';

import { LimitsService } from '../core/limits';
import { LibraryImage, LibraryLabel, LibraryUploaded, SamplePicture } from '../core/models';
import {
  LIBRARY_VIEW_KEY,
  LibraryBrowser,
  noMatch,
  SampleChoice,
  SAMPLES_KEY,
} from './library-browser';

const LION: LibraryLabel = { id: 'l1', name: 'lion', count: 2 };
const STATUE: LibraryLabel = { id: 'l2', name: 'statue', count: 1 };

const sample = (
  key: string,
  name: string,
  type: 'TOKEN' | 'BACKGROUND',
  labels: LibraryLabel[] = [],
): SamplePicture => ({
  key,
  name,
  type,
  contentType: 'image/webp',
  width: 4,
  height: 4,
  labels: labels.map(({ id, name }) => ({ id, name })),
});
const RIVER = sample('river-crossing', 'River crossing', 'BACKGROUND');
const DWARF = sample('dwarf-fighter', 'Dwarf fighter', 'TOKEN');
const WIZARD = sample('wizard', 'Wizard', 'TOKEN');

const image = (
  id: string,
  name: string,
  labels: LibraryLabel[] = [],
  trashedAt: string | null = null,
): LibraryImage => ({
  id,
  name,
  contentType: 'image/png',
  width: 10,
  height: 10,
  labels: labels.map(({ id, name }) => ({ id, name })),
  createdAt: '2026-12-20T10:00:00Z',
  trashedAt,
});

/** What a search looks for besides the name and labels, when it looks for neither the unlabeled nor the trash. */
const PLAIN = { unlabeled: false, trash: false };

function setup(
  options: {
    canEdit?: boolean;
    /** Whether the viewer may download several pictures at once (an approved user). */
    canDownloadSeveral?: boolean;
    pick?: boolean;
    more?: boolean;
    labels?: LibraryLabel[];
    /** The library finds nothing, for any search. */
    empty?: boolean;
    /** The sample pictures that come with the app (none unless given), or that they could not be loaded. */
    samples?: SamplePicture[] | 'failing';
    /** Which of them to show. */
    sampleChoice?: SampleChoice;
  } = {},
) {
  const labels = options.labels ?? [LION, STATUE];
  /** The pictures as the server has them, changed by the label changes. */
  const stored = new Map<string, LibraryImage>(
    [
      image('a', 'Stone lion', [LION, STATUE]),
      image('b', 'Lion'),
      image('c', 'Old lion'),
      image('n', 'New'),
    ].map((i) => [i.id, i]),
  );
  const storedSamples = new Map(
    (options.samples === 'failing' ? [] : (options.samples ?? [])).map((s) => [s.key, s]),
  );
  const api = {
    libraryLabels: vi.fn(() => of(labels)),
    libraryImages: vi.fn(
      (
        _name: string,
        _labels: readonly string[],
        page: number,
        search?: { unlabeled?: boolean; trash?: boolean },
      ) =>
        of({
          images: options.empty
            ? []
            : search?.trash
              ? [image('t', 'Old map', [], '2026-12-20T10:00:00Z')]
              : page === 0
                ? [stored.get('a')!, stored.get('b')!]
                : [stored.get('c')!],
          more: page === 0 && !!options.more,
        }),
    ),
    libraryImageUrl: (id: string, size?: number) => `/lib/${id}?size=${size}`,
    libraryDownloadUrl: (ids: readonly string[], sampleKeys: readonly string[]) =>
      `/zip?${[...ids, ...sampleKeys].join(',')}`,
    uploadLibraryImage: vi.fn((_file: File, _labels: readonly string[], _name?: string | null) =>
      of<LibraryUploaded>({
        added: true,
        image: image('n', 'New'),
        sample: null,
        labelsPut: [],
      }),
    ),
    libraryParts: vi.fn(() => of([])),
    renameLibraryImage: vi.fn((id: string, name: string) => of(image(id, name))),
    changeLibraryLabels: vi.fn(
      (
        ids: readonly string[],
        sampleKeys: readonly string[],
        add: readonly string[],
        remove: readonly string[],
      ) => {
        const changed = <T extends Pick<LibraryImage, 'labels'>>(before: T): T => {
          const kept = before.labels.filter((l) => !remove.includes(l.id));
          const added = labels
            .filter((l) => add.includes(l.id) && !kept.some((k) => k.id === l.id))
            .map(({ id, name }) => ({ id, name }));
          return { ...before, labels: [...kept, ...added] };
        };
        const images = ids.map((id) => changed(stored.get(id)!));
        images.forEach((i) => stored.set(i.id, i));
        const samples = sampleKeys.map((key) => changed(storedSamples.get(key)!));
        samples.forEach((s) => storedSamples.set(s.key, s));
        return of({ images, samples });
      },
    ),
    trashLibraryImages: vi.fn((ids: readonly string[]) => of(ids.length)),
    restoreLibraryImages: vi.fn((ids: readonly string[]) =>
      of(ids.map((id) => stored.get(id) ?? image(id, id))),
    ),
    deleteLibraryImagesForGood: vi.fn((ids: readonly string[]) => of(ids.length)),
    createLabel: vi.fn((name: string) => of({ id: 'l3', name, count: 0 })),
    renameLabel: vi.fn((id: string, name: string) => of({ id, name, count: 2 })),
    deleteLabel: vi.fn(() => of(undefined)),
    deleteUnusedLabels: vi.fn(() => of(1)),
    samplePictures: vi.fn(() =>
      options.samples === 'failing'
        ? throwError(() => new Error('down'))
        : of([...storedSamples.values()]),
    ),
    samplePictureUrl: (key: string) => `/samples/${key}`,
  };
  TestBed.configureTestingModule({ providers: [...provideApi(api)] });
  const fixture = TestBed.createComponent(LibraryBrowser);
  fixture.componentRef.setInput('canEdit', !!options.canEdit);
  fixture.componentRef.setInput('canDownloadSeveral', !!options.canDownloadSeveral);
  fixture.componentRef.setInput('pick', !!options.pick);
  if (options.sampleChoice) {
    fixture.componentRef.setInput('samples', options.sampleChoice);
  }
  const picked: LibraryImage[] = [];
  fixture.componentInstance.picked.subscribe((i) => picked.push(i));
  const pickedSamples: SamplePicture[] = [];
  fixture.componentInstance.pickedSample.subscribe((s) => pickedSamples.push(s));
  const el: HTMLElement = fixture.nativeElement;
  /** Lets the changes and what they wait for (the server, then reloading the labels or searching) all finish. */
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.trim().startsWith(text),
    ) as HTMLButtonElement;
  const names = () =>
    [...el.querySelectorAll('.card .name')].map(
      (n) => (n as HTMLInputElement).value || n.textContent?.trim(),
    );
  /** Clicks a picture, with the keys held. */
  const select = async (name: string, keys: MouseEventInit = {}) => {
    el.querySelector(`.card button.picture[aria-label="${name}"]`)!.dispatchEvent(
      new MouseEvent('click', { bubbles: true, ...keys }),
    );
    await settle();
  };
  const matches = (where = '.details') =>
    [...el.querySelectorAll(`${where} .match`)].map((m) =>
      m.textContent?.replace(/\s+/g, ' ').trim(),
    );
  const labelSearch = () =>
    el.querySelector('input[name="selectionLabelSearch"]') as HTMLInputElement;
  /** Opens the new label's field with the + in {@code where}, types the name and submits it. */
  const createLabel = async (where: string, name: string) => {
    (el.querySelector(`${where} button[aria-label="New label"]`) as HTMLButtonElement).click();
    await settle();
    const field = el.querySelector(`${where} input[name="newLabel"]`) as HTMLInputElement;
    field.value = name;
    field.dispatchEvent(new Event('input'));
    field.form!.dispatchEvent(new Event('submit'));
    // Creating waits for the server, reloads the labels, then adds the label to the filter or picture.
    for (let i = 0; i < 4; i++) {
      await settle();
    }
  };
  return {
    fixture,
    el,
    api,
    picked,
    pickedSamples,
    settle,
    button,
    names,
    select,
    matches,
    labelSearch,
    createLabel,
  };
}

describe('LibraryBrowser', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('shows the labels and the pictures, newest first, with their labels', async () => {
    const { el, settle, names, matches } = setup();
    await settle();

    expect(matches('.filters')).toEqual(['lion 2', 'statue 1']);
    expect(names()).toEqual(['Stone lion', 'Lion']);
    expect(el.querySelector('.card img')?.getAttribute('src')).toBe('/lib/a?size=256');
    expect([...el.querySelectorAll('.card')][0].querySelectorAll('.tag')).toHaveLength(2);
    expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
  });

  it('offers each picture for download whole, under its name, rather than the preview', async () => {
    const { el, settle } = setup();
    await settle();

    const link = el.querySelector<HTMLAnchorElement>('.card a.download')!;
    expect(link.getAttribute('href')).toBe('/lib/a?size=undefined');
    expect(link.getAttribute('download')).toBe('Stone lion');
    expect(link.getAttribute('aria-label')).toBe('Download Stone lion');
  });

  describe('finding nothing', () => {
    const emptyText = (el: HTMLElement) =>
      el.querySelector('.empty')?.textContent?.replace(/\s+/g, ' ').trim();

    it('says what the search looked for, and clears the name and labels with one click', async () => {
      const { el, api, settle, button } = setup({ empty: true });
      await settle();
      button('lion').click();
      await settle();
      const search = el.querySelector('input[name="libraryName"]') as HTMLInputElement;
      search.value = ' stone ';
      search.dispatchEvent(new Event('input'));
      await vi.advanceTimersByTimeAsync(300);
      await settle();
      expect(emptyText(el)).toBe(
        'No pictures match “stone” with the label lion. Clear search and labels',
      );

      button('Clear search and labels').click();
      await settle();
      expect(api.libraryImages).toHaveBeenLastCalledWith('', [], 0, PLAIN);
      expect(search.value).toBe('');
      expect(el.querySelector('button[aria-label="Stop filtering by lion"]')).toBeNull();
      // Nothing at all now: the library itself is empty.
      expect(emptyText(el)).toBe('The library has no pictures yet: an admin adds them.');
    });

    it('says what is still being typed only once it is searched for', async () => {
      const { el, settle } = setup({ empty: true });
      await settle();
      const search = el.querySelector('input[name="libraryName"]') as HTMLInputElement;
      search.value = 'sto';
      search.dispatchEvent(new Event('input'));
      await settle();
      expect(emptyText(el)).toBe('The library has no pictures yet: an admin adds them.');
    });

    it.each([
      [
        { canEdit: true },
        'The library has no pictures yet. Upload pictures above to start it; the labels you choose first are given to them.',
      ],
      [
        { pick: true },
        'The library has no pictures yet. Close this and upload a picture of your own instead.',
      ],
      [
        { canEdit: true, pick: true },
        'The library has no pictures yet. Close this and upload a picture of your own instead.',
      ],
    ])('tells how to go on when the library itself is empty (%o)', async (options, text) => {
      const { el, settle } = setup({ ...options, empty: true });
      await settle();
      expect(emptyText(el)).toBe(text);
      expect(el.querySelector('.empty button')).toBeNull(); // nothing to clear
    });

    it('says it is loading until the pictures have come', async () => {
      const { el, api, settle } = setup({ empty: true });
      const answer = new Subject<{ images: LibraryImage[]; more: boolean }>();
      api.libraryImages.mockReturnValue(answer);
      await settle();
      expect(el.querySelector('.empty[role=status]')?.textContent?.trim()).toBe(
        'Loading the library...',
      );

      answer.next({ images: [], more: false });
      answer.complete();
      await settle();
      expect(el.querySelector('.empty[role=status]')).toBeNull();
      expect(emptyText(el)).toContain('no pictures yet');
    });

    it("gives the server's reason when the library could not be loaded", async () => {
      const { el, api, settle } = setup();
      api.libraryImages.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 403, error: { message: 'Sign in first.' } }),
        ),
      );
      await settle();
      expect(el.querySelector('.problem')?.textContent).toContain('Sign in first.');
    });

    it('says nothing of an empty library when it could not be loaded', async () => {
      const { el, api, settle } = setup();
      api.libraryImages.mockReturnValue(throwError(() => new Error('down')));
      await settle();
      expect(el.querySelector('.problem')?.textContent).toContain('Could not load the library');
      expect(el.querySelector('.empty')).toBeNull();
    });
  });

  it('cuts a long name short, with the whole name in its tooltip', async () => {
    const { el, settle } = setup();
    await settle();

    const name = el.querySelector('.card .name') as HTMLElement;
    expect(name.classList).toContain('ellipsis');
    expect(name.title).toBe('Stone lion');
  });

  it('searches by the chosen labels, and by name after a pause in typing', async () => {
    const { el, api, settle, button, matches } = setup();
    await settle();

    button('lion').click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l1'], 0, PLAIN);
    expect(matches('.filters')).toEqual(['statue 1']);
    button('statue').click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l1', 'l2'], 0, PLAIN);

    const search = el.querySelector('input[name="libraryName"]') as HTMLInputElement;
    search.value = 'stone';
    search.dispatchEvent(new Event('input'));
    expect(api.libraryImages).not.toHaveBeenLastCalledWith('stone', expect.anything(), 0, PLAIN);
    await vi.advanceTimersByTimeAsync(300);
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('stone', ['l1', 'l2'], 0, PLAIN);

    (el.querySelector('button[aria-label="Stop filtering by lion"]') as HTMLButtonElement).click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('stone', ['l2'], 0, PLAIN);

    button('Clear labels').click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('stone', [], 0, PLAIN);
  });

  it('searches by name once, after the typing pauses, not at every key', async () => {
    const { el, api, settle } = setup();
    await settle();
    api.libraryImages.mockClear();

    const search = el.querySelector('input[name="libraryName"]') as HTMLInputElement;
    for (const typed of ['s', 'st', 'sto']) {
      search.value = typed;
      search.dispatchEvent(new Event('input'));
      await settle();
    }
    expect(api.libraryImages).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300);
    await settle();
    expect(api.libraryImages).toHaveBeenCalledTimes(1);
    expect(api.libraryImages).toHaveBeenCalledWith('sto', [], 0, PLAIN);
  });

  it('shows more pictures on request', async () => {
    const { settle, button, names } = setup({ more: true });
    await settle();

    button('Show more').click();
    await settle();

    expect(names()).toEqual(['Stone lion', 'Lion', 'Old lion']);
    expect(button('Show more')).toBeUndefined();
  });

  describe('when another tab added pictures', () => {
    const notices = () => TestBed.inject(NoticeService).notices();

    it('shows them at once while nothing here would be let go', async () => {
      const { fixture, api, settle } = setup();
      await settle();
      api.libraryImages.mockClear();
      fixture.componentInstance.addedElsewhere();
      await settle();
      expect(api.libraryImages).toHaveBeenCalledExactlyOnceWith('', [], 0, PLAIN);
      expect(notices()).toEqual([]);
    });

    it.each(['a selected picture', 'more pages'])('offers them over %s', async (kept) => {
      const { fixture, api, settle, button, select, names } = setup({ more: true });
      await settle();
      if (kept === 'more pages') {
        button('Show more').click();
        await settle();
      } else {
        await select('Lion');
      }
      const shown = names();
      api.libraryImages.mockClear();

      fixture.componentInstance.addedElsewhere();
      await settle();
      expect(api.libraryImages).not.toHaveBeenCalled();
      expect(names()).toEqual(shown);
      const [notice] = notices();
      expect([notice.text, notice.action?.label]).toEqual([
        'Pictures were added to the library in another tab.',
        'Show them',
      ]);

      TestBed.inject(NoticeService).act(notice.id);
      await settle();
      expect(api.libraryImages).toHaveBeenCalledExactlyOnceWith('', [], 0, PLAIN);
    });

    it('takes the offer away with the library', async () => {
      const { fixture, settle, select } = setup();
      await settle();
      await select('Lion');
      fixture.componentInstance.addedElsewhere();
      expect(notices()).toHaveLength(1);

      fixture.destroy();
      expect(notices()).toEqual([]);
    });
  });

  it('chooses a picture with a click when picking, with no tools for changing the library', async () => {
    const { el, picked, settle } = setup({ pick: true, canEdit: true });
    await settle();

    (el.querySelector('button[aria-label="Choose Lion"]') as HTMLButtonElement).click();

    expect(picked.map((i) => i.id)).toEqual(['b']);
    expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
    expect(el.querySelector('app-library-details')).toBeNull();
    expect(el.querySelector('.card input.check')).toBeNull();
    expect(el.querySelector('app-segmented-control')).toBeNull();
    expect(el.querySelector('button[aria-label="New label"]')).toBeNull();
    expect(el.querySelector('a.download')).toBeNull();
  });

  describe('selecting', () => {
    const checked = (el: HTMLElement) =>
      [...el.querySelectorAll<HTMLInputElement>('.card input.check')].map((c) => c.checked);

    it('selects one with a click, adds with Cmd or Ctrl, and a run with Shift', async () => {
      const { el, settle, select, button } = setup({ more: true });
      await settle();
      button('Show more').click();
      await settle();

      await select('Stone lion');
      expect(checked(el)).toEqual([true, false, false]);
      await select('Old lion', { shiftKey: true });
      expect(checked(el)).toEqual([true, true, true]);
      await select('Lion', { ctrlKey: true });
      expect(checked(el)).toEqual([true, false, true]);
      await select('Lion');
      expect(checked(el)).toEqual([false, true, false]);
      expect(el.querySelector('.sr-only[role="status"]')?.textContent?.trim()).toBe(
        '1 picture selected',
      );
    });

    it('adds with a check box, and lets go with Escape or a click beside the pictures', async () => {
      const { el, settle, button } = setup();
      await settle();

      const boxes = el.querySelectorAll<HTMLInputElement>('.card input.check');
      expect(boxes[0].getAttribute('aria-label')).toBe('Select Stone lion');
      boxes[0].click();
      await settle();
      boxes[1].click();
      await settle();
      expect(checked(el)).toEqual([true, true]);
      expect(el.querySelector('.details .head')?.textContent).toContain('2 pictures');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await settle();
      expect(checked(el)).toEqual([false, false]);

      button('Select all 2 shown').click();
      await settle();
      expect(checked(el)).toEqual([true, true]);
      (el.querySelector('ul.pictures') as HTMLElement).click();
      await settle();
      expect(checked(el)).toEqual([false, false]);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true }));
      await settle();
      expect(checked(el)).toEqual([true, true]);
    });

    it('downloads one picture as its file, and several as one archive', async () => {
      const { el, settle, select } = setup({ canDownloadSeveral: true });
      await settle();

      await select('Lion');
      let link = el.querySelector<HTMLAnchorElement>('.details .actions a')!;
      expect(link.getAttribute('href')).toBe('/lib/b?size=undefined');
      expect(link.getAttribute('download')).toBe('Lion');

      await select('Stone lion', { metaKey: true });
      link = el.querySelector<HTMLAnchorElement>('.details .actions a')!;
      expect(link.textContent?.trim()).toBe('Download 2 pictures');
      expect(link.getAttribute('href')).toBe('/zip?a,b');
      // Browsing, not changing the library: nothing to delete or rename.
      expect(el.querySelector('.details button.danger')).toBeNull();
    });

    it('offers several pictures as one archive only to an approved user', async () => {
      const { el, settle, select } = setup();
      await settle();

      await select('Lion');
      expect(el.querySelector('.details .actions a')?.textContent?.trim()).toBe('Download');
      await select('Stone lion', { metaKey: true });

      expect(el.querySelector('.details .actions a')).toBeNull();
      const button = el.querySelector<HTMLButtonElement>('.details .actions button')!;
      expect(button.disabled).toBe(true);
      expect(button.textContent?.trim()).toBe('Download 2 pictures');
      expect(el.querySelector('.details .actions .hint')?.textContent).toContain(
        'approved account',
      );
    });

    it('keeps the selected pictures still shown after another search, saying how many went', async () => {
      const { el, api, settle, select } = setup();
      await settle();
      await select('Stone lion');
      await select('Lion', { metaKey: true });

      api.libraryImages.mockImplementation(() =>
        of({ images: [image('a', 'Stone lion', [LION, STATUE])], more: false }),
      );
      const search = el.querySelector('input[name="libraryName"]') as HTMLInputElement;
      search.value = 'stone';
      search.dispatchEvent(new Event('input'));
      await vi.advanceTimersByTimeAsync(300);
      await settle();

      expect(checked(el)).toEqual([true]);
      expect(TestBed.inject(NoticeService).notices()[0].text).toBe(
        '1 selected picture is no longer shown and was let go.',
      );
    });

    it('keeps the selection when more pictures are shown', async () => {
      const { el, settle, select, button } = setup({ more: true });
      await settle();
      await select('Lion');

      button('Show more').click();
      await settle();

      expect(checked(el)).toEqual([false, true, false]);
    });

    it('shows the pictures as large or small icons or a list, as last chosen here', async () => {
      const { el, settle } = setup();
      await settle();
      const list = () => el.querySelector('ul.pictures')!;
      expect(list().classList).toContain('large');

      const listRadio = el.querySelector<HTMLInputElement>('input[aria-label="List"]')!;
      listRadio.click();
      await settle();
      expect(list().classList).toContain('list');
      expect(localStorage.getItem(LIBRARY_VIEW_KEY)).toBe('list');
      // A line each: a small picture first, then its facts.
      const row = el.querySelector('.card')!;
      expect(row.firstElementChild?.classList).toContain('picture');
      expect(row.querySelector('img')?.getAttribute('src')).toBe('/lib/a?size=96');
      expect(
        [...row.querySelectorAll('.meta')].map((m) => m.textContent?.trim()).slice(0, 2),
      ).toEqual(['10 × 10', 'PNG']);

      TestBed.resetTestingModule();
      const again = setup();
      await again.settle();
      expect(again.el.querySelector('ul.pictures')!.classList).toContain('list');
      again.el.querySelector<HTMLInputElement>('input[aria-label="Small icons"]')!.click();
      await again.settle();
      expect(again.el.querySelector('ul.pictures')!.classList).toContain('small');
    });
  });

  describe('sample pictures', () => {
    const sampleNames = (el: HTMLElement) =>
      [...el.querySelectorAll('app-sample-pictures .name')].map((n) => n.textContent?.trim());
    const emptyText = (el: HTMLElement) =>
      el.querySelector('.empty')?.textContent?.replace(/\s+/g, ' ').trim();
    const group = (el: HTMLElement) =>
      el.querySelector('app-sample-pictures details') as HTMLDetailsElement;
    const own = (el: HTMLElement) =>
      el.querySelector('.main > app-library-pictures .pictures') as HTMLElement;
    type Shown = ReturnType<typeof setup>;
    /** Folds or unfolds the group by hand. */
    const fold = async ({ el, settle }: Shown, open: boolean) => {
      group(el).open = open;
      group(el).dispatchEvent(new Event('toggle'));
      await settle();
    };
    const search = async ({ el, settle }: Shown, name: string) => {
      const field = el.querySelector('input[name="libraryName"]') as HTMLInputElement;
      field.value = name;
      field.dispatchEvent(new Event('input'));
      await vi.advanceTimersByTimeAsync(300);
      await settle();
    };
    const noticeTexts = () =>
      TestBed.inject(NoticeService)
        .notices()
        .map((n) => n.text);
    const deleteButton = (el: HTMLElement) =>
      el.querySelector('.details button.danger')?.textContent?.trim();
    const ZOMBIE = sample('zombie', 'Zombie', 'TOKEN', [STATUE]);

    it('shows all of them above the library when browsing, with their labels and downloads', async () => {
      const { el, settle, names } = setup({ samples: [DWARF, RIVER, ZOMBIE] });
      await settle();

      expect(sampleNames(el)).toEqual(['Dwarf fighter', 'River crossing', 'Zombie']);
      expect(el.querySelector('app-sample-pictures summary')?.textContent).toContain('(3)');
      const link = el.querySelector<HTMLAnchorElement>('app-sample-pictures a.download')!;
      expect(link.getAttribute('href')).toBe('/samples/dwarf-fighter');
      expect(link.getAttribute('download')).toBe('Dwarf fighter');
      expect(el.querySelector('app-sample-pictures .tag')?.textContent).toBe('statue');
      expect(el.querySelector('app-sample-pictures .added')?.textContent?.trim()).toBe('Sample');
      // The library's own pictures follow, under a heading of their own.
      expect(names()).toEqual(['Dwarf fighter', 'River crossing', 'Zombie', 'Stone lion', 'Lion']);
      expect(el.querySelector('h2')?.textContent).toBe('Uploaded pictures');
    });

    it('offers only those for the use when picking, and chooses one with a click', async () => {
      const { el, settle, pickedSamples, picked } = setup({
        pick: true,
        samples: [DWARF, RIVER, WIZARD],
        sampleChoice: 'TOKEN',
      });
      await settle();

      expect(sampleNames(el)).toEqual(['Dwarf fighter', 'Wizard']);
      expect(el.querySelector('app-sample-pictures a.download')).toBeNull();
      (el.querySelector('button[aria-label="Choose Wizard"]') as HTMLButtonElement).click();

      expect(pickedSamples).toEqual([WIZARD]);
      expect(picked).toEqual([]);
    });

    it('shows none when asked for none, or for a use none is for', async () => {
      const none = setup({ pick: true, samples: [DWARF, RIVER], sampleChoice: 'none' });
      await none.settle();
      expect(none.el.querySelector('app-sample-pictures')).toBeNull();
      expect(none.el.querySelector('h2')).toBeNull();
      TestBed.resetTestingModule();

      const handout = setup({ pick: true, samples: [DWARF, RIVER], sampleChoice: 'HANDOUT' });
      await handout.settle();
      expect(handout.el.querySelector('app-sample-pictures')).toBeNull();
    });

    it('are found by the name typed and by their labels, and by having none', async () => {
      const shown = setup({ canEdit: true, samples: [DWARF, RIVER, ZOMBIE] });
      const { el, settle, button } = shown;
      await settle();
      await search(shown, ' RIVER ');
      expect(sampleNames(el)).toEqual(['River crossing']);
      expect(el.querySelector('app-sample-pictures summary')?.textContent).toContain('(1 of 3)');

      await search(shown, '');
      button('statue').click();
      await settle();
      expect(sampleNames(el)).toEqual(['Zombie']);
      button('lion').click();
      await settle();
      expect(el.querySelector('app-sample-pictures')).toBeNull();

      const only = el.querySelector('input[name="libraryUnlabeled"]') as HTMLInputElement;
      only.checked = true;
      only.dispatchEvent(new Event('change'));
      await settle();
      expect(sampleNames(el)).toEqual(['Dwarf fighter', 'River crossing']);

      button('Trash').click();
      await settle();
      expect(el.querySelector('app-sample-pictures')).toBeNull();
    });

    it('counts the labels only on the samples offered when picking', async () => {
      // The server counts statue on Stone lion, the zombie and the map.
      const samples = [ZOMBIE, sample('statues', 'Statues', 'BACKGROUND', [STATUE])];
      const labels = [LION, { ...STATUE, count: 3 }];
      const page = setup({ samples, labels });
      await page.settle();
      expect(page.matches('.filters')).toEqual(['lion 2', 'statue 3']);
      TestBed.resetTestingModule();

      const tokens = setup({ samples, labels, pick: true, sampleChoice: 'TOKEN' });
      await tokens.settle();
      expect(tokens.matches('.filters')).toEqual(['lion 2', 'statue 2']);
      TestBed.resetTestingModule();

      const objects = setup({ samples, labels, pick: true, sampleChoice: 'none' });
      await objects.settle();
      expect(objects.matches('.filters')).toEqual(['lion 2', 'statue 1']);
    });

    it('are shown as the library shows its own pictures, by the switch above both', async () => {
      const { el, settle } = setup({ samples: [DWARF, RIVER] });
      await settle();
      const samples = () => el.querySelector('app-sample-pictures .pictures')!;
      const views = el.querySelector('app-segmented-control')!;
      expect(
        views.compareDocumentPosition(samples()) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      for (const [label, view] of [
        ['Small icons', 'small'],
        ['List', 'list'],
        ['Large icons', 'large'],
      ]) {
        (views.querySelector(`[aria-label="${label}"]`) as HTMLElement).click();
        await settle();
        for (const list of [samples(), own(el)]) {
          expect(['large', 'small', 'list'].filter((v) => list.classList.contains(v))).toEqual([
            view,
          ]);
        }
      }
      expect(samples().querySelector('.size')?.textContent).toBe('4 × 4');
      expect(samples().querySelector('.type')?.textContent).toBe('WebP');
    });

    it('are large while picking, whatever the library page shows', async () => {
      localStorage.setItem(LIBRARY_VIEW_KEY, 'list');
      const { el, settle } = setup({ pick: true, samples: [DWARF], sampleChoice: 'TOKEN' });
      await settle();

      expect(el.querySelector('app-sample-pictures .pictures')?.classList).toContain('large');
      expect(el.querySelector('app-sample-pictures .meta')).toBeNull();
    });

    describe('folding', () => {
      it('starts folded when the library has pictures of its own, else open', async () => {
        const full = setup({ samples: [DWARF] });
        await full.settle();
        expect(group(full.el).open).toBe(false);
        TestBed.resetTestingModule();

        const empty = setup({ empty: true, samples: [DWARF] });
        await empty.settle();
        expect(group(empty.el).open).toBe(true);
        // The event a browser sends for a group that is there open is nobody's choice.
        group(empty.el).dispatchEvent(new Event('toggle'));
        expect(localStorage.getItem(SAMPLES_KEY)).toBeNull();
      });

      it('is not shown before that is known, and open when the library cannot be loaded', async () => {
        const { el, api, settle } = setup({ samples: [DWARF] });
        const answer = new Subject<{ images: LibraryImage[]; more: boolean }>();
        api.libraryImages.mockReturnValue(answer);
        await settle();
        expect(group(el)).toBeNull();

        answer.error(new Error('down'));
        await settle();
        expect(group(el).open).toBe(true);
      });

      it('is shown when the first search failed after another took its place', async () => {
        const shown = setup({ empty: true, samples: [DWARF] });
        const first = new Subject<{ images: LibraryImage[]; more: boolean }>();
        shown.api.libraryImages.mockReturnValueOnce(first);
        await shown.settle();
        await search(shown, 'dwarf');
        expect(group(shown.el)).toBeNull();

        first.error(new Error('down'));
        await shown.settle();

        expect(group(shown.el).open).toBe(true);
        expect(shown.el.querySelector('.problem')).toBeNull();
      });

      it('stays as it was left by hand the next time', async () => {
        const first = setup({ samples: [DWARF] });
        await first.settle();
        await fold(first, true);
        TestBed.resetTestingModule();
        const next = setup({ samples: [DWARF] });
        await next.settle();
        expect(group(next.el).open).toBe(true);
        await fold(next, false);
        TestBed.resetTestingModule();

        const last = setup({ empty: true, samples: [DWARF] });
        await last.settle();
        expect(group(last.el).open).toBe(false);
      });

      it('is undone by a search that finds some, which is not remembered', async () => {
        const shown = setup({ samples: [DWARF, WIZARD] });
        const { el, settle } = shown;
        await settle();
        expect(group(el).open).toBe(false);

        await search(shown, 'dwarf');
        expect(group(el).open).toBe(true);
        // Folded by hand, it stays so for this search only.
        await fold(shown, false);
        expect(group(el).open).toBe(false);
        await search(shown, 'wiz');
        expect(group(el).open).toBe(true);

        await search(shown, '');
        expect(group(el).open).toBe(false);
        expect(localStorage.getItem(SAMPLES_KEY)).toBeNull();
      });

      it('lets go of the samples selected', async () => {
        localStorage.setItem(SAMPLES_KEY, 'open');
        const shown = setup({ samples: [DWARF, WIZARD] });
        await shown.settle();
        await shown.select('Wizard');
        await shown.select('Lion', { metaKey: true });

        await fold(shown, false);

        expect(shown.el.querySelector('.details .head')?.textContent).toContain('1 picture');
        expect(noticeTexts()).toEqual(['1 selected picture is no longer shown and was let go.']);
        shown.button('Select all').click();
        await shown.settle();
        expect(shown.el.querySelector('.details .head')?.textContent).toContain('2 pictures');
      });
    });

    describe('selecting', () => {
      beforeEach(() => localStorage.setItem(SAMPLES_KEY, 'open'));

      it('shows one in the panel, as coming with RemoteRPG, with no name to change nor Delete', async () => {
        const { el, settle, select } = setup({ canEdit: true, samples: [DWARF, ZOMBIE] });
        await settle();

        await select('Zombie');

        expect(
          [...el.querySelectorAll('.details .facts > *')].map((f) => f.textContent?.trim()),
        ).toEqual(['Type', 'WebP', 'Size', '4 × 4', 'From', 'RemoteRPG']);
        expect(el.querySelector('input[name="libraryPictureName"]')).toBeNull();
        expect(el.querySelector('.details .name')?.textContent).toBe('Zombie');
        expect(el.querySelector('.details .actions a')?.getAttribute('href')).toBe(
          '/samples/zombie',
        );
        expect(deleteButton(el)).toBeUndefined();

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
        await settle();
        expect(noticeTexts()).toEqual(['Samples come with RemoteRPG and cannot be deleted.']);
      });

      it('runs with Shift from a sample into the uploaded pictures, downloaded together', async () => {
        const { el, settle, select } = setup({
          canDownloadSeveral: true,
          samples: [DWARF, ZOMBIE],
        });
        await settle();

        await select('Zombie');
        await select('Stone lion', { shiftKey: true });

        const link = el.querySelector<HTMLAnchorElement>('.details .actions a')!;
        expect(link.textContent?.trim()).toBe('Download 2 pictures');
        expect(link.getAttribute('href')).toBe('/zip?a,zombie');
      });

      it('labels samples and uploaded pictures in one change, with one Undo', async () => {
        const { el, api, settle, select, matches } = setup({
          canEdit: true,
          samples: [DWARF, ZOMBIE],
        });
        await settle();
        await select('Dwarf fighter');
        await select('Lion', { metaKey: true });
        expect(matches()).toEqual(['lion', 'statue']);

        (el.querySelector('.details .match') as HTMLButtonElement).click();
        await settle();
        expect(api.changeLibraryLabels).toHaveBeenCalledTimes(1);
        expect(api.changeLibraryLabels).toHaveBeenCalledWith(['b'], ['dwarf-fighter'], ['l1'], []);
        expect(el.querySelector('app-sample-pictures .tag')?.textContent).toBe('lion');
        await settle();
        expect(noticeTexts()).toEqual(['Put lion on 2 pictures.']);

        TestBed.inject(NoticeService).notices()[0].action!.run();
        await settle();
        expect(api.changeLibraryLabels).toHaveBeenLastCalledWith(
          ['b'],
          ['dwarf-fighter'],
          [],
          ['l1'],
        );
      });

      it('keeps a sample shown while it is labeled, until the next search', async () => {
        const shown = setup({ canEdit: true, samples: [DWARF, WIZARD] });
        const { el, settle, select } = shown;
        await settle();
        const only = el.querySelector('input[name="libraryUnlabeled"]') as HTMLInputElement;
        only.checked = true;
        only.dispatchEvent(new Event('change'));
        await settle();

        await select('Wizard');
        (el.querySelector('.details .match') as HTMLButtonElement).click();
        await settle();
        expect(sampleNames(el)).toEqual(['Dwarf fighter', 'Wizard']);
        expect(el.querySelector('.details .name')?.textContent).toBe('Wizard');

        await search(shown, 'w');
        expect(sampleNames(el)).toEqual(['Dwarf fighter']);
      });

      it('deletes only the uploaded pictures among them, and says that the samples stay', async () => {
        const { el, api, settle, button } = setup({ canEdit: true, samples: [DWARF, ZOMBIE] });
        await settle();
        button('Select all 4 shown').click();
        await settle();
        expect(deleteButton(el)).toBe('Delete 2 of 4 pictures...');

        button('Delete 2 of 4').click();
        await settle();
        expect(el.textContent).toContain('Delete 2 pictures? They wait in the trash');
        expect(el.textContent).toContain('The 2 samples come with RemoteRPG and stay.');
        [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete')!.click();
        await settle();
        await settle();

        expect(api.trashLibraryImages).toHaveBeenCalledWith(['a', 'b']);
        expect(el.querySelector('.details .head')?.textContent).toContain('2 pictures');
        expect(deleteButton(el)).toBeUndefined();
      });
    });

    it('are pointed to when only they match the search', async () => {
      const shown = setup({ empty: true, samples: [DWARF, ZOMBIE] });
      const { el, settle, button } = shown;
      await settle();

      await search(shown, 'dwarf');
      expect(emptyText(el)).toContain('No uploaded pictures match “dwarf”; see the samples above.');
      await search(shown, 'dragon');
      expect(emptyText(el)).toContain('No pictures match “dragon”.');
      await search(shown, '');
      button('statue').click();
      await settle();
      expect(emptyText(el)).toContain(
        'No uploaded pictures have the label statue; see the samples above.',
      );
    });

    it('make an empty library say it has no other pictures', async () => {
      const picking = setup({
        pick: true,
        empty: true,
        samples: [RIVER],
        sampleChoice: 'BACKGROUND',
      });
      await picking.settle();
      expect(emptyText(picking.el)).toBe(
        'The library has no other pictures yet. Choose a sample above, or close this and upload a picture of your own.',
      );
      TestBed.resetTestingModule();

      const browsing = setup({ empty: true, samples: [RIVER] });
      await browsing.settle();
      expect(emptyText(browsing.el)).toBe(
        'The library has no other pictures yet: an admin adds them.',
      );
      TestBed.resetTestingModule();

      const admin = setup({ canEdit: true, empty: true, samples: [RIVER] });
      await admin.settle();
      expect(emptyText(admin.el)).toMatch(
        /^The library has no pictures of its own yet\. Upload pictures/,
      );
    });

    it('leave the library as it is when they could not be loaded', async () => {
      const { el, settle, names } = setup({ samples: 'failing' });
      await settle();

      expect(el.querySelector('app-sample-pictures')).toBeNull();
      expect(el.querySelector('.problem')).toBeNull();
      expect(names()).toEqual(['Stone lion', 'Lion']);
    });
  });

  describe('for an admin', () => {
    it('uploads pictures with the chosen labels', async () => {
      const { el, api, settle, button } = setup({ canEdit: true });
      await settle();
      button('lion').click();
      await settle();

      const input = el.querySelector('input[name="libraryUpload"]') as HTMLInputElement;
      const files = [new File(['x'], 'a.png'), new File(['y'], 'b.png')];
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
      await vi.waitFor(async () => {
        await settle();
        expect(api.uploadLibraryImage).toHaveBeenCalledTimes(2);
      });
      expect(api.uploadLibraryImage).toHaveBeenCalledWith(files[0], ['l1'], null);
    });

    /** Chooses files for the upload button. */
    const choose = (el: HTMLElement, ...files: File[]) => {
      const input = el.querySelector('input[name="libraryUpload"]') as HTMLInputElement;
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
    };
    /** The label file of a ZIP file unpacked before, chosen beside its picture a.png. */
    const labelsOfA = (...labels: string[]) =>
      new File(
        [
          JSON.stringify({
            format: 'remoterpg-library-1',
            pictures: [{ file: 'a.png', name: 'Ape', labels }],
          }),
        ],
        'library-labels.json',
      );

    it('asks which of the labels pictures came with to put on them, before it uploads any', async () => {
      const { el, api, settle, button } = setup({ canEdit: true });
      await settle();
      choose(el, new File(['x'], 'a.png'), labelsOfA('lion', 'cave'));
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('app-upload-labels-dialog')).not.toBeNull();
      });
      expect(api.uploadLibraryImage).not.toHaveBeenCalled();

      button('Upload 1 picture').click();
      await vi.waitFor(async () => {
        await settle();
        expect(api.uploadLibraryImage).toHaveBeenCalledTimes(1);
      });

      expect(api.createLabel).toHaveBeenCalledWith('cave');
      expect(api.uploadLibraryImage.mock.calls[0].slice(1)).toEqual([['l1', 'l3'], 'Ape']);
      expect(el.querySelector('app-upload-labels-dialog')).toBeNull();
    });

    it('uploads nothing when that is canceled', async () => {
      const { el, api, settle, button } = setup({ canEdit: true });
      await settle();
      choose(el, new File(['x'], 'a.png'), labelsOfA('lion'));
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('app-upload-labels-dialog')).not.toBeNull();
      });

      button('Cancel').click();
      await settle();

      expect(el.querySelector('app-upload-labels-dialog')).toBeNull();
      expect(api.uploadLibraryImage).not.toHaveBeenCalled();
    });

    /** A ZIP file of so many pictures without labels. */
    const zipOf = (pictures: number) =>
      new File(
        [
          zip(
            Array.from({ length: pictures }, (_, i) => ({
              path: `${i}.png`,
              data: new Uint8Array([1]),
            })),
          ).buffer as ArrayBuffer,
        ],
        'pictures.zip',
      );

    it('asks before it uploads much from ZIP files, which say nothing of their labels', async () => {
      const { el, api, settle } = setup({ canEdit: true });
      const confirm = TestBed.inject(ConfirmService);
      await settle();
      const asked = () =>
        vi.waitFor(async () => {
          await settle();
          expect(confirm.question()).toEqual({
            heading: 'Upload 52 pictures?',
            message: 'The ZIP files you chose hold 51 pictures, 51 B unpacked.',
            confirmLabel: 'Upload 52 pictures',
          });
        });

      choose(el, zipOf(51), new File(['x'], 'a.png'));
      await asked();
      confirm.answer(false);
      await settle();
      expect(api.uploadLibraryImage).not.toHaveBeenCalled();

      choose(el, zipOf(51), new File(['x'], 'a.png'));
      await asked();
      confirm.answer(true);
      await vi.waitFor(async () => {
        await settle();
        expect(api.uploadLibraryImage).toHaveBeenCalledTimes(52);
      });
    });

    it('says how much ZIP files hold when it asks about their labels', async () => {
      const { el, settle } = setup({ canEdit: true });
      await settle();
      choose(el, zipOf(3), new File(['x'], 'a.png'), labelsOfA('lion'));
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('app-upload-labels-dialog')?.textContent).toContain(
          'The ZIP files you chose hold 3 pictures, 3 B unpacked.',
        );
      });
    });

    it('uploads few pictures from a ZIP file unasked', async () => {
      const { el, api, settle } = setup({ canEdit: true });
      await settle();
      choose(el, zipOf(50));
      await vi.waitFor(async () => {
        await settle();
        expect(api.uploadLibraryImage).toHaveBeenCalledTimes(50);
      });
      expect(TestBed.inject(ConfirmService).question()).toBeNull();
    });

    it('says what an upload did, and undoes it', async () => {
      const { el, api, settle } = setup({ canEdit: true });
      await settle();
      api.uploadLibraryImage.mockReturnValueOnce(
        of({ added: false, image: image('a', 'Stone lion'), sample: null, labelsPut: ['l1'] }),
      );
      choose(el, new File(['x'], 'a.png'), new File(['y'], 'b.png'));
      const notices = TestBed.inject(NoticeService);
      await vi.waitFor(async () => {
        await settle();
        expect(notices.notices().at(-1)?.text).toBe(
          'Uploaded 1 picture. 1 was already in the library; its labels were added.',
        );
      });

      notices.notices().at(-1)!.action!.run();
      await settle();

      expect(api.trashLibraryImages).toHaveBeenCalledWith(['n']);
      expect(api.changeLibraryLabels).toHaveBeenCalledWith(['a'], [], [], ['l1']);
    });

    it('shows the pictures that failed, and tries them again', async () => {
      const { el, api, settle, button } = setup({ canEdit: true });
      await settle();
      api.uploadLibraryImage.mockReturnValueOnce(
        throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'Too large' } })),
      );
      choose(el, new File(['x'], 'a.png'), new File(['y'], 'b.png'));
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('app-upload-progress')?.textContent).toContain('a.png: Too large');
      });

      // The new one is not selected, which would scroll the list of those that failed away.
      expect(el.querySelector('.card.selected')).toBeNull();

      button('Try again').click();
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('app-upload-progress')).toBeNull();
      });
      expect(api.uploadLibraryImage).toHaveBeenCalledTimes(3);
    });

    it('says so when the files hold no pictures', async () => {
      const { el, api, settle } = setup({ canEdit: true });
      await settle();
      choose(el, new File(['no zip'], 'broken.zip'));
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('.problem')?.textContent).toContain(
          'broken.zip could not be read as a ZIP file.',
        );
      });
      expect(api.uploadLibraryImage).not.toHaveBeenCalled();
    });

    it('leaves the pictures another tab added meanwhile to the loading again as an upload ends', async () => {
      const { el, api, fixture, settle } = setup({ canEdit: true });
      await settle();
      const sending = new Subject<LibraryUploaded>();
      api.uploadLibraryImage.mockReturnValueOnce(sending);
      choose(el, new File(['x'], 'a.png'));
      await vi.waitFor(() => expect(api.uploadLibraryImage).toHaveBeenCalled());
      api.libraryImages.mockClear();

      fixture.componentInstance.addedElsewhere();
      await settle();
      expect(api.libraryImages).not.toHaveBeenCalled();

      sending.next({ added: true, image: image('n', 'New'), sample: null, labelsPut: [] });
      sending.complete();
      await vi.waitFor(() => expect(api.libraryImages).toHaveBeenCalledOnce());
    });

    it('says how far an upload came when the page is left during it', async () => {
      const { el, api, fixture, settle } = setup({ canEdit: true });
      await settle();
      const sending = new Subject<LibraryUploaded>();
      api.uploadLibraryImage.mockReturnValueOnce(sending);
      choose(el, new File(['x'], 'a.png'), new File(['y'], 'b.png'));
      await vi.waitFor(() => expect(api.uploadLibraryImage).toHaveBeenCalled());

      fixture.destroy();
      sending.next({ added: true, image: image('n', 'New'), sample: null, labelsPut: [] });
      sending.complete();

      await vi.waitFor(() =>
        expect(TestBed.inject(NoticeService).notices().at(-1)?.text).toBe(
          'The upload stopped as you left the library: 1 of 2 pictures were uploaded.',
        ),
      );
      expect(api.uploadLibraryImage).toHaveBeenCalledTimes(1);
    });

    it('offers the whole library to an editor who may download several pictures', async () => {
      const without = setup({ canEdit: true });
      await without.settle();
      expect(without.el.querySelector('app-library-export')).toBeNull();
      TestBed.resetTestingModule();

      const { el, settle } = setup({ canEdit: true, canDownloadSeveral: true });
      await settle();
      expect(el.querySelector('app-library-export')).not.toBeNull();
    });

    it('uploads from a button, which the keyboard reaches, opening the file chooser', async () => {
      const { el, settle } = setup({ canEdit: true });
      await settle();

      const upload = [...el.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Upload pictures'),
      )!;
      expect(upload.tabIndex).toBe(0);
      const input = el.querySelector('input[name="libraryUpload"]') as HTMLInputElement;
      expect(input.tabIndex).toBe(-1);
      const chooser = vi.spyOn(input, 'click').mockImplementation(() => undefined);
      upload.click();
      expect(chooser).toHaveBeenCalled();
    });

    it('shows the panel for the one picture selected, with its name to change', async () => {
      const { el, settle, select } = setup({ canEdit: true });
      await settle();

      expect(el.querySelector('.details')?.textContent).toContain('Click a picture to select it');

      await select('Stone lion');
      expect(el.querySelector('input[aria-label="Name of Stone lion"]')).not.toBeNull();
      expect(
        [...el.querySelectorAll('.details .facts > *')].map((f) => f.textContent?.trim()),
      ).toEqual(['Type', 'PNG', 'Size', '10 × 10', 'Added', '2026-12-20']);
      expect(
        el.querySelector('.card button[aria-label="Stone lion"]')?.getAttribute('aria-pressed'),
      ).toBe('true');

      await select('Lion');
      expect(el.querySelector('input[aria-label="Name of Stone lion"]')).toBeNull();
      expect(el.querySelector('input[aria-label="Name of Lion"]')).not.toBeNull();

      // A plain click on the one selected keeps it: a click means "just this one".
      await select('Lion');
      expect(el.querySelector('input[aria-label="Name of Lion"]')).not.toBeNull();
    });

    it('renames and labels the selected picture, and deletes it into the trash, with Undo', async () => {
      const { el, api, settle, button, names, select, matches } = setup({ canEdit: true });
      await settle();

      await select('Lion');
      const name = el.querySelector('input[aria-label="Name of Lion"]') as HTMLInputElement;
      name.value = 'Big lion';
      name.dispatchEvent(new Event('change'));
      await settle();
      expect(api.renameLibraryImage).toHaveBeenCalledWith('b', 'Big lion');
      expect(names()).toContain('Big lion');

      expect(matches()).toEqual(['lion', 'statue']);
      (el.querySelector('.details .match') as HTMLButtonElement).click();
      await settle();
      expect(api.changeLibraryLabels).toHaveBeenCalledWith(['b'], [], ['l1'], []);
      // One picture: its labels show the change, with no notice to undo it.
      expect(TestBed.inject(NoticeService).notices()).toEqual([]);

      await select('Stone lion');
      (
        el.querySelector('button[aria-label="Take lion off Stone lion"]') as HTMLButtonElement
      ).click();
      await settle();
      expect(api.changeLibraryLabels).toHaveBeenLastCalledWith(['a'], [], [], ['l1']);

      button('Delete 1 picture').click();
      await settle();
      expect(el.textContent).toContain(
        'Delete Stone lion? It waits in the trash for 7 days, where it can be restored.',
      );
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete')!.click();
      // Deleting waits for the server, then reloads the labels.
      await settle();
      await settle();
      expect(api.trashLibraryImages).toHaveBeenCalledWith(['a']);
      expect(names()).not.toContain('Stone lion');
      expect(el.querySelector('.details')?.textContent).toContain('Click a picture to select it');

      const [notice] = TestBed.inject(NoticeService).notices();
      expect(notice.text).toBe('Moved Stone lion to the trash.');
      notice.action!.run();
      await settle();
      await settle();
      expect(api.restoreLibraryImages).toHaveBeenCalledWith(['a']);
      expect(names()).toContain('Stone lion');
      expect(el.querySelector('input[aria-label="Name of Stone lion"]')).not.toBeNull();
    });

    it('labels several pictures at once, showing the labels on only some, with Undo', async () => {
      const { el, api, settle, select, matches } = setup({ canEdit: true });
      await settle();

      await select('Stone lion');
      await select('Lion', { metaKey: true });
      expect(el.querySelector('.details .head')?.textContent).toContain('2 pictures');
      expect(el.querySelector('input[aria-label^="Name of "]')).toBeNull();
      // Lion carries no label, so lion and statue are on 1 of the 2.
      expect(
        [...el.querySelectorAll('.details .tag.partial')].map((t) =>
          t.textContent?.replace(/\s+/g, ' ').trim(),
        ),
      ).toEqual(['lion 1 of 2', 'statue 1 of 2']);
      expect(matches()).toEqual(['lion', 'statue']);

      (
        el.querySelector(
          'button[aria-label="Put lion on the other 1 picture"]',
        ) as HTMLButtonElement
      ).click();
      await settle();
      expect(api.changeLibraryLabels).toHaveBeenCalledWith(['b'], [], ['l1'], []);
      expect(el.querySelector('.details .tag.partial')?.textContent).toContain('statue');

      (
        el.querySelector('button[aria-label="Take lion off 2 pictures"]') as HTMLButtonElement
      ).click();
      await settle();
      expect(api.changeLibraryLabels).toHaveBeenLastCalledWith(['a', 'b'], [], [], ['l1']);
      // The label picker's × is answered after its search is emptied, a step later.
      await settle();
      const notices = TestBed.inject(NoticeService).notices();
      expect(notices.map((n) => n.text)).toEqual(['Took lion off 2 pictures.']);

      notices[0].action!.run();
      await settle();
      expect(api.changeLibraryLabels).toHaveBeenLastCalledWith(['a', 'b'], [], ['l1'], []);
    });

    it('tells how long the trash keeps them on this server', async () => {
      const { el, settle, button, select } = setup({ canEdit: true });
      await settle();
      vi.stubGlobal('fetch', async () => Response.json({ libraryTrashDays: 3000 }));
      await TestBed.inject(LimitsService).load();
      vi.unstubAllGlobals();
      await settle();

      button('Select all 2 shown').click();
      await settle();
      button('Delete 2 pictures').click();
      await settle();
      expect(el.textContent).toContain('They wait in the trash for 3000 days');
      [...el.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button')]
        .find((b) => b.textContent?.trim() === 'Cancel')!
        .click();
      await settle();

      button('Trash').click();
      await settle();
      expect(el.textContent).toContain('Deleted pictures wait here for 3000 days');
      await select('Old map');
      const gone = Date.parse('2026-12-20T10:00:00Z') + 3000 * 86_400_000;
      const left = Math.max(0, Math.ceil((gone - Date.now()) / 86_400_000));
      expect(el.querySelector('.details')?.textContent).toContain(
        `deleted for good in ${left} day`,
      );
    });

    it('deletes several pictures after asking, saying how many', async () => {
      const { el, api, settle, button, names } = setup({ canEdit: true });
      await settle();

      button('Select all 2 shown').click();
      await settle();
      button('Delete 2 pictures').click();
      await settle();
      expect(el.textContent).toContain('Delete 2 pictures? They wait in the trash for 7 days');
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete')!.click();
      await settle();
      await settle();

      expect(api.trashLibraryImages).toHaveBeenCalledWith(['a', 'b']);
      expect(names()).toEqual([]);
      expect(TestBed.inject(NoticeService).notices()[0].text).toBe(
        'Moved 2 pictures to the trash.',
      );
    });

    it('asks to delete the selected pictures with the Delete key, away from text fields', async () => {
      const { el, settle, select, labelSearch } = setup({ canEdit: true });
      await settle();
      await select('Lion');

      labelSearch().dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
      await settle();
      expect(el.textContent).not.toContain('Delete Lion?');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
      await settle();
      expect(el.textContent).toContain('Delete Lion?');
    });

    it('selects the pictures just uploaded, with the focus in the label search', async () => {
      const { el, api, settle } = setup({ canEdit: true });
      api.libraryImages.mockImplementation(() =>
        of({ images: [image('n', 'New'), image('a', 'Stone lion', [LION, STATUE])], more: false }),
      );
      await settle();

      const input = el.querySelector('input[name="libraryUpload"]') as HTMLInputElement;
      Object.defineProperty(input, 'files', {
        value: [new File(['x'], 'new.png')],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      for (let i = 0; i < 4; i++) {
        await settle();
      }

      expect(el.querySelector('.details .head')?.textContent).toContain('1 picture');
      expect(el.querySelector('input[aria-label="Name of New"]')).not.toBeNull();
      expect(document.activeElement?.getAttribute('name')).toBe('selectionLabelSearch');
    });

    it('shows only the pictures with no label, leaving the labels chosen', async () => {
      const { el, api, settle, button } = setup({ canEdit: true });
      await settle();
      button('lion').click();
      await settle();

      const only = el.querySelector('input[name="libraryUnlabeled"]') as HTMLInputElement;
      only.checked = true;
      only.dispatchEvent(new Event('change'));
      await settle();
      expect(api.libraryImages).toHaveBeenLastCalledWith('', [], 0, {
        unlabeled: true,
        trash: false,
      });

      button('statue').click();
      await settle();
      expect(only.checked).toBe(false);
      expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l2'], 0, PLAIN);
    });

    it('shows the trash, where pictures are restored or deleted for good', async () => {
      const { el, api, settle, button, names, select } = setup({ canEdit: true });
      await settle();

      button('Trash').click();
      await settle();
      expect(api.libraryImages).toHaveBeenLastCalledWith('', [], 0, {
        unlabeled: false,
        trash: true,
      });
      expect(names()).toEqual(['Old map']);
      expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
      expect(el.textContent).toContain('Deleted pictures wait here for 7 days');

      await select('Old map');
      expect(el.querySelector('.details .facts')?.textContent).toContain('In the trash');
      expect(el.querySelector('input[aria-label^="Name of "]')).toBeNull();
      button('Restore 1 picture').click();
      await settle();
      await settle();
      expect(api.restoreLibraryImages).toHaveBeenCalledWith(['t']);
      expect(names()).toEqual([]);
      expect(TestBed.inject(NoticeService).notices()[0].text).toBe('Restored Old map.');

      button('Back to the library').click();
      await settle();
      button('Trash').click();
      await settle();
      await select('Old map');
      button('Delete for good').click();
      await settle();
      expect(el.textContent).toContain('Delete Old map for good? This cannot be undone.');
      [...el.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button')]
        .find((b) => b.textContent?.trim() === 'Delete for good')!
        .click();
      await settle();
      expect(api.deleteLibraryImagesForGood).toHaveBeenCalledWith(['t']);
      expect(names()).toEqual([]);
    });

    it('says when the trash is empty', async () => {
      const { el, settle, button } = setup({ canEdit: true, empty: true });
      await settle();
      button('Trash').click();
      await settle();
      expect(el.querySelector('.empty')?.textContent?.trim()).toBe('The trash is empty.');
    });

    it('finds labels the selected picture lacks, A to Z, and adds them', async () => {
      const BEAST: LibraryLabel = { id: 'l3', name: 'Beast', count: 0 };
      const ANIMAL: LibraryLabel = { id: 'l4', name: 'animal', count: 0 };
      const { api, settle, select, matches, labelSearch } = setup({
        canEdit: true,
        labels: [STATUE, LION, BEAST, ANIMAL],
      });
      await settle();

      await select('Stone lion');
      // Stone lion already has lion and statue.
      expect(matches()).toEqual(['animal', 'Beast']);

      await select('Lion');
      labelSearch().value = 'st';
      labelSearch().dispatchEvent(new Event('input'));
      await settle();
      expect(matches()).toEqual(['Beast', 'statue']);

      labelSearch().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await settle();
      expect(api.changeLibraryLabels).toHaveBeenLastCalledWith(['b'], [], ['l3'], []);
    });

    it('starts the next selected picture with an empty label search', async () => {
      const { settle, select, labelSearch } = setup({ canEdit: true });
      await settle();

      await select('Stone lion');
      labelSearch().value = 'st';
      labelSearch().dispatchEvent(new Event('input'));
      await settle();
      await select('Lion');

      expect(labelSearch().value).toBe('');
    });

    it('creates a label from the selected picture and puts it on the picture', async () => {
      const { api, settle, select, createLabel } = setup({ canEdit: true });
      await settle();

      await select('Lion');
      await createLabel('.details', 'griffin');

      expect(api.createLabel).toHaveBeenCalledWith('griffin');
      expect(api.changeLibraryLabels).toHaveBeenCalledWith(['b'], [], ['l3'], []);
    });

    it('creates a label from the filter and filters by it, for new pictures', async () => {
      const { el, api, settle, createLabel } = setup({ canEdit: true });
      await settle();
      expect(el.querySelector('input[name="newLabel"]')).toBeNull();

      await createLabel('.filters', 'griffin');

      expect(api.createLabel).toHaveBeenCalledWith('griffin');
      expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l3'], 0, PLAIN);
      expect(api.changeLibraryLabels).not.toHaveBeenCalled();
    });

    describe('under Manage labels', () => {
      const manage = (el: HTMLElement, name: string) =>
        [...el.querySelectorAll('app-label-manager .match')].find((m) =>
          m.textContent?.trim().startsWith(name),
        ) as HTMLButtonElement;

      it('renames a label, and shows the pictures that carry it', async () => {
        const { el, api, settle, button } = setup({ canEdit: true });
        await settle();

        manage(el, 'lion').click();
        await settle();
        const rename = el.querySelector(
          'input[aria-label="Name of label lion"]',
        ) as HTMLInputElement;
        rename.value = 'big cat';
        rename.dispatchEvent(new Event('change'));
        await settle();
        expect(api.renameLabel).toHaveBeenCalledWith('l1', 'big cat');

        button('show them').click();
        await settle();
        expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l1'], 0, PLAIN);
      });

      it('deletes a label in use after asking, and stops filtering by it', async () => {
        const { el, api, settle, button } = setup({ canEdit: true });
        await settle();
        button('statue').click();
        await settle();

        manage(el, 'statue').click();
        await settle();
        (el.querySelector('button[aria-label="Delete label statue"]') as HTMLButtonElement).click();
        await settle();
        expect(el.textContent).toContain('Delete statue? It is on one picture');
        button('Delete').click();
        await settle();
        await settle();

        expect(api.deleteLabel).toHaveBeenCalledWith('l2');
        expect(api.libraryImages).toHaveBeenLastCalledWith('', [], 0, PLAIN);
      });

      it('deletes the unused labels together, and stops filtering by them', async () => {
        const OLD: LibraryLabel = { id: 'l3', name: 'old', count: 0 };
        const { el, api, settle, button } = setup({
          canEdit: true,
          labels: [LION, STATUE, OLD],
        });
        await settle();
        button('old').click();
        await settle();
        expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l3'], 0, PLAIN);

        const unused = el.querySelector('input[name="unusedOnly"]') as HTMLInputElement;
        unused.checked = true;
        unused.dispatchEvent(new Event('change'));
        await settle();
        button('Delete all 1 unused label').click();
        await settle();
        api.libraryLabels.mockReturnValue(of([LION, STATUE]));
        [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete')!.click();
        // Deleting waits for the server, reloads the labels, then searches without the deleted ones.
        await settle();
        await settle();
        await settle();

        expect(api.deleteUnusedLabels).toHaveBeenCalledTimes(1);
        expect(api.libraryImages).toHaveBeenLastCalledWith('', [], 0, PLAIN);
      });
    });

    it("gives the server's reason when a label cannot be created", async () => {
      const { el, api, settle, createLabel } = setup({ canEdit: true });
      const message = 'The library can have at most 500 labels: delete one first';
      api.createLabel.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 409, error: { message } })),
      );
      await settle();

      await createLabel('.filters', 'griffin');

      expect(el.querySelector('.problem')?.textContent).toContain(message);
    });

    it('says when a change fails', async () => {
      const { el, api, settle, createLabel } = setup({ canEdit: true });
      api.createLabel.mockReturnValue(throwError(() => new Error('conflict')));
      await settle();

      await createLabel('.filters', 'griffin');

      expect(el.querySelector('.problem')?.textContent).toContain(
        'Could not add the label griffin',
      );
      // The field stays open with the name, to correct it.
      expect((el.querySelector('input[name="newLabel"]') as HTMLInputElement).value).toBe(
        'griffin',
      );
    });
  });
});

describe('noMatch', () => {
  it('names the search for pictures with no label', () => {
    expect(noMatch('', [], true)).toBe('Every picture has a label.');
    expect(noMatch('lion', ['statue'], true)).toBe('No pictures with no label match “lion”.');
    expect(noMatch('', [], true, true)).toBe(
      'Every uploaded picture has a label; the samples above have none.',
    );
    expect(noMatch('lion', [], true, true)).toBe(
      'No uploaded pictures with no label match “lion”; see the samples above.',
    );
  });

  it('names what was searched for: the name, the labels, or both', () => {
    expect(noMatch('lion', [])).toBe('No pictures match “lion”.');
    expect(noMatch('', ['statue'])).toBe('No pictures have the label statue.');
    expect(noMatch('', ['statue', 'stone'])).toBe('No pictures have the labels statue and stone.');
    expect(noMatch('lion', ['statue', 'stone', 'old'])).toBe(
      'No pictures match “lion” with the labels statue, stone and old.',
    );
  });
});
