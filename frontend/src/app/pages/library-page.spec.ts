import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import { LIBRARY_TAB, tellLibraryTabs } from '../core/library-tab';
import { LibraryBrowser } from '../library/library-browser';
import { LibraryPage } from './library-page';

async function render(canEdit: boolean, canDownloadSeveral = false) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      ...provideApi({
        libraryAccess: () => of({ canEdit, canDownloadSeveral }),
        libraryLabels: () => of([]),
        libraryImages: () => of({ images: [], more: false }),
        libraryImageUrl: () => '',
      }),
    ],
  });
  const fixture = TestBed.createComponent(LibraryPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

describe('LibraryPage', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('lets everyone browse', async () => {
    const el = (await render(false)).nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Image library');
    // Says to press the button that the pickers show: Library.
    expect(el.textContent).toContain('press Library wherever you pick a picture');
    expect(el.querySelector('input[name="libraryName"]')).not.toBeNull();
    expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
  });

  it('links to the token maker, for tokens the library does not have', async () => {
    const el = (await render(false)).nativeElement as HTMLElement;
    const link = [...el.querySelectorAll('a')].find((a) => a.textContent === 'Token maker');
    expect(link?.getAttribute('href')).toBe('/tokens');
  });

  it('loads its pictures again when another tab has added some, until it is left', async () => {
    const fixture = await render(true);
    const browser = fixture.debugElement.query(By.directive(LibraryBrowser))
      .componentInstance as LibraryBrowser;
    const reload = vi.spyOn(browser, 'reload').mockResolvedValue();
    tellLibraryTabs();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());

    fixture.destroy();
    tellLibraryTabs();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each([
    [LIBRARY_TAB, ''],
    ['another', 'another'],
  ])('left in a tab named "%s", leaves it named "%s"', async (before, after) => {
    // The library's tab shows something else then, which the next link to the library must not take away.
    window.name = before;
    try {
      const fixture = await render(false);
      expect(window.name).toBe(before);
      fixture.destroy();
      expect(window.name).toBe(after);
    } finally {
      window.name = '';
    }
  });

  it('gives an admin the tools for changing the library', async () => {
    const el = (await render(true)).nativeElement as HTMLElement;
    expect(el.querySelector('input[name="libraryUpload"]')).not.toBeNull();
    expect(el.querySelector('button[aria-label="New label"]')).not.toBeNull();
  });

  it('lets an approved user download several pictures at once, as the server says', async () => {
    const browser = (fixture: Awaited<ReturnType<typeof render>>) =>
      fixture.debugElement.query(By.directive(LibraryBrowser)).componentInstance as LibraryBrowser;

    expect(browser(await render(false, true)).canDownloadSeveral()).toBe(true);
    TestBed.resetTestingModule();
    expect(browser(await render(false, false)).canDownloadSeveral()).toBe(false);
  });
});
