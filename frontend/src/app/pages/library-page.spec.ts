import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiService } from '../core/api.service';
import { LibraryPage } from './library-page';

async function render(canEdit: boolean) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: ApiService,
        useValue: {
          libraryAccess: () => of({ canEdit }),
          libraryLabels: () => of([]),
          libraryImages: () => of({ images: [], more: false }),
          libraryImageUrl: () => '',
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(LibraryPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('LibraryPage', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('lets everyone browse', async () => {
    const el = await render(false);
    expect(el.querySelector('h1')?.textContent).toContain('Image library');
    // Says to press the button that the pickers show: Library.
    expect(el.textContent).toContain('press Library wherever you pick a picture');
    expect(el.querySelector('input[name="libraryName"]')).not.toBeNull();
    expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
  });

  it('gives an admin the tools for changing the library', async () => {
    const el = await render(true);
    expect(el.querySelector('input[name="libraryUpload"]')).not.toBeNull();
    expect(el.querySelector('button[aria-label="New label"]')).not.toBeNull();
  });
});
