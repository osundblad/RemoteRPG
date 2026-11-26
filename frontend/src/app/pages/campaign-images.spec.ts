import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from '../core/api.service';
import { ImageImportResult, ImageInfo } from '../core/models';
import { chooseFile } from '../../testing/dom-helpers';
import { byFolder, CampaignImages } from './campaign-images';

const image = (id: string, name: string, type: ImageInfo['type'], folder = ''): ImageInfo => ({
  id,
  name,
  type,
  contentType: 'image/png',
  createdAt: '',
  folder,
});

const images: ImageInfo[] = [
  image('img-1', 'Goblin', 'TOKEN'),
  image('img-2', 'Cave', 'BACKGROUND'),
];

async function render(sessionId = 'session-2') {
  const adminSessionImages = vi.fn((_sessionId: string): Observable<ImageInfo[]> => of(images));
  const importImages = vi.fn((_sessionId: string, _file: File): Observable<ImageImportResult> =>
    of({ images: [image('img-3', 'Orc', 'TOKEN', 'Monsters')], skipped: 1 }),
  );
  TestBed.configureTestingModule({
    providers: [
      {
        provide: ApiService,
        useValue: {
          adminSessionImages,
          importImages,
          adminImageUrl: (sessionId: string, imageId: string) => `/img/${sessionId}/${imageId}`,
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(CampaignImages);
  fixture.componentRef.setInput('sessionId', sessionId);
  const imported = vi.fn();
  fixture.componentRef.setInput('imported', imported);
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  await settle();
  const root = fixture.nativeElement as HTMLElement;
  const summaries = () =>
    [...root.querySelectorAll('summary')].map((s) => s.textContent?.replace(/\s+/g, ' ').trim());
  return { fixture, root, adminSessionImages, importImages, imported, settle, summaries };
}

describe('CampaignImages', () => {
  it('loads the images of the campaign, grouped by type', async () => {
    const { adminSessionImages, summaries } = await render();

    expect(adminSessionImages).toHaveBeenCalledWith('session-2');
    expect(summaries()).toEqual(['Backgrounds (1)', 'Tokens (1)', 'Objects (0)', 'Floors (0)']);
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

    expect(summaries()).toEqual(['Backgrounds (1)', 'Tokens (1)', 'Objects (0)', 'Floors (0)']);
    expect(root.textContent).not.toContain('Loading images...');
  });

  it('imports token images from a ZIP file into their folders, and tells how many', async () => {
    const { root, importImages, imported, settle, summaries } = await render();

    chooseFile(root, 'monsters.zip');
    await settle();

    expect(importImages).toHaveBeenCalledWith('session-2', expect.any(File));
    expect(imported).toHaveBeenCalledWith('session-2', 1);
    expect(summaries()).toEqual([
      'Backgrounds (1)',
      'Tokens (2)',
      'Monsters (1)',
      'Objects (0)',
      'Floors (0)',
    ]);
    expect(root.querySelector('.group-actions [role=status]')?.textContent).toBe(
      'Imported 1 token image; skipped 1 file that is not an image.',
    );
  });

  it('tells how many were imported also when the images were hidden before the import ended', async () => {
    const { fixture, root, importImages, imported, settle } = await render();
    const slow = new Subject<ImageImportResult>();
    importImages.mockReturnValue(slow);

    chooseFile(root, 'monsters.zip');
    await settle();
    fixture.destroy();
    slow.next({ images: [image('img-3', 'Orc', 'TOKEN')], skipped: 0 });
    slow.complete();
    await Promise.resolve();

    expect(imported).toHaveBeenCalledWith('session-2', 1);
  });

  it('says why an import failed, and counts nothing', async () => {
    const { root, importImages, imported, settle } = await render();
    importImages.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 413 })));

    chooseFile(root, 'huge.zip');
    await settle();

    expect(imported).not.toHaveBeenCalled();
    expect(root.querySelector('.group-actions [role=alert]')?.textContent).toBe(
      'The file is too large to import; the limit is 100 MB.',
    );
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
