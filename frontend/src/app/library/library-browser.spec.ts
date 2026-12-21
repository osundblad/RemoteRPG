import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import { LibraryImage, LibraryLabel, SamplePicture } from '../core/models';
import { LibraryBrowser, noMatch, SampleChoice } from './library-browser';
import { SAMPLES_FOLDED_KEY } from './sample-pictures';

const LION: LibraryLabel = { id: 'l1', name: 'lion', count: 2 };
const STATUE: LibraryLabel = { id: 'l2', name: 'statue', count: 1 };

const sample = (key: string, name: string, type: 'TOKEN' | 'BACKGROUND'): SamplePicture => ({
  key,
  name,
  type,
  contentType: 'image/webp',
  width: 4,
  height: 4,
});
const RIVER = sample('river-crossing', 'River crossing', 'BACKGROUND');
const DWARF = sample('dwarf-fighter', 'Dwarf fighter', 'TOKEN');
const WIZARD = sample('wizard', 'Wizard', 'TOKEN');

const image = (id: string, name: string, labels: LibraryLabel[] = []): LibraryImage => ({
  id,
  name,
  contentType: 'image/png',
  width: 10,
  height: 10,
  labels: labels.map(({ id, name }) => ({ id, name })),
  createdAt: '',
});

function setup(
  options: {
    canEdit?: boolean;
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
  const api = {
    libraryLabels: vi.fn(() => of(options.labels ?? [LION, STATUE])),
    libraryImages: vi.fn((_name: string, _labels: readonly string[], page: number) =>
      of({
        images: options.empty
          ? []
          : page === 0
            ? [image('a', 'Stone lion', [LION, STATUE]), image('b', 'Lion')]
            : [image('c', 'Old lion')],
        more: page === 0 && !!options.more,
      }),
    ),
    libraryImageUrl: (id: string, size?: number) => `/lib/${id}?size=${size}`,
    uploadLibraryImage: vi.fn(() => of(image('n', 'New'))),
    renameLibraryImage: vi.fn((id: string, name: string) => of(image(id, name))),
    deleteLibraryImage: vi.fn(() => of(undefined)),
    addLibraryLabel: vi.fn((id: string) => of(image(id, 'Lion', [LION]))),
    removeLibraryLabel: vi.fn((id: string) => of(image(id, 'Stone lion', [STATUE]))),
    createLabel: vi.fn((name: string) => of({ id: 'l3', name, count: 0 })),
    renameLabel: vi.fn((id: string, name: string) => of({ id, name, count: 2 })),
    deleteLabel: vi.fn(() => of(undefined)),
    deleteUnusedLabels: vi.fn(() => of(1)),
    samplePictures: vi.fn(() =>
      options.samples === 'failing'
        ? throwError(() => new Error('down'))
        : of(options.samples ?? []),
    ),
    samplePictureUrl: (key: string) => `/samples/${key}`,
  };
  TestBed.configureTestingModule({ providers: [...provideApi(api)] });
  const fixture = TestBed.createComponent(LibraryBrowser);
  fixture.componentRef.setInput('canEdit', !!options.canEdit);
  fixture.componentRef.setInput('pick', !!options.pick);
  if (options.sampleChoice) {
    fixture.componentRef.setInput('samples', options.sampleChoice);
  }
  const picked: LibraryImage[] = [];
  fixture.componentInstance.picked.subscribe((i) => picked.push(i));
  const pickedSamples: SamplePicture[] = [];
  fixture.componentInstance.pickedSample.subscribe((s) => pickedSamples.push(s));
  const el: HTMLElement = fixture.nativeElement;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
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
  const select = async (name: string) => {
    (el.querySelector(`button[aria-label="Select ${name}"]`) as HTMLButtonElement).click();
    await settle();
  };
  const matches = (where = '.editor') =>
    [...el.querySelectorAll(`${where} .match`)].map((m) =>
      m.textContent?.replace(/\s+/g, ' ').trim(),
    );
  const labelSearch = () => el.querySelector('input[name="labelSearch"]') as HTMLInputElement;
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
      expect(api.libraryImages).toHaveBeenLastCalledWith('', [], 0);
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
    expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l1'], 0);
    expect(matches('.filters')).toEqual(['statue 1']);
    button('statue').click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l1', 'l2'], 0);

    const search = el.querySelector('input[name="libraryName"]') as HTMLInputElement;
    search.value = 'stone';
    search.dispatchEvent(new Event('input'));
    expect(api.libraryImages).not.toHaveBeenLastCalledWith('stone', expect.anything(), 0);
    await vi.advanceTimersByTimeAsync(300);
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('stone', ['l1', 'l2'], 0);

    (el.querySelector('button[aria-label="Stop filtering by lion"]') as HTMLButtonElement).click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('stone', ['l2'], 0);

    button('Clear labels').click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('stone', [], 0);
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
    expect(api.libraryImages).toHaveBeenCalledWith('sto', [], 0);
  });

  it('shows more pictures on request', async () => {
    const { settle, button, names } = setup({ more: true });
    await settle();

    button('Show more').click();
    await settle();

    expect(names()).toEqual(['Stone lion', 'Lion', 'Old lion']);
    expect(button('Show more')).toBeUndefined();
  });

  it('chooses a picture with a click when picking, with no tools for changing the library', async () => {
    const { el, picked, settle } = setup({ pick: true, canEdit: true });
    await settle();

    (el.querySelector('button[aria-label="Choose Lion"]') as HTMLButtonElement).click();

    expect(picked.map((i) => i.id)).toEqual(['b']);
    expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
    expect(el.querySelector('.editor')).toBeNull();
    expect(el.querySelector('button[aria-label^="Select "]')).toBeNull();
    expect(el.querySelector('button[aria-label="New label"]')).toBeNull();
    expect(el.querySelector('a.download')).toBeNull();
  });

  describe('sample pictures', () => {
    const sampleNames = (el: HTMLElement) =>
      [...el.querySelectorAll('app-sample-pictures .name')].map((n) => n.textContent?.trim());
    const emptyText = (el: HTMLElement) =>
      el.querySelector('.empty')?.textContent?.replace(/\s+/g, ' ').trim();
    afterEach(() => localStorage.clear());

    it('shows all of them above the library when browsing, each to download', async () => {
      const { el, settle, names } = setup({ samples: [DWARF, RIVER, WIZARD] });
      await settle();

      expect(sampleNames(el)).toEqual(['Dwarf fighter', 'River crossing', 'Wizard']);
      expect(el.querySelector('app-sample-pictures summary')?.textContent).toContain('(3)');
      const link = el.querySelector<HTMLAnchorElement>('app-sample-pictures a.download')!;
      expect(link.getAttribute('href')).toBe('/samples/dwarf-fighter');
      expect(link.getAttribute('download')).toBe('Dwarf fighter');
      // The library's own pictures follow, as before.
      expect(names()).toEqual(['Dwarf fighter', 'River crossing', 'Wizard', 'Stone lion', 'Lion']);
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
      TestBed.resetTestingModule();

      const handout = setup({ pick: true, samples: [DWARF, RIVER], sampleChoice: 'HANDOUT' });
      await handout.settle();
      expect(handout.el.querySelector('app-sample-pictures')).toBeNull();
    });

    it('are found by the name typed, and are hidden while a label is chosen', async () => {
      const { el, settle, button } = setup({ samples: [DWARF, RIVER, WIZARD] });
      await settle();
      const search = el.querySelector('input[name="libraryName"]') as HTMLInputElement;
      search.value = ' RIVER ';
      search.dispatchEvent(new Event('input'));
      await settle();
      expect(sampleNames(el)).toEqual(['River crossing']);

      search.value = '';
      search.dispatchEvent(new Event('input'));
      button('lion').click();
      await settle();
      expect(el.querySelector('app-sample-pictures')).toBeNull();
    });

    it('fold away, and stay folded the next time', async () => {
      const first = setup({ samples: [DWARF] });
      await first.settle();
      const details = first.el.querySelector('app-sample-pictures details') as HTMLDetailsElement;
      expect(details.open).toBe(true);
      details.open = false;
      details.dispatchEvent(new Event('toggle'));
      expect(localStorage.getItem(SAMPLES_FOLDED_KEY)).toBe('true');
      TestBed.resetTestingModule();

      const next = setup({ samples: [DWARF] });
      await next.settle();
      expect(
        (next.el.querySelector('app-sample-pictures details') as HTMLDetailsElement).open,
      ).toBe(false);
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
      await settle();

      expect(api.uploadLibraryImage).toHaveBeenCalledTimes(2);
      expect(api.uploadLibraryImage).toHaveBeenCalledWith(files[0], ['l1']);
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

    it('shows one set of tools, for the picture selected', async () => {
      const { el, settle, select } = setup({ canEdit: true });
      await settle();

      expect(el.querySelector('.editor')?.textContent).toContain('Select a picture');
      expect(el.querySelector('.card input, .card .remove, .card .trash')).toBeNull();
      expect([...el.querySelectorAll('.card')][0].querySelectorAll('.tag')).toHaveLength(2);

      await select('Stone lion');
      expect(
        el.querySelectorAll('input[aria-label^="Name of "]:not([aria-label^="Name of label"])'),
      ).toHaveLength(1);
      expect(el.querySelector('input[aria-label="Name of Stone lion"]')).not.toBeNull();
      expect(
        el.querySelector('button[aria-label="Select Stone lion"]')?.getAttribute('aria-pressed'),
      ).toBe('true');

      await select('Lion');
      expect(el.querySelector('input[aria-label="Name of Stone lion"]')).toBeNull();
      expect(el.querySelector('input[aria-label="Name of Lion"]')).not.toBeNull();

      await select('Lion');
      expect(el.querySelector('input[aria-label="Name of Lion"]')).toBeNull();
      expect(el.querySelector('.editor')?.textContent).toContain('Select a picture');
    });

    it('renames, labels and deletes the selected picture', async () => {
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
      (el.querySelector('.editor .match') as HTMLButtonElement).click();
      await settle();
      expect(api.addLibraryLabel).toHaveBeenCalledWith('b', 'l1');

      await select('Stone lion');
      (
        el.querySelector('button[aria-label="Take lion off Stone lion"]') as HTMLButtonElement
      ).click();
      await settle();
      expect(api.removeLibraryLabel).toHaveBeenCalledWith('a', 'l1');

      const trash = el.querySelector('button[aria-label="Delete Stone lion"]') as HTMLButtonElement;
      // The trashcan that deletes everywhere, with its tooltip.
      expect(trash.classList).toContain('trash');
      expect(trash.title).toBe('Delete Stone lion');
      expect(trash.querySelector('app-icon')).not.toBeNull();
      trash.click();
      await settle();
      button('Delete').click();
      // Deleting waits for the server, then reloads the labels.
      await settle();
      await settle();
      expect(api.deleteLibraryImage).toHaveBeenCalledWith('a');
      expect(names()).not.toContain('Stone lion');
      expect(el.querySelector('.editor')?.textContent).toContain('Select a picture');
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
      expect(api.addLibraryLabel).toHaveBeenLastCalledWith('b', 'l3');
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
      await createLabel('.editor', 'griffin');

      expect(api.createLabel).toHaveBeenCalledWith('griffin');
      expect(api.addLibraryLabel).toHaveBeenCalledWith('b', 'l3');
    });

    it('creates a label from the filter and filters by it, for new pictures', async () => {
      const { el, api, settle, createLabel } = setup({ canEdit: true });
      await settle();
      expect(el.querySelector('input[name="newLabel"]')).toBeNull();

      await createLabel('.filters', 'griffin');

      expect(api.createLabel).toHaveBeenCalledWith('griffin');
      expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l3'], 0);
      expect(api.addLibraryLabel).not.toHaveBeenCalled();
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
        expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l1'], 0);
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
        expect(api.libraryImages).toHaveBeenLastCalledWith('', [], 0);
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
        expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l3'], 0);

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
        expect(api.libraryImages).toHaveBeenLastCalledWith('', [], 0);
      });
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
  it('names what was searched for: the name, the labels, or both', () => {
    expect(noMatch('lion', [])).toBe('No pictures match “lion”.');
    expect(noMatch('', ['statue'])).toBe('No pictures have the label statue.');
    expect(noMatch('', ['statue', 'stone'])).toBe('No pictures have the labels statue and stone.');
    expect(noMatch('lion', ['statue', 'stone', 'old'])).toBe(
      'No pictures match “lion” with the labels statue, stone and old.',
    );
  });
});
