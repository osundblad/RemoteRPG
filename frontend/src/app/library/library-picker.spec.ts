import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import { LibraryImage } from '../core/models';
import { LibraryPicker } from './library-picker';

describe('LibraryPicker', () => {
  it('shows the library to choose from, and reports the choice or the cancel', async () => {
    const lion: LibraryImage = {
      id: 'a',
      name: 'Lion',
      contentType: 'image/png',
      width: 1,
      height: 1,
      labels: [],
      createdAt: '',
      trashedAt: null,
    };
    TestBed.configureTestingModule({
      providers: [
        ...provideApi({
          libraryLabels: () => of([]),
          libraryImages: () => of({ images: [lion], more: false }),
          libraryImageUrl: (id: string) => `/lib/${id}`,
        }),
      ],
    });
    const fixture = TestBed.createComponent(LibraryPicker);
    const picked = vi.fn();
    const canceled = vi.fn();
    fixture.componentInstance.picked.subscribe(picked);
    fixture.componentInstance.canceled.subscribe(canceled);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    (el.querySelector('button[aria-label="Choose Lion"]') as HTMLButtonElement).click();
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();

    expect(picked).toHaveBeenCalledWith(lion);
    expect(canceled).toHaveBeenCalled();
    expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
  });

  it('offers no sample pictures unless asked for, and reports the sample chosen', async () => {
    const wizard = {
      key: 'wizard',
      name: 'Wizard',
      type: 'TOKEN' as const,
      contentType: 'image/webp',
      width: 4,
      height: 4,
      labels: [],
    };
    TestBed.configureTestingModule({
      providers: [
        ...provideApi({
          libraryLabels: () => of([]),
          libraryImages: () => of({ images: [], more: false }),
          libraryImageUrl: (id: string) => `/lib/${id}`,
          samplePictures: () => of([wizard]),
          samplePictureUrl: (key: string) => `/samples/${key}`,
        }),
      ],
    });
    const fixture = TestBed.createComponent(LibraryPicker);
    const pickedSample = vi.fn();
    fixture.componentInstance.pickedSample.subscribe(pickedSample);
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('app-sample-pictures')).toBeNull();

    fixture.componentRef.setInput('samples', 'TOKEN');
    await settle();
    (el.querySelector('button[aria-label="Choose Wizard"]') as HTMLButtonElement).click();

    expect(pickedSample).toHaveBeenCalledWith(wizard);
  });
});
