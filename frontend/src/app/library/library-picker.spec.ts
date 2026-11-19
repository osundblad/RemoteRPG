import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from '../core/api.service';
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
    };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ApiService,
          useValue: {
            libraryLabels: () => of([]),
            libraryImages: () => of({ images: [lion], more: false }),
            libraryImageUrl: (id: string) => `/lib/${id}`,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(LibraryPicker);
    const picked = vi.fn();
    const cancelled = vi.fn();
    fixture.componentInstance.picked.subscribe(picked);
    fixture.componentInstance.cancelled.subscribe(cancelled);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    (el.querySelector('button[aria-label="Choose Lion"]') as HTMLButtonElement).click();
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();

    expect(picked).toHaveBeenCalledWith(lion);
    expect(cancelled).toHaveBeenCalled();
    expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
  });
});
