import { HttpErrorResponse, HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { LibraryPart } from '../core/models';
import { NoticeService } from '../ui/notices';
import { UnsavedDrafts } from '../ui/unsaved-drafts';
import { LibraryExport } from './library-export';

const PARTS: LibraryPart[] = [
  { ids: ['a', 'b'], samples: [], size: 1000 },
  { ids: ['c'], samples: ['cow'], size: 500 },
];

function setup(parts: LibraryPart[] = PARTS) {
  const api = {
    libraryParts: vi.fn((): Observable<LibraryPart[]> => of(parts)),
    libraryPart: vi.fn((_part: LibraryPart): Observable<HttpEvent<Blob>> =>
      of(new HttpResponse({ body: new Blob(['zip']) })),
    ),
  };
  TestBed.configureTestingModule({ providers: [UnsavedDrafts, ...provideApi(api)] });
  const fixture = TestBed.createComponent(LibraryExport);
  const el: HTMLElement = fixture.nativeElement;
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await fixture.whenStable();
      await Promise.resolve();
    }
    fixture.detectChanges();
  };
  const click = async (text: string) => {
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!.click();
    await settle();
  };
  const text = () => el.textContent!.replace(/\s+/g, ' ').trim();
  const notices = () => TestBed.inject(NoticeService).notices();
  return { api, fixture, el, settle, click, text, notices };
}

describe('LibraryExport', () => {
  const saved: string[] = [];

  beforeEach(() => {
    saved.length = 0;
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('leaves out the pictures deleted since it began, and a file with none left', async () => {
    const parts = [...PARTS, { ids: ['d'], samples: [], size: 5 }];
    const { api, settle, click, notices } = setup(parts);
    api.libraryPart.mockImplementation((part) =>
      part.ids.some((id) => ['b', 'd'].includes(id))
        ? throwError(() => new HttpErrorResponse({ status: 404, error: new Blob(['{}']) }))
        : of(new HttpResponse({ body: new Blob(['zip']) })),
    );
    await settle();
    await click('Download the whole library...');
    api.libraryParts.mockReturnValue(of([{ ids: ['a', 'c'], samples: ['cow'], size: 1 }]));
    await click('Download');
    await vi.waitFor(async () => {
      await settle();
      expect(notices().at(-1)?.text).toBe('Saved the library as 2 ZIP files.');
    });

    expect(api.libraryPart.mock.calls.map(([part]) => part.ids)).toEqual([
      ['a', 'b'],
      ['a'],
      ['c'],
      ['d'],
    ]);
    expect(saved).toHaveLength(2);
  });

  it('says so when all the pictures were deleted meanwhile', async () => {
    const { api, settle, click, notices } = setup([PARTS[0]]);
    api.libraryPart.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 404, error: new Blob(['{}']) })),
    );
    await settle();
    await click('Download the whole library...');
    api.libraryParts.mockReturnValue(of([]));
    await click('Download');

    await vi.waitFor(async () => {
      await settle();
      expect(notices().at(-1)?.text).toContain('nothing was left to download');
    });
    expect(saved).toEqual([]);
  });

  it('tells why when a file is refused though all its pictures are there', async () => {
    const { api, settle, click, text } = setup();
    api.libraryPart.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 404, error: new Blob(['{"message":"Gone."}']) }),
      ),
    );
    await settle();
    await click('Download the whole library...');
    await click('Download');
    await vi.waitFor(async () => {
      await settle();
      expect(text()).toContain('File 1 of 2 was not downloaded: Gone.');
    });
  });

  it('says what it will save, then saves one ZIP file after the other', async () => {
    const { api, settle, click, text, notices } = setup();
    await settle();

    await click('Download the whole library...');
    expect(text()).toContain('4 pictures with their names and labels, in 2 ZIP files');
    expect(text()).toContain('let your browser download several files if it asks');
    expect(api.libraryPart).not.toHaveBeenCalled();
    await click('Download');
    await settle();

    expect(api.libraryPart.mock.calls.map(([part]) => part)).toEqual(PARTS);
    expect(saved).toEqual([
      expect.stringMatching(/^library \d{4}-\d\d-\d\d 1 of 2\.zip$/),
      expect.stringMatching(/ 2 of 2\.zip$/),
    ]);
    expect(notices().at(-1)?.text).toBe('Saved the library as 2 ZIP files.');
  });

  it('says so when there is nothing to download, or the server does not tell', async () => {
    const { api, settle, click, text, notices } = setup([]);
    await settle();

    await click('Download the whole library...');
    expect(notices().at(-1)?.text).toBe('The library has no pictures to download yet.');

    api.libraryParts.mockReturnValue(throwError(() => new Error('down')));
    await click('Download the whole library...');
    expect(notices().at(-1)?.text).toBe('Could not read what the library holds.');
    expect(text()).toBe('Download the whole library...');
  });

  it('tries a file that failed again, with the reason, which comes as a file', async () => {
    const { api, settle, click, text } = setup();
    await settle();
    api.libraryPart.mockReturnValueOnce(of(new HttpResponse({ body: new Blob(['zip']) })));
    api.libraryPart.mockReturnValueOnce(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 404,
            error: new Blob(['{"message":"Image not found"}']),
          }),
      ),
    );

    await click('Download the whole library...');
    await click('Download');
    await vi.waitFor(async () => {
      await settle();
      expect(text()).toContain('File 2 of 2 was not downloaded: Image not found');
    });
    await click('Try again');
    await settle();

    expect(api.libraryPart.mock.calls.map(([part]) => part.ids[0])).toEqual(['a', 'c', 'c']);
    expect(saved).toHaveLength(2);
  });

  it('waits for the server to end the download before', async () => {
    const { api, settle, click } = setup([PARTS[0]]);
    await settle();
    api.libraryPart.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 429, error: new Blob(['{}']) })),
    );
    await click('Download the whole library...');

    await click('Download');
    expect(saved).toEqual([]);

    await vi.waitFor(() => expect(saved).toHaveLength(1), { timeout: 3000 });
    expect(saved[0]).toMatch(/^library \d{4}-\d\d-\d\d\.zip$/);
  });

  it('shows how much has come, stops when asked, and warns before the tab is closed', async () => {
    const { api, el, settle, click, text } = setup();
    await settle();
    api.libraryPart.mockReturnValue(
      new Observable((to) => to.next({ type: HttpEventType.DownloadProgress, loaded: 250 })),
    );
    const drafts = TestBed.inject(UnsavedDrafts);
    await click('Download the whole library...');
    await click('Download');

    expect(text()).toContain('Downloading file 1 of 2');
    expect(el.querySelector('progress')!.value).toBe(25);
    expect(drafts.any()).toBe(true);

    await click('Stop');
    expect(text()).toBe('Download the whole library...');
    expect(drafts.any()).toBe(false);
    expect(saved).toEqual([]);
  });

  it('says that it stopped when the page is left', async () => {
    const { api, fixture, settle, click, notices } = setup();
    await settle();
    api.libraryPart.mockReturnValue(NEVER);
    await click('Download the whole library...');
    await click('Download');

    fixture.destroy();

    expect(notices().at(-1)?.text).toBe('The download of the library stopped as you left it.');
  });
});
