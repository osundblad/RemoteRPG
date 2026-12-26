import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { LibraryImage, SamplePicture } from '../models';
import { CampaignImages } from './campaign-images';

describe('CampaignImages', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('lists the campaign’s pictures of each kind', async () => {
    const sessionImages = vi.fn((_s: string, type: string) => of([{ id: type }]));
    await boardSession({ api: { sessionImages } });
    const images = TestBed.inject(CampaignImages);

    expect(await images.listBackgroundImages()).toEqual([{ id: 'BACKGROUND' }]);
    expect(await images.listTokenImages()).toEqual([{ id: 'TOKEN' }]);
    expect(await images.listObjectImages()).toEqual([{ id: 'OBJECT' }]);
    expect(await images.listFloorImages()).toEqual([{ id: 'FLOOR' }]);
    expect(sessionImages.mock.calls.map((c) => c[0])).toEqual(['s1', 's1', 's1', 's1']);
  });

  it('describes a library picture used in the campaign as the campaign picture it now is', async () => {
    vi.setSystemTime(new Date('2026-11-21T08:00:00Z'));
    const useLibraryImage = vi.fn(() => of({ imageId: 'img-9' }));
    await boardSession({ api: { useLibraryImage } });
    const image = { id: 'lib-1', name: 'Oak', contentType: 'image/webp' } as LibraryImage;

    const used = await TestBed.inject(CampaignImages).useLibraryImage(image, 'OBJECT');

    expect(useLibraryImage).toHaveBeenCalledWith('s1', 'lib-1', 'OBJECT');
    expect(used).toEqual({
      id: 'img-9',
      name: 'Oak',
      folder: 'Library',
      type: 'OBJECT',
      contentType: 'image/webp',
      createdAt: '2026-11-21T08:00:00.000Z',
    });
  });

  it('describes a sample picture used in the campaign as the campaign picture it now is', async () => {
    vi.setSystemTime(new Date('2026-12-20T08:00:00Z'));
    const useSamplePicture = vi.fn(() => of({ imageId: 'img-8' }));
    await boardSession({ api: { useSamplePicture } });
    const sample: SamplePicture = {
      key: 'river-crossing',
      name: 'River crossing',
      type: 'BACKGROUND',
      contentType: 'image/webp',
      width: 1536,
      height: 1024,
      labels: [],
    };

    const used = await TestBed.inject(CampaignImages).useSamplePicture(sample, 'BACKGROUND');

    expect(useSamplePicture).toHaveBeenCalledWith('s1', 'river-crossing', 'BACKGROUND');
    expect(used).toEqual({
      id: 'img-8',
      name: 'River crossing',
      folder: 'Samples',
      type: 'BACKGROUND',
      contentType: 'image/webp',
      createdAt: '2026-12-20T08:00:00.000Z',
    });
  });

  it('uploads a floor texture that comes with the app', async () => {
    const uploadFloorTexture = vi.fn(() => of({ imageId: 'img-7' }));
    await boardSession({ api: { uploadFloorTexture } });
    const file = new File(['x'], 'Wooden planks.webp');
    expect(await TestBed.inject(CampaignImages).uploadFloorTexture(file, 'planks@1')).toBe('img-7');
    expect(uploadFloorTexture).toHaveBeenCalledWith('s1', file, 'planks@1');
  });

  it('uploads a picture, as a token’s unless told otherwise', async () => {
    const uploadImage = vi.fn(() => of({ imageId: 'img-3' }));
    await boardSession({ api: { uploadImage } });
    const images = TestBed.inject(CampaignImages);
    const file = new File(['png'], 'orc.png');

    expect(await images.uploadImage(file)).toBe('img-3');
    await images.uploadImage(file, 'OBJECT');

    expect(uploadImage.mock.calls).toEqual([
      ['s1', file, 'TOKEN'],
      ['s1', file, 'OBJECT'],
    ]);
  });
});
