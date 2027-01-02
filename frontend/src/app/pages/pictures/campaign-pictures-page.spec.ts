import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../../testing/api';
import { provideBoardStore } from '../../../testing/board-store';
import { chooseFiles } from '../../../testing/dom-helpers';
import { picture, pictureUse } from '../../../testing/pictures';
import {
  CampaignPicture,
  CampaignPictures,
  ImageImportResult,
  ImageInfo,
  ImagesDeleted,
} from '../../core/models';
import { ConfirmService } from '../../ui/confirm';
import { UnsavedWork } from '../../ui/unsaved-work';
import { PICTURE_LIGHTENER, PICTURE_SHRINKER } from '../../uploads/picture-uploads.service';
import { Notice, NoticeService } from '../../ui/notices';
import { CampaignPicturesPage } from './campaign-pictures-page';

const ORC = picture('orc', 'Orc', { folder: 'Monsters', size: 2048, width: 300, height: 200 });
const GOBLIN = picture('goblin', 'Goblin', {
  folder: 'Monsters',
  uses: [pictureUse('TOKEN', 'Goblin 1', 'Cave'), pictureUse('TOKEN', 'Goblin 2', 'Cave')],
});
const BAT = picture('bat', 'Bat', { width: null, height: null, size: 500 });
const CAVE = picture('cave', 'Cave', {
  type: 'BACKGROUND',
  uses: [pictureUse('BACKGROUND', 'Cave', 'Cave')],
});
const PLANKS = picture('planks', 'Planks', { type: 'FLOOR', builtin: 'planks@1' });
const ALL = [ORC, GOBLIN, BAT, CAVE, PLANKS];

interface Options {
  pictures?: CampaignPicture[];
  from?: string;
  /** The picture the address names. */
  added?: string;
  load?: () => Observable<CampaignPictures>;
  /** The campaign the tab is in, and as what; the page's own as its GM unless given, and null for none. */
  me?: { role: string; sessionId: string } | null;
}

async function render({
  pictures = ALL,
  from,
  added,
  load,
  me = { role: 'GM', sessionId: 'c1' },
}: Options = {}) {
  const tab = signal(me);
  const uploadImage = vi.fn((file: File, _type: string): Promise<string> =>
    Promise.resolve(`new-${file.name}`),
  );
  /** Makes each file a tenth of what it was, but for one named as if it cannot be. */
  const tenth = (file: File) =>
    Promise.resolve(
      file.name === 'Tight' ? null : new File([new Uint8Array(file.size / 10)], file.name),
    );
  const shrink = vi.fn(tenth);
  const lighten = vi.fn(tenth);
  const campaignPictures = vi.fn(
    load ??
      ((): Observable<CampaignPictures> =>
        of({ campaignName: 'Lost Mines', tokenPictureSize: 256, pictures })),
  );
  const deleteUnusedImages = vi.fn(
    (_id: string, ids: readonly string[]): Observable<ImagesDeleted> =>
      of({ deleted: [...ids], kept: [] }),
  );
  const deleteImage = vi.fn((_id: string, _imageId: string): Observable<void> => of(undefined));
  const renameImage = vi.fn((_id: string, imageId: string, name: string): Observable<ImageInfo> =>
    of({ ...pictures.find((p) => p.id === imageId)!, name }),
  );
  const mergeDuplicateImages = vi.fn((): Observable<{ merged: number }> => of({ merged: 1 }));
  const imageFile = vi.fn((_id: string, image: ImageInfo) =>
    Promise.resolve(new File([new Uint8Array(image.size ?? 0)], image.name)),
  );
  const makeImageSmaller = vi.fn(
    (
      _id: string,
      imageId: string,
      _file: File,
    ): Observable<{ imageId: string; originalId: string }> =>
      of({ imageId: `small-${imageId}`, originalId: imageId }),
  );
  const putOriginalImageBack = vi.fn((): Observable<void> => of(undefined));
  const importImages = vi.fn((_id: string, _file: File): Observable<ImageImportResult> =>
    of({ images: [picture('new', 'New')], skipped: 1, existing: 2 }),
  );
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: {
          snapshot: {
            paramMap: convertToParamMap({ campaignId: 'c1' }),
            queryParamMap: convertToParamMap({
              ...(from && { from }),
              ...(added && { picture: added }),
            }),
          },
        },
      },
      ...provideBoardStore({ me: tab, board: signal(null), uploadImage }),
      { provide: PICTURE_SHRINKER, useValue: shrink },
      { provide: PICTURE_LIGHTENER, useValue: lighten },
      ...provideApi({
        campaignPictures,
        deleteUnusedImages,
        deleteImage,
        renameImage,
        mergeDuplicateImages,
        importImages,
        imageFile,
        makeImageSmaller,
        putOriginalImageBack,
        adminImageUrl: (campaignId: string, imageId: string, size?: number) =>
          `/img/${campaignId}/${imageId}/${size}`,
      }),
    ],
  });
  const fixture = TestBed.createComponent(CampaignPicturesPage);
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
  };
  await settle();
  const root = fixture.nativeElement as HTMLElement;
  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();
  const tabs = () => [...root.querySelectorAll('[role=tab]')].map((t) => text(t));
  const chooseTab = async (label: string) => {
    [...root.querySelectorAll<HTMLButtonElement>('[role=tab]')]
      .find((t) => text(t)?.startsWith(label))!
      .click();
    await settle();
  };
  const cards = () =>
    [...root.querySelectorAll('.cards li.card')].map((card) => text(card.querySelector('.name')));
  const card = (name: string) =>
    [...root.querySelectorAll('.cards li.card')].find(
      (c) => text(c.querySelector('.name')) === name,
    ) as HTMLElement;
  const button = (label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b)?.startsWith(label));
  const setUnusedOnly = async (on: boolean) => {
    const box = root.querySelector('.check input') as HTMLInputElement;
    box.checked = on;
    box.dispatchEvent(new Event('change'));
    await settle();
  };
  const searchFor = async (words: string) => {
    const search = root.querySelector('input.search') as HTMLInputElement;
    search.value = words;
    search.dispatchEvent(new Event('input'));
    await settle();
  };
  const select = async (name: string) => {
    (card(name).querySelector('button.picture') as HTMLButtonElement).click();
    await settle();
  };
  const pane = () => root.querySelector('aside.details') as HTMLElement;
  return {
    fixture,
    root,
    settle,
    text,
    tabs,
    chooseTab,
    cards,
    card,
    button,
    setUnusedOnly,
    searchFor,
    select,
    pane,
    campaignPictures,
    deleteUnusedImages,
    deleteImage,
    renameImage,
    mergeDuplicateImages,
    importImages,
    shrink,
    lighten,
    imageFile,
    makeImageSmaller,
    putOriginalImageBack,
    uploadImage,
    tab,
  };
}

/** What the page told through the notices, kind and words. */
function told(): Pick<Notice, 'kind' | 'text'>[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map(({ kind, text }) => ({ kind, text }));
}

/** Opens every folder shown, which start closed. */
async function openFolders(root: HTMLElement, settle: () => Promise<void>) {
  root.querySelectorAll('details.folder').forEach((d) => ((d as HTMLDetailsElement).open = true));
  await settle();
}

describe('CampaignPicturesPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('names the campaign with its pictures in numbers, and opens the first kind there are pictures of', async () => {
    const { root, text, tabs, campaignPictures } = await render();

    expect(campaignPictures).toHaveBeenCalledWith('c1');
    expect(text(root.querySelector('app-page-header p'))).toBe(
      'Lost Mines: 5 pictures, 2 unused, 5.4 KB.',
    );
    expect(tabs()).toEqual([
      'Backgrounds (1)',
      'Tokens (3)',
      'Objects (0)',
      'Floors (1)',
      'Handouts (0)',
    ]);
    expect(root.querySelector('[role=tab][aria-selected=true]')?.textContent).toContain(
      'Backgrounds',
    );
  });

  it('remembers the kind chosen for the next time', async () => {
    const first = await render();
    await first.chooseTab('Tokens');
    TestBed.resetTestingModule();

    const { root } = await render();

    expect(root.querySelector('[role=tab][aria-selected=true]')?.textContent).toContain('Tokens');
  });

  it("shows each picture's pixels and size, and marks those nothing shows", async () => {
    const { root, settle, chooseTab, card, text } = await render();
    await chooseTab('Tokens');
    await openFolders(root, settle);

    expect(text(card('Orc').querySelector('.meta'))).toBe('300 × 200 · 2 KB');
    expect(text(card('Bat').querySelector('.meta'))).toBe('500 B');
    expect(card('Orc').querySelector('.unused')).not.toBeNull();
    expect(card('Bat').querySelector('.unused')).not.toBeNull();
    expect(card('Goblin').querySelector('.unused')).toBeNull();
    expect(card('Orc').querySelector('button')?.getAttribute('aria-label')).toBe('Orc, unused');
  });

  it('never marks a floor texture that comes with the app as unused', async () => {
    const { chooseTab, card } = await render();
    await chooseTab('Floors');

    expect(card('Planks').querySelector('.unused')).toBeNull();
  });

  it('puts the pictures in closed folders that say how many are unused, opened while searching', async () => {
    const { root, chooseTab, cards, searchFor, text } = await render();
    await chooseTab('Tokens');

    expect(text(root.querySelector('details.folder summary'))).toBe('Monsters (2 · 1 unused)');
    // Isolated, so that a character turning text around in a folder's name turns nothing else
    expect(root.querySelector('details.folder summary bdi')?.textContent).toBe('Monsters');
    expect((root.querySelector('details.folder') as HTMLDetailsElement).open).toBe(false);
    expect(cards()).toEqual(['Bat', 'Goblin', 'Orc']); // in the DOM, if folded

    await searchFor('mon gob');

    expect(cards()).toEqual(['Goblin']);
    expect((root.querySelector('details.folder') as HTMLDetailsElement).open).toBe(true);
  });

  it('keeps the folders as they were opened by hand once a search is cleared', async () => {
    const { root, chooseTab, searchFor } = await render();
    await chooseTab('Tokens');
    const folder = () => root.querySelector('details.folder') as HTMLDetailsElement;

    await searchFor('orc');
    expect(folder().open).toBe(true);
    folder().dispatchEvent(new Event('toggle')); // as the browser does when the page opens it
    await searchFor('');

    expect(folder().open).toBe(false);
  });

  it('sorts by name, the newest or the largest', async () => {
    const { root, settle, chooseTab, cards } = await render();
    await chooseTab('Tokens');
    const sort = root.querySelector('.sort select') as HTMLSelectElement;
    sort.value = 'largest';
    sort.dispatchEvent(new Event('change'));
    await settle();

    expect(cards()).toEqual(['Bat', 'Orc', 'Goblin']); // Bat in no folder comes first
    expect(root.querySelector('details.folder li.card .name')?.textContent).toBe('Orc');
  });

  it('says so when there are none of a kind, or none match', async () => {
    const { root, chooseTab, searchFor, text } = await render();
    await chooseTab('Objects');
    expect(text(root.querySelector('.cards .empty'))).toBe('No object pictures yet.');

    await chooseTab('Tokens');
    await searchFor('dragon');
    expect(text(root.querySelector('.cards .empty'))).toBe('No token pictures match.');
  });

  describe('Unused only', () => {
    it('shows only the unused, counts them on the tabs, and offers to delete them', async () => {
      const { root, chooseTab, setUnusedOnly, cards, tabs, button, text } = await render();
      await chooseTab('Tokens');
      expect(button('Delete')).toBeUndefined();
      expect(text(root.querySelector('.check'))).toBe('Unused only (2)');

      await setUnusedOnly(true);

      expect(cards()).toEqual(['Bat', 'Orc']);
      expect(tabs()[1]).toBe('Tokens (2 unused)');
      expect(tabs()[0]).toBe('Backgrounds (0 unused)');
      expect(text(button('Delete'))).toBe('Delete 2 unused...');
    });

    it('asks first, with the pictures, how many of what and the bytes freed, Cancel first', async () => {
      const { root, chooseTab, setUnusedOnly, button, settle, text, deleteUnusedImages } =
        await render();
      await chooseTab('Tokens');
      await setUnusedOnly(true);

      button('Delete 2 unused')!.click();
      await settle();

      const dialog = root.querySelector('app-confirm-dialog') as HTMLElement;
      expect(text(dialog.querySelector('h2'))).toBe('Delete 2 unused pictures?');
      expect(text(dialog.querySelector('p'))).toBe(
        '2 token pictures will be deleted, freeing 2.5 KB. This cannot be undone. Download campaign on the Campaign page keeps a copy of everything.',
      );
      expect([...dialog.querySelectorAll('.going img')].map((i) => i.getAttribute('alt'))).toEqual([
        'Bat',
        'Orc',
      ]);
      expect(document.activeElement?.textContent?.trim()).toBe('Cancel');

      [...dialog.querySelectorAll('button')].find((b) => text(b) === 'Cancel')!.click();
      await settle();
      expect(deleteUnusedImages).not.toHaveBeenCalled();
      expect(root.querySelector('app-confirm-dialog h2')).toBeNull();
    });

    it('deletes exactly the unused shown, and says how many went', async () => {
      const {
        root,
        chooseTab,
        setUnusedOnly,
        searchFor,
        button,
        settle,
        cards,
        deleteUnusedImages,
      } = await render();
      await chooseTab('Tokens');
      await setUnusedOnly(true);
      await searchFor('orc');

      button('Delete 1 unused')!.click();
      await settle();
      confirmIn(root, 'Delete 1 picture');
      await settle();

      expect(deleteUnusedImages).toHaveBeenCalledWith('c1', ['orc']);
      expect(told()).toEqual([{ kind: 'success', text: 'Deleted 1 picture.' }]);
      await searchFor('');
      expect(cards()).toEqual(['Bat']);
    });

    it('tells a deletion that went wrong at the top of the page', async () => {
      const { root, chooseTab, setUnusedOnly, button, settle, deleteUnusedImages } = await render();
      deleteUnusedImages.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 500, error: { message: 'Disk full' } })),
      );
      await chooseTab('Tokens');
      await setUnusedOnly(true);

      button('Delete 2 unused')!.click();
      await settle();
      confirmIn(root, 'Delete 2 pictures');
      await settle();

      expect(told()).toEqual([{ kind: 'error', text: 'Disk full' }]);
      expect(root.querySelector('.toolbar ~ .problem')).toBeNull();
    });

    it('deletes once while the deletion is under way', async () => {
      const { root, chooseTab, setUnusedOnly, button, settle, deleteUnusedImages } = await render();
      const answer = new Subject<ImagesDeleted>();
      deleteUnusedImages.mockReturnValue(answer);
      await chooseTab('Tokens');
      await setUnusedOnly(true);

      button('Delete 2 unused')!.click();
      await settle();
      confirmIn(root, 'Delete 2 pictures');
      await settle();

      expect(button('Deleting...')?.disabled).toBe(true);
      answer.next({ deleted: ['bat', 'orc'], kept: [] });
      answer.complete();
      await settle();
      expect(deleteUnusedImages).toHaveBeenCalledTimes(1);
      expect(button('Delete')).toBeUndefined(); // none unused are left
    });

    it('keeps those something shows by now, says so, and shows the pictures as they are now', async () => {
      const {
        root,
        chooseTab,
        setUnusedOnly,
        button,
        settle,
        campaignPictures,
        deleteUnusedImages,
      } = await render();
      deleteUnusedImages.mockReturnValue(of({ deleted: ['bat'], kept: ['orc'] }));
      await chooseTab('Tokens');
      await setUnusedOnly(true);

      button('Delete 2 unused')!.click();
      await settle();
      confirmIn(root, 'Delete 2 pictures');
      await settle();

      expect(told()).toEqual([
        { kind: 'warning', text: 'Deleted 1 picture. 1 is now used and was kept.' },
      ]);
      expect(campaignPictures).toHaveBeenCalledTimes(2);
    });
  });

  describe('the selected picture', () => {
    it('shows what it is and where it is used, map by map, and why it cannot be deleted yet', async () => {
      const { root, settle, chooseTab, select, pane, text } = await render();
      await chooseTab('Tokens');
      await openFolders(root, settle);
      expect(text(pane())).toBe('Select a picture to see where it is used, rename or delete it.');

      await select('Goblin');

      expect(facts(pane())['Kind']).toBe('Token picture');
      expect(text(pane().querySelector('.uses strong'))).toBe('Cave');
      expect([...pane().querySelectorAll('.use-line')].map((line) => text(line))).toEqual([
        '2 tokens: Goblin 1 and Goblin 2',
      ]);
      expect(text(pane().querySelector('.hint'))).toBe(
        'Used by 2 tokens: change or delete them first.',
      );
      expect(pane().querySelector('button.danger')).toBeNull();
      expect(card(root, 'Goblin').classList).toContain('selected');
    });

    it('shows the pixels, the kind of file and its size of one nothing shows, with Delete', async () => {
      const { root, settle, chooseTab, select, pane, text } = await render();
      await chooseTab('Tokens');
      await openFolders(root, settle);

      await select('Orc');

      expect(facts(pane())).toEqual({
        Folder: 'Monsters',
        Kind: 'Token picture',
        Pixels: '300 × 200',
        File: 'PNG, 2 KB',
        Added: '2026-12-01',
      });
      expect(text(pane())).toContain('Nowhere: no map, token, object, floor or handout shows it.');
      expect(text(pane().querySelector('button.danger'))).toBe('Delete picture');
    });

    it('deletes it once asked', async () => {
      const { root, settle, chooseTab, select, pane, cards, deleteImage } = await render();
      vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
      await chooseTab('Tokens');
      await openFolders(root, settle);
      await select('Orc');

      (pane().querySelector('button.danger') as HTMLButtonElement).click();
      await settle();

      expect(deleteImage).toHaveBeenCalledWith('c1', 'orc');
      expect(cards()).toEqual(['Bat', 'Goblin']);
    });

    it("shows the server's refusal in the pane, and the pictures as they are now", async () => {
      const { root, settle, chooseTab, select, pane, text, deleteImage, campaignPictures } =
        await render();
      vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
      deleteImage.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 409,
              error: { message: 'Used by 1 token: change or delete it first' },
            }),
        ),
      );
      await chooseTab('Tokens');
      await openFolders(root, settle);
      await select('Orc');

      (pane().querySelector('button.danger') as HTMLButtonElement).click();
      await settle();

      expect(text(pane().querySelector('.problem'))).toBe(
        'Used by 1 token: change or delete it first',
      );
      expect(campaignPictures).toHaveBeenCalledTimes(2);
    });

    it('renames it with Enter, and puts the name back with Escape', async () => {
      const {
        root,
        settle,
        chooseTab,
        select,
        pane,
        renameImage,
        card: cardOf,
        text,
      } = await render();
      await chooseTab('Tokens');
      await openFolders(root, settle);
      await select('Orc');
      const field = pane().querySelector('.name input') as HTMLInputElement;

      field.value = 'Orc chief';
      field.dispatchEvent(new Event('input'));
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      field.dispatchEvent(new Event('blur'));
      await settle();

      expect(renameImage).toHaveBeenCalledTimes(1);
      expect(renameImage).toHaveBeenCalledWith('c1', 'orc', 'Orc chief');
      expect(text(cardOf('Orc chief').querySelector('.meta'))).toBe('300 × 200 · 2 KB');

      field.value = 'Something else';
      field.dispatchEvent(new Event('input'));
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await settle();
      expect(field.value).toBe('Orc chief');
    });
  });

  describe('making pictures smaller', () => {
    const used = [pictureUse('TOKEN', 'Ogre', 'Cave')];
    const OGRE = picture('ogre', 'Ogre', { width: 900, height: 600, size: 400_000, uses: used });
    const TROLL = picture('troll', 'Troll', { width: 100, height: 90, size: 400_000, uses: used });
    const TIGHT = picture('tight', 'Tight', { width: 900, height: 900, size: 400_000, uses: used });
    const SPARE = picture('spare', 'Spare', { width: 900, height: 900, size: 400_000 });

    async function onTokens(pictures: CampaignPicture[]) {
      const page = await render({ pictures });
      await page.chooseTab('Tokens');
      return page;
    }

    it('gives the selected picture a smaller file, selects that, and takes it back on Undo', async () => {
      const small = { ...OGRE, id: 'small-ogre', size: 40_000, width: 384, height: 256 };
      let now = [OGRE];
      const page = await render({
        load: () => of({ campaignName: 'Lost Mines', tokenPictureSize: 256, pictures: now }),
      });
      await page.chooseTab('Tokens');
      page.card('Ogre').querySelector('button')!.click();
      await page.settle();
      now = [small, { ...OGRE, name: 'Ogre (original)', uses: [] }];
      page.button('Make smaller')!.click();
      await page.settle();

      expect(page.shrink).toHaveBeenCalledWith(expect.any(File), 256);
      expect(page.makeImageSmaller).toHaveBeenCalledWith('c1', 'ogre', expect.any(File));
      expect(page.card('Ogre').classList).toContain('selected');
      expect(page.button('Make smaller'), 'small as it is now').toBeUndefined();
      const [notice] = TestBed.inject(NoticeService).notices();
      expect(notice.text).toContain('Ogre made smaller: 391 KB to 39 KB.');

      now = [OGRE];
      notice.action!.run();
      await page.settle();
      expect(page.putOriginalImageBack).toHaveBeenCalledWith('c1', 'small-ogre', 'ogre');
      expect(page.card('Ogre').classList).toContain('selected');
    });

    it('says so when one would hardly get smaller, and does not offer it again', async () => {
      const page = await onTokens([TIGHT]);
      page.card('Tight').querySelector('button')!.click();
      await page.settle();
      page.button('Make smaller')!.click();
      await page.settle();

      expect(page.makeImageSmaller).not.toHaveBeenCalled();
      expect(told()[0].text).toContain('Tight would hardly get smaller');
      expect(page.button('Make smaller')).toBeUndefined();
      expect(page.button('Make 1 smaller')).toBeUndefined();
    });

    it('makes the large ones in use smaller once asked, and says what came of it', async () => {
      const page = await onTokens([OGRE, TROLL, TIGHT, SPARE, GOBLIN]);
      const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
      page.makeImageSmaller.mockReturnValueOnce(throwError(() => new Error('away')));

      page.button('Make 3 smaller...')!.click();
      await page.settle();

      expect(ask.mock.calls[0][0].message).toContain('They take 1.1 MB now.');
      expect(page.makeImageSmaller.mock.calls.map(([, id]) => id)).toEqual(['ogre', 'troll']);
      expect(told()).toEqual([
        {
          kind: 'warning',
          text: 'Made 1 picture smaller: 391 KB to 39 KB. Delete the unused originals to free their room. 1 would hardly get smaller. 1 could not be made smaller: try again.',
        },
      ]);
    });

    it('goes on past pictures the server refuses, and does not offer them again', async () => {
      const page = await onTokens([1, 2, 3, 4].map((n) => ({ ...OGRE, id: `o${n}` })));
      vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
      page.makeImageSmaller.mockImplementation(() =>
        throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Undo could' } })),
      );
      page.button('Make 4 smaller...')!.click();
      await page.settle();
      expect(page.makeImageSmaller).toHaveBeenCalledTimes(4);
      expect(told()).toEqual([
        {
          kind: 'info',
          text: 'No picture was made smaller. 4 must stay as they are for now.',
        },
      ]);
      expect(page.button('Make 4 smaller...')).toBeUndefined();
    });

    it('ends after three failures in a row', async () => {
      const page = await onTokens([1, 2, 3, 4, 5].map((n) => ({ ...OGRE, id: `o${n}` })));
      vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
      page.makeImageSmaller.mockImplementation(() => throwError(() => new Error('away')));
      page.button('Make 5 smaller...')!.click();
      await page.settle();
      expect(page.makeImageSmaller).toHaveBeenCalledTimes(3);
      expect(told()[0].text).toContain('3 could not be made smaller');
    });

    it('does nothing when the question is canceled', async () => {
      const page = await onTokens([OGRE]);
      vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(false);
      page.button('Make 1 smaller...')!.click();
      await page.settle();
      expect(page.imageFile).not.toHaveBeenCalled();
    });

    it.each(['Stop', 'leaving the page'])('ends after the one under way on %s', async (how) => {
      const page = await onTokens([OGRE, TROLL]);
      vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
      const answer = new Subject<{ imageId: string; originalId: string }>();
      page.makeImageSmaller.mockReturnValueOnce(answer);
      page.button('Make 2 smaller...')!.click();
      await page.settle();
      expect(page.text(page.root.querySelector('.toolbar [role=status]'))).toBe(
        'Making smaller: 1 of 2',
      );

      if (how === 'Stop') {
        page.button('Stop')!.click();
      } else {
        page.fixture.destroy();
      }
      answer.next({ imageId: 'small', originalId: 'ogre' });
      answer.complete();
      await new Promise((resolve) => setTimeout(resolve));

      expect(page.makeImageSmaller).toHaveBeenCalledTimes(1);
    });
  });

  describe('adding pictures', () => {
    const file = (name: string, size = 1000) => new File([new Uint8Array(size)], name);
    const refusal = (status: number) =>
      new HttpErrorResponse({ status, error: { message: 'That is no picture' } });

    /** The page, whose list has what was uploaded once it is loaded again. */
    async function adding() {
      const now = [...ALL];
      const page = await render({
        load: () => of({ campaignName: 'Lost Mines', tokenPictureSize: 256, pictures: [...now] }),
      });
      page.uploadImage.mockImplementation((f, type) => {
        const id = `new-${f.name}`;
        now.push(picture(id, f.name, { type: type as 'TOKEN' }));
        return Promise.resolve(id);
      });
      const choose = async (...files: File[]) => {
        chooseFiles(page.root, files, 'pictures');
        await page.settle();
      };
      return { ...page, choose };
    }

    it('adds the files as the kind shown, in order, and shows and tells of them', async () => {
      const heard = vi.fn();
      const channel = vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockImplementation(heard);
      const page = await adding();
      await page.chooseTab('Handouts');
      await page.choose(file('a.png'), file('b.png'));

      expect(page.uploadImage.mock.calls.map(([f, type]) => [f.name, type])).toEqual([
        ['a.png', 'HANDOUT'],
        ['b.png', 'HANDOUT'],
      ]);
      expect(page.lighten).toHaveBeenCalledWith(expect.any(File), 1024 * 1024);
      expect(page.cards()).toEqual(['a.png', 'b.png']);
      expect(told()).toEqual([
        {
          kind: 'success',
          text: 'Added 2 pictures to Handouts. 2 were made smaller: 2 KB to 200 B.',
        },
      ]);
      expect(heard.mock.calls[0][0]).toMatchObject({
        campaign: 'c1',
        images: [
          { id: 'new-a.png', type: 'HANDOUT' },
          { id: 'new-b.png', type: 'HANDOUT' },
        ],
      });
      channel.mockRestore();
    });

    it("gives tokens the campaign's size, and leaves a map alone up to a larger file", async () => {
      const page = await adding();
      await page.chooseTab('Tokens');
      await page.choose(file('orc.png'));
      await page.chooseTab('Backgrounds');
      await page.choose(file('map.png'));
      expect(page.shrink).toHaveBeenCalledExactlyOnceWith(expect.any(File), 256);
      expect(page.lighten).toHaveBeenCalledExactlyOnceWith(expect.any(File), 5 * 1024 * 1024);
    });

    it('goes on past files the server refuses, and names them with the reason they share', async () => {
      const page = await adding();
      page.uploadImage
        .mockRejectedValueOnce(refusal(400))
        .mockRejectedValueOnce(refusal(400))
        .mockRejectedValueOnce(refusal(400));
      await page.choose(file('1.pdf'), file('2.pdf'), file('3.pdf'), file('Tight'));
      expect(told()).toEqual([
        {
          kind: 'warning',
          text: 'Added 1 of 4 pictures to Backgrounds. Not added: 1.pdf, 2.pdf, 3.pdf. Could not upload the picture: That is no picture.',
        },
      ]);
    });

    it('tells the other tabs also when the pictures could not be loaded again', async () => {
      const heard = vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockReturnValue();
      const page = await adding();
      page.campaignPictures.mockReturnValueOnce(throwError(() => new Error('away')));
      await page.choose(file('a.png'));
      expect(heard).toHaveBeenCalledExactlyOnceWith({ campaign: 'c1', images: [] });
      expect(told().map((t) => t.text)).toContainEqual(expect.stringContaining('Added 1 picture'));
      heard.mockRestore();
    });

    it('does not say that a file was not added when the server gave no answer', async () => {
      const page = await adding();
      page.uploadImage.mockRejectedValueOnce(new HttpErrorResponse({ status: 0 }));
      await page.choose(file('a.png'));
      expect(told()).toEqual([
        {
          kind: 'warning',
          text: 'Perhaps not added: a.png. Could not upload the picture: the server cannot be reached. Choose them again to be sure: one that is there already is not added twice.',
        },
      ]);
    });

    it('leaves what was added out of a question about deleting the unused that is open', async () => {
      const page = await adding();
      await page.chooseTab('Tokens');
      await page.setUnusedOnly(true);
      let answer: () => void = () => undefined;
      const add = page.uploadImage.getMockImplementation()!;
      page.uploadImage.mockImplementationOnce(async (f, type) => {
        await new Promise<void>((resolve) => (answer = resolve));
        return add(f, type);
      });
      await page.choose(file('new.png'));
      page.button('Delete 2 unused')!.click();
      await page.settle();
      answer();
      await page.settle();
      expect(page.cards()).toContain('new.png');

      page.button('Delete 2 pictures')!.click();
      await page.settle();
      expect(page.deleteUnusedImages.mock.calls[0][1]).toHaveLength(2);
      expect(page.deleteUnusedImages.mock.calls[0][1]).not.toContain('new-new.png');
    });

    it('leaves what cannot be seen or turns the text round out of the names', async () => {
      const page = await adding();
      page.uploadImage.mockRejectedValue(refusal(400));
      await page.choose(file(`a${String.fromCodePoint(0x202e, 0x200b, 10)}b.png`));
      expect(told()[0].text).toContain('Not added: ab.png.');
    });

    it('cuts long file names', async () => {
      const page = await adding();
      page.uploadImage.mockRejectedValue(refusal(400));
      await page.choose(file('x'.repeat(255)));
      expect(told()[0].text.length).toBeLessThan(200);
    });

    it('names ten files at most', async () => {
      const page = await adding();
      page.uploadImage.mockRejectedValue(refusal(400));
      await page.choose(...Array.from({ length: 12 }, (_, i) => file(`${i}.pdf`)));
      expect(told()[0].text).toContain('No picture was added. Not added: 0.pdf,');
      expect(told()[0].text).toContain(' 9.pdf and 2 more.');
    });

    it('ends after three failures in a row, and says how many were not tried', async () => {
      const page = await adding();
      page.uploadImage.mockRejectedValue(refusal(503));
      await page.choose(...['a', 'b', 'c', 'd', 'e'].map((name) => file(name)));
      expect(page.uploadImage).toHaveBeenCalledTimes(3);
      expect(told()[0].text).toMatch(/2 were not tried\.$/);
    });

    it('counts one the campaign has already as there, not as added', async () => {
      const page = await adding();
      page.uploadImage.mockResolvedValue('cave');
      await page.choose(file('Cave.png'));
      expect(told()).toEqual([
        { kind: 'info', text: 'No picture was added. 1 was there already.' },
      ]);
    });

    it.each(['Stop', 'leaving the page'])('ends after the one under way on %s', async (how) => {
      const page = await adding();
      let answer: (id: string) => void = () => undefined;
      page.uploadImage.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      await page.choose(file('a'), file('b'));
      expect(page.text(page.root.querySelector('.toolbar [role=status]'))).toBe('Adding 1 of 2');
      expect(page.button('Add pictures')!.disabled).toBe(true);

      if (how === 'Stop') {
        page.button('Stop')!.click();
      } else {
        page.fixture.destroy();
      }
      const open = TestBed.inject(UnsavedWork).anyOpen;
      expect(open(), 'no new version loads over the one under way').toBe(true);
      answer('orc');
      await new Promise((resolve) => setTimeout(resolve));
      await new Promise((resolve) => setTimeout(resolve));

      expect(page.uploadImage).toHaveBeenCalledTimes(1);
      expect(told()[0].text).toContain('1 was not tried.');
      expect(open()).toBe(false);
    });

    it.each([
      ['a GM of another campaign', { role: 'GM', sessionId: 'c2' }],
      ['an admin in no campaign', null],
      ['a player of it', { role: 'PLAYER', sessionId: 'c1' }],
    ])('is not offered to %s', async (_who, me) => {
      const page = await render({ me });
      expect(page.button('Add pictures')).toBeUndefined();
    });

    it('adds nothing more once the GM has become a player', async () => {
      const page = await adding();
      page.uploadImage.mockImplementationOnce(() => {
        page.tab.set({ role: 'PLAYER', sessionId: 'c1' });
        return Promise.resolve('x');
      });
      await page.choose(file('a'), file('b'));
      expect(page.uploadImage).toHaveBeenCalledTimes(1);
      expect(page.campaignPictures, 'not asked for again').toHaveBeenCalledTimes(1);
      expect(told().map((t) => t.text)).toEqual([expect.stringContaining('1 was not tried.')]);
    });

    it('adds nothing more once the tab has left the campaign', async () => {
      const page = await adding();
      page.uploadImage.mockImplementationOnce(() => {
        page.tab.set({ role: 'GM', sessionId: 'c2' });
        return Promise.resolve('x');
      });
      await page.choose(file('a'), file('b'));
      expect(page.uploadImage).toHaveBeenCalledTimes(1);
      // The first is in the campaign: only what its page shows was left
      expect(told()).toEqual([
        {
          kind: 'warning',
          text: 'Added 1 of 2 pictures to Backgrounds. The campaign is no longer open in this tab. 1 was not tried.',
        },
      ]);
    });
  });

  describe('merging duplicates', () => {
    it('is offered only when there are duplicates, and merges them', async () => {
      const twin = picture('twin', 'Orc', { folder: 'Monsters', dataId: 'data-orc' });
      const none = await render();
      expect(none.button('Merge duplicates')).toBeUndefined();
      TestBed.resetTestingModule();

      const { button, settle, text, mergeDuplicateImages, campaignPictures } = await render({
        pictures: [...ALL, twin],
      });
      expect(text(button('Merge duplicates'))).toBe('Merge duplicates (1)');

      button('Merge duplicates')!.click();
      await settle();

      expect(mergeDuplicateImages).toHaveBeenCalledWith('c1');
      expect(campaignPictures).toHaveBeenCalledTimes(2);
      expect(told()).toEqual([{ kind: 'success', text: 'Merged 1 duplicate picture.' }]);
    });
  });

  it('imports token images from a ZIP file on the Tokens tab only, and tells how many', async () => {
    const { root, chooseTab, settle, importImages, campaignPictures } = await render();
    expect(root.querySelector('input[name=libraryInput]')).toBeNull();
    await chooseTab('Tokens');

    chooseFiles(root, [new File(['x'], 'monsters.zip')], 'libraryInput');
    await settle();

    expect(importImages).toHaveBeenCalledWith('c1', expect.any(File));
    expect(campaignPictures).toHaveBeenCalledTimes(2);
    expect(told()).toEqual([
      {
        kind: 'success',
        text: 'Imported 1 token picture; 2 were already there; skipped 1 file that is not an image, or not one that can be used.',
      },
    ]);
  });

  it('links to the picture tool on every tab, and to the token maker on the Tokens tab only', async () => {
    const { root, chooseTab } = await render({ from: 'campaign' });
    await chooseTab('Backgrounds');
    expect(root.querySelector('a[href="/tokens"]')).toBeNull();
    const tool = () => root.querySelector('a[href^="/picture-tool"]')!;
    expect(tool().textContent).toBe('Picture tool');
    expect(tool().getAttribute('href')).toBe('/picture-tool?for=c1&kind=BACKGROUND&from=campaign');
    await chooseTab('Tokens');
    expect(root.querySelector('a[href="/tokens"]')?.textContent).toBe('Token maker');
  });

  it.each([
    { added: 'cave', tab: 'Backgrounds', selected: ['Cave'] },
    { added: 'gone', tab: 'Tokens', selected: [] },
  ])('opens with the picture $added selected, when it is there', async (expected) => {
    localStorage.setItem('rrpg.picturesTab', 'TOKEN');
    const { root } = await render({ added: expected.added });
    expect(root.querySelector('[role=tab][aria-selected=true]')?.textContent).toContain(
      expected.tab,
    );
    const selected = [...root.querySelectorAll('.card.selected .name')].map((n) => n.textContent);
    expect(selected).toEqual(expected.selected);
  });

  it('leads back to the Campaign page when opened from it, else to All campaigns', async () => {
    const fromCampaign = await render({ from: 'campaign' });
    expect(fromCampaign.root.querySelector('a.back')?.getAttribute('href')).toBe('/campaign');
    TestBed.resetTestingModule();

    const { root } = await render();
    expect(root.querySelector('a.back')?.getAttribute('href')).toBe('/admin');
  });

  it("gives the server's reason when the pictures cannot be loaded", async () => {
    const { root, text } = await render({
      load: () =>
        throwError(
          () =>
            new HttpErrorResponse({ status: 403, error: { message: 'Only an admin may manage' } }),
        ),
    });

    expect(text(root.querySelector('.problem'))).toBe('Only an admin may manage');
    expect(root.querySelector('[role=tab]')).toBeNull();
  });
});

/** The facts of the side pane, by their labels. */
function facts(pane: HTMLElement): Record<string, string> {
  const labels = [...pane.querySelectorAll('dt')];
  return Object.fromEntries(
    labels.map((dt) => [
      dt.textContent?.trim() ?? '',
      dt.nextElementSibling?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    ]),
  );
}

/** Presses the button of the question before deleting the unused pictures. */
function confirmIn(root: HTMLElement, label: string): void {
  [...root.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button')]
    .find((b) => b.textContent?.trim() === label)!
    .click();
}

function card(root: HTMLElement, name: string): HTMLElement {
  return [...root.querySelectorAll('.cards li.card')].find(
    (c) => c.querySelector('.name')?.textContent?.trim() === name,
  ) as HTMLElement;
}
