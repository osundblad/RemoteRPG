import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubPictureSizes } from '../../testing/picture-sizes';
import { ImageSelector } from '../board/image-selector';
import { CampaignImages } from '../core/commands/campaign-images';
import { TravelCommands } from '../core/commands/travel-commands';
import {
  LARGE_MAP_BYTES,
  PictureUploads,
  UploadOptions,
  UseOriginal,
} from '../uploads/picture-uploads.service';
import { By } from '@angular/platform-browser';
import { NewTravelMapDialog } from './new-travel-map-dialog';

describe('NewTravelMapDialog', () => {
  function create() {
    const uploadImage = vi.fn(
      async (_file: File, _type: string, _useOriginal: UseOriginal, _options?: UploadOptions) =>
        'up-1',
    );
    const swapPicture = vi.fn(() => true);
    TestBed.configureTestingModule({
      providers: [
        { provide: CampaignImages, useValue: {} },
        { provide: PictureUploads, useValue: { upload: uploadImage } },
        { provide: TravelCommands, useValue: { swapPicture } },
      ],
    });
    const fixture = TestBed.createComponent(NewTravelMapDialog);
    const confirmed = vi.fn();
    fixture.componentInstance.confirmed.subscribe(confirmed);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const type = (name: string, value: string) => {
      const input = root.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const make = () => root.querySelector<HTMLButtonElement>('button.primary')!;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { fixture, root, confirmed, type, make, uploadImage, swapPicture, settle };
  }

  it('asks for a map of 30 by 20 flat hexes of plain unless told otherwise', () => {
    const { confirmed, make } = create();
    make().click();
    expect(confirmed).toHaveBeenCalledWith({
      name: '',
      travel: { columns: 30, rows: 20, shape: 'HEX_FLAT', terrain: 'PLAIN' },
    });
  });

  it('gives what was chosen', () => {
    const { root, confirmed, type, make } = create();
    type('travelMapName', ' The north ');
    type('columns', '100');
    type('rows', '5');
    root.querySelector<HTMLInputElement>('input[aria-label="Pointy top"]')!.click();
    root.querySelector<HTMLInputElement>('input[aria-label="Sea"]')!.click();
    make().click();
    expect(confirmed).toHaveBeenCalledWith({
      name: 'The north',
      travel: { columns: 100, rows: 5, shape: 'HEX_POINTY', terrain: 'SEA' },
    });
  });

  it.each(['4', '101', '7.5', ''])('makes no map of %s hexes across', (columns) => {
    const { type, make } = create();
    type('columns', columns);
    expect(make().disabled).toBe(true);
  });

  describe('with a picture to paint over', () => {
    beforeEach(() => {
      vi.stubGlobal(
        'URL',
        Object.assign(URL, { createObjectURL: () => 'blob:land', revokeObjectURL: vi.fn() }),
      );
      stubPictureSizes((what) => {
        if (what.startsWith('broken')) {
          throw new Error('not a picture');
        }
        return what.startsWith('wide')
          ? { width: 9000, height: 300 }
          : { width: 1000, height: 1000 };
      });
    });
    afterEach(() => vi.unstubAllGlobals());

    async function withPicture(name = 'land.png') {
      const dialog = create();
      const selector = dialog.fixture.debugElement.query(By.directive(ImageSelector))
        .componentInstance as ImageSelector;
      selector.fileChosen.emit(new File([], name));
      await new Promise((resolve) => setTimeout(resolve));
      await dialog.settle();
      const rows = () => dialog.root.querySelector<HTMLInputElement>('input[name=rows]')!.value;
      return { ...dialog, selector, rows };
    }

    it('takes as many hexes down as its proportions give, until they are typed', async () => {
      const { type, rows, root } = await withPicture();
      const down = Number(rows());
      expect(down).toBeGreaterThan(20);
      type('columns', '15');
      expect(Number(rows())).toBeLessThan(down);
      type('rows', '9');
      type('columns', '30');
      expect(rows()).toBe('9');
      expect(root.querySelector('image')!.getAttribute('href')).toBe('blob:land');
      expect(root.querySelector('path.under')!.getAttribute('d')!.match(/Z/g)).toHaveLength(30 * 9);
    });

    it('says so when that is more or fewer than a map can have', async () => {
      const { root, type } = await withPicture('wide.png');
      expect(root.textContent).toContain('Take more across');
      type('rows', '6');
      expect(root.textContent).not.toContain('Take more across');
    });

    it('uploads it once the map is made, and gives where it lies', async () => {
      const { make, confirmed, uploadImage, swapPicture, settle } = await withPicture();
      expect(uploadImage).not.toHaveBeenCalled();
      make().click();
      make().click();
      await settle();
      expect(uploadImage).toHaveBeenCalledOnce();
      expect(confirmed).toHaveBeenCalledOnce();
      expect(confirmed.mock.lastCall![0].travel.picture).toMatchObject({ imageId: 'up-1' });
      // A map's picture may be larger than others; its original goes where it lies.
      const [, type, useOriginal, options] = uploadImage.mock.calls[0];
      expect([type, options]).toEqual(['BACKGROUND', { large: LARGE_MAP_BYTES }]);
      await useOriginal('original', 'up-1');
      expect(swapPicture).toHaveBeenCalledExactlyOnceWith('up-1', 'original');
    });

    it('stays open when it cannot be uploaded, or read', async () => {
      const { make, confirmed, uploadImage, settle, root, selector } = await withPicture();
      uploadImage.mockRejectedValueOnce(new Error('too large'));
      make().click();
      await settle();
      expect(confirmed).not.toHaveBeenCalled();
      expect(root.querySelector('[role=alert]')!.textContent).toContain('too large');
      selector.fileChosen.emit(new File([], 'broken.txt'));
      await new Promise((resolve) => setTimeout(resolve));
      await settle();
      expect(root.querySelector('[role=alert]')!.textContent).toContain('not a picture');
      selector.cleared.emit();
      await settle();
      expect(root.querySelector('svg image')).toBeNull();
      make().click();
      await settle();
      expect(confirmed.mock.lastCall![0].travel.picture).toBeUndefined();
    });
  });
});
