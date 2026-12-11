import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import { ImageImportResult, ImageInfo } from '../core/models';
import { chooseFile } from '../../testing/dom-helpers';
import { ConfirmService } from '../ui/confirm';
import { byFolder, CampaignImages, duplicates } from './campaign-images';

const image = (
  id: string,
  name: string,
  type: ImageInfo['type'],
  folder = '',
  extra: Partial<ImageInfo> = {},
): ImageInfo => ({
  id,
  name,
  type,
  contentType: 'image/png',
  createdAt: '',
  folder,
  ...extra,
});

const images: ImageInfo[] = [
  image('img-1', 'Goblin', 'TOKEN'),
  image('img-2', 'Cave', 'BACKGROUND'),
];

async function render(sessionId = 'session-2', list: ImageInfo[] = images) {
  const adminSessionImages = vi.fn((_sessionId: string): Observable<ImageInfo[]> => of(list));
  const importImages = vi.fn((_sessionId: string, _file: File): Observable<ImageImportResult> =>
    of({ images: [image('img-3', 'Orc', 'TOKEN', 'Monsters')], skipped: 1, existing: 0 }),
  );
  const deleteImage = vi.fn((_sessionId: string, _imageId: string): Observable<void> =>
    of(undefined),
  );
  const mergeDuplicateImages = vi.fn((_sessionId: string): Observable<{ merged: number }> =>
    of({ merged: 0 }),
  );
  TestBed.configureTestingModule({
    providers: [
      ...provideApi({
        adminSessionImages,
        importImages,
        deleteImage,
        mergeDuplicateImages,
        adminImageUrl: (sessionId: string, imageId: string) => `/img/${sessionId}/${imageId}`,
      }),
    ],
  });
  const fixture = TestBed.createComponent(CampaignImages);
  fixture.componentRef.setInput('sessionId', sessionId);
  const countChanged = vi.fn();
  fixture.componentRef.setInput('countChanged', countChanged);
  // A turn of the event loop too, so that a handler awaiting several answers (a question, then the server) ends
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
  };
  await settle();
  const root = fixture.nativeElement as HTMLElement;
  const summaries = () =>
    [...root.querySelectorAll('summary')].map((s) => s.textContent?.replace(/\s+/g, ' ').trim());
  const row = (name: string) =>
    [...root.querySelectorAll('ul.images li')].find(
      (li) => (li.querySelector('input') as HTMLInputElement | null)?.value === name,
    ) as HTMLElement;
  return {
    fixture,
    root,
    adminSessionImages,
    importImages,
    deleteImage,
    mergeDuplicateImages,
    countChanged,
    settle,
    summaries,
    row,
  };
}

describe('CampaignImages', () => {
  it('loads the images of the campaign, grouped by type', async () => {
    const { adminSessionImages, summaries } = await render();

    expect(adminSessionImages).toHaveBeenCalledWith('session-2');
    expect(summaries()).toEqual([
      'Backgrounds (1)',
      'Tokens (1)',
      'Objects (0)',
      'Floors (0)',
      'Handouts (0)',
    ]);
  });

  it("gives the server's reason when the images cannot be loaded", async () => {
    const { fixture, root, adminSessionImages, settle } = await render();
    adminSessionImages.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 404, error: { message: 'No such campaign.' } }),
      ),
    );
    fixture.componentRef.setInput('sessionId', 'session-3');
    await settle();

    expect(root.querySelector('[role=alert]')?.textContent).toBe('No such campaign.');
  });

  it('says so when the images cannot be loaded', async () => {
    const { fixture, root, adminSessionImages, settle } = await render();
    adminSessionImages.mockReturnValue(throwError(() => new Error('offline')));
    fixture.componentRef.setInput('sessionId', 'session-3');
    await settle();

    expect(root.querySelector('[role=alert]')?.textContent).toBe('Could not load the images.');
    expect(root.querySelector('details')).toBeNull();
  });

  it('shows the images of the campaign shown last, when an earlier one answers later', async () => {
    const { fixture, root, adminSessionImages, settle, summaries } = await render('first');
    const slow = new Subject<ImageInfo[]>();
    adminSessionImages.mockImplementation((sessionId: string) =>
      sessionId === 'third' ? slow : of(images),
    );

    fixture.componentRef.setInput('sessionId', 'third');
    fixture.detectChanges();
    fixture.componentRef.setInput('sessionId', 'second');
    await settle();
    slow.next([image('from-third', 'Dragon', 'OBJECT')]);
    slow.complete();
    await settle();

    expect(summaries()).toEqual([
      'Backgrounds (1)',
      'Tokens (1)',
      'Objects (0)',
      'Floors (0)',
      'Handouts (0)',
    ]);
    expect(root.textContent).not.toContain('Loading images...');
  });

  it('imports token images from a ZIP file into their folders, and tells how many', async () => {
    const { root, importImages, countChanged, settle, summaries } = await render();

    chooseFile(root, 'monsters.zip');
    await settle();

    expect(importImages).toHaveBeenCalledWith('session-2', expect.any(File));
    expect(countChanged).toHaveBeenCalledWith('session-2', 1);
    expect(summaries()).toEqual([
      'Backgrounds (1)',
      'Tokens (2)',
      'Monsters (1)',
      'Objects (0)',
      'Floors (0)',
      'Handouts (0)',
    ]);
    expect(root.querySelector('.group-actions [role=status]')?.textContent).toBe(
      'Imported 1 token image; skipped 1 file that is not an image.',
    );
  });

  it('tells how many were imported also when the images were hidden before the import ended', async () => {
    const { fixture, root, importImages, countChanged, settle } = await render();
    const slow = new Subject<ImageImportResult>();
    importImages.mockReturnValue(slow);

    chooseFile(root, 'monsters.zip');
    await settle();
    fixture.destroy();
    slow.next({ images: [image('img-3', 'Orc', 'TOKEN')], skipped: 0, existing: 0 });
    slow.complete();
    await Promise.resolve();

    expect(countChanged).toHaveBeenCalledWith('session-2', 1);
  });

  it('says why an import failed, and counts nothing', async () => {
    const { root, importImages, countChanged, settle } = await render();
    importImages.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 413 })));

    chooseFile(root, 'huge.zip');
    await settle();

    expect(countChanged).not.toHaveBeenCalled();
    expect(root.querySelector('.group-actions [role=alert]')?.textContent).toBe(
      'The file is too large to import; the limit is 100 MB.',
    );
  });

  it('says how many of the imported pictures the campaign had already', async () => {
    const { root, importImages, settle } = await render();
    importImages.mockReturnValue(
      of({ images: [image('img-3', 'Orc', 'TOKEN')], skipped: 0, existing: 2 }),
    );

    chooseFile(root, 'monsters.zip');
    await settle();

    expect(root.querySelector('.group-actions [role=status]')?.textContent).toBe(
      'Imported 1 token image; 2 were already there.',
    );
  });

  describe('sizes', () => {
    const sized = [
      image('img-1', 'Goblin', 'TOKEN', '', { size: 48 * 1024, dataId: 'bytes-1' }),
      image('img-2', 'Hobgoblin', 'TOKEN', '', { size: 48 * 1024, dataId: 'bytes-1' }),
      image('img-3', 'Statue', 'OBJECT', '', { size: 48 * 1024, dataId: 'bytes-1' }),
      image('img-4', 'Cave', 'BACKGROUND', '', { size: 1.5 * 1024 * 1024, dataId: 'bytes-2' }),
    ];

    it("shows each picture's size, and marks those whose file other pictures show as shared", async () => {
      const { row } = await render('session-2', sized);

      expect(row('Cave').querySelector('.size')?.textContent).toBe('1.5 MB');
      expect(row('Cave').querySelector('.shared')?.textContent?.trim()).toBe('');
      expect(row('Cave').querySelector('.shared')?.getAttribute('title')).toBeNull();
      expect(row('Goblin').querySelector('.size')?.textContent).toBe('48 KB');
      expect(row('Goblin').querySelector('.shared')?.textContent?.trim()).toBe('shared');
      expect(row('Statue').querySelector('.shared')?.getAttribute('title')).toBe(
        'Its file is stored once, for this picture and 2 others',
      );
    });

    it('shows no size for a picture whose size it was not told', async () => {
      const { row } = await render();

      expect(row('Goblin').querySelector('.size')?.textContent).toBe('');
      expect(row('Goblin').querySelector('.shared')?.textContent?.trim()).toBe('');
    });
  });

  describe('deleting', () => {
    const builtin = image('img-9', 'Planks', 'FLOOR', '', { builtin: 'planks@1' });

    it('deletes a picture once asked, and counts it gone', async () => {
      const { root, deleteImage, countChanged, settle, row } = await render();
      const confirm = TestBed.inject(ConfirmService);

      (row('Goblin').querySelector('button.trash') as HTMLButtonElement).click();
      await settle();
      expect(confirm.question()?.message).toBe('Goblin will be deleted. This cannot be undone.');
      confirm.answer(true);
      await settle();

      expect(deleteImage).toHaveBeenCalledWith('session-2', 'img-1');
      expect(countChanged).toHaveBeenCalledWith('session-2', -1);
      expect(row('Goblin')).toBeUndefined();
      expect(root.querySelectorAll('ul.images li')).toHaveLength(1);
    });

    it('says the file stays when other pictures show it', async () => {
      const { settle, row } = await render('session-2', [
        image('img-1', 'Goblin', 'TOKEN', '', { size: 2, dataId: 'bytes-1' }),
        image('img-2', 'Hobgoblin', 'TOKEN', '', { size: 2, dataId: 'bytes-1' }),
      ]);
      const confirm = TestBed.inject(ConfirmService);

      (row('Goblin').querySelector('button.trash') as HTMLButtonElement).click();
      await settle();

      expect(confirm.question()?.message).toBe(
        'Goblin will be deleted. Its file stays, as other pictures show it.',
      );
    });

    it('deletes nothing when the question is cancelled', async () => {
      const { deleteImage, countChanged, settle, row } = await render();

      (row('Goblin').querySelector('button.trash') as HTMLButtonElement).click();
      await settle();
      TestBed.inject(ConfirmService).answer(false);
      await settle();

      expect(deleteImage).not.toHaveBeenCalled();
      expect(countChanged).not.toHaveBeenCalled();
      expect(row('Goblin')).toBeDefined();
    });

    it("shows the server's refusal beside the picture, which stays", async () => {
      const { deleteImage, countChanged, settle, row } = await render();
      deleteImage.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 409,
              error: { message: 'Used by 2 tokens: change or delete them first' },
            }),
        ),
      );

      (row('Goblin').querySelector('button.trash') as HTMLButtonElement).click();
      await settle();
      TestBed.inject(ConfirmService).answer(true);
      await settle();

      expect(row('Goblin').querySelector('[role=alert]')?.textContent).toBe(
        'Used by 2 tokens: change or delete them first',
      );
      expect(countChanged).not.toHaveBeenCalled();
    });

    it('offers no trashcan for a texture that comes with the app', async () => {
      const { row } = await render('session-2', [...images, builtin]);

      expect(row('Planks').querySelector('button.trash')).toBeNull();
      expect(row('Goblin').querySelector('button.trash')?.getAttribute('aria-label')).toBe(
        'Delete Goblin',
      );
    });
  });

  describe('merging duplicates', () => {
    const twice = [
      image('img-1', 'Goblin', 'TOKEN', '', { size: 2, dataId: 'bytes-1' }),
      image('img-2', 'Goblin', 'TOKEN', 'Monsters', { size: 2, dataId: 'bytes-1' }),
      image('img-3', 'Goblin', 'TOKEN', '', { size: 2, dataId: 'bytes-1' }),
      image('img-4', 'Cave', 'BACKGROUND', '', { size: 3, dataId: 'bytes-2' }),
    ];
    const mergeButton = (root: HTMLElement) =>
      root.querySelector('.merge button') as HTMLButtonElement;

    it('counts the duplicates, and offers nothing to merge when there are none', async () => {
      const { root } = await render();

      expect(mergeButton(root).textContent?.trim()).toBe('Merge duplicates (0)');
      expect(mergeButton(root).disabled).toBe(true);
    });

    it('merges them, counts them gone, and shows the pictures as they are now', async () => {
      const { root, adminSessionImages, mergeDuplicateImages, countChanged, settle } = await render(
        'session-2',
        twice,
      );
      mergeDuplicateImages.mockReturnValue(of({ merged: 2 }));
      adminSessionImages.mockReturnValue(of([twice[0], twice[3]]));

      expect(mergeButton(root).textContent?.trim()).toBe('Merge duplicates (2)');
      mergeButton(root).click();
      await settle();

      expect(mergeDuplicateImages).toHaveBeenCalledWith('session-2');
      expect(countChanged).toHaveBeenCalledWith('session-2', -2);
      expect(root.querySelectorAll('ul.images li')).toHaveLength(2);
      expect(root.querySelector('.merge [role=status]')?.textContent).toBe(
        'Merged 2 duplicate pictures.',
      );
      expect(mergeButton(root).textContent?.trim()).toBe('Merge duplicates (0)');
    });

    it('says why a merge failed', async () => {
      const { root, mergeDuplicateImages, countChanged, settle } = await render('session-2', twice);
      mergeDuplicateImages.mockReturnValue(throwError(() => new Error('offline')));

      mergeButton(root).click();
      await settle();

      expect(root.querySelector('.merge [role=alert]')?.textContent).toBe(
        'Could not merge the duplicates.',
      );
      expect(countChanged).not.toHaveBeenCalled();
    });
  });
});

describe('duplicates', () => {
  it('counts, of each set with the same file, name and type, all but one', () => {
    expect(
      duplicates([
        image('1', 'Goblin', 'TOKEN', '', { dataId: 'a' }),
        image('2', 'Goblin', 'TOKEN', 'Elsewhere', { dataId: 'a' }),
        image('3', 'Goblin', 'OBJECT', '', { dataId: 'a' }),
        image('4', 'Hobgoblin', 'TOKEN', '', { dataId: 'a' }),
        image('5', 'Goblin', 'TOKEN', '', { dataId: 'b' }),
        image('6', 'Goblin', 'TOKEN'),
        image('7', 'Goblin', 'TOKEN'),
      ]),
    ).toBe(1);
  });
});

describe('byFolder', () => {
  it('puts the images in no folder first, then the folders in alphabetical order', () => {
    const sorted = byFolder([
      image('1', 'Wolf', 'TOKEN', 'Beasts'),
      image('2', 'Goblin', 'TOKEN'),
      image('3', 'Bear', 'TOKEN', 'Beasts'),
      image('4', 'Bandit', 'TOKEN', 'Animals'),
    ]);

    expect(sorted.map((f) => [f.name, f.images.map((i) => i.name)])).toEqual([
      ['', ['Goblin']],
      ['Animals', ['Bandit']],
      ['Beasts', ['Wolf', 'Bear']],
    ]);
  });
});
