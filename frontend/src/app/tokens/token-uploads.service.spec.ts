import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { NoticeService } from '../ui/notices';
import type { shrinkPicture } from './shrink-picture';
import { MAX_ORIGINAL_BYTES, PICTURE_SHRINKER, TokenUploads } from './token-uploads.service';

const shrink = vi.fn<typeof shrinkPicture>();
const small = new File(['x'.repeat(2048)], 'orc.webp');
const original = new File(['x'.repeat(10_240)], 'orc.png');

function setup(tokenPictureSize?: number) {
  const uploadImage = vi.fn(async (file: File, _type: string) => `id of ${file.name}`);
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardStore, useValue: { board: signal({ settings: { tokenPictureSize } }) } },
      { provide: CampaignImages, useValue: { uploadImage } },
      { provide: PICTURE_SHRINKER, useValue: shrink },
    ],
  });
  return {
    uploads: TestBed.inject(TokenUploads),
    notices: TestBed.inject(NoticeService),
    uploadImage,
    useOriginal: vi.fn(),
  };
}

describe('TokenUploads', () => {
  beforeEach(() => {
    shrink.mockReset().mockResolvedValue(small);
  });

  it('uploads the smaller picture, saying so, and the original when asked', async () => {
    const { uploads, notices, uploadImage, useOriginal } = setup(512);
    expect(await uploads.upload(original, useOriginal)).toBe('id of orc.webp');
    expect(shrink).toHaveBeenCalledWith(original, 512);
    expect(uploadImage.mock.calls).toEqual([[small, 'TOKEN']]);
    const [notice] = notices.notices();
    expect(notice.text).toBe('Picture made smaller: 10 KB to 2 KB.');
    expect(notice.action?.label).toBe('Use the original');

    notices.act(notice.id);
    await vi.waitFor(() =>
      expect(useOriginal).toHaveBeenCalledWith('id of orc.png', 'id of orc.webp'),
    );
    expect(uploadImage).toHaveBeenLastCalledWith(original, 'TOKEN');
  });

  it('says so when the original could not be uploaded', async () => {
    const { uploads, notices, uploadImage, useOriginal } = setup();
    await uploads.upload(original, useOriginal);
    uploadImage.mockRejectedValueOnce(new Error('away'));
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(notices.notices()[0]?.kind).toBe('error'));
    expect(useOriginal).not.toHaveBeenCalled();
  });

  it('does not offer an original that is too large', async () => {
    const { uploads, notices, useOriginal } = setup();
    await uploads.upload(new File([new Uint8Array(MAX_ORIGINAL_BYTES + 1)], 'a.png'), useOriginal);
    expect(notices.notices()[0].action).toBeNull();
  });

  it('uploads a picture that is fine as it is without a word, at the default size', async () => {
    shrink.mockResolvedValue(null);
    const { uploads, notices, uploadImage, useOriginal } = setup();
    expect(await uploads.upload(original, useOriginal)).toBe('id of orc.png');
    expect(shrink).toHaveBeenCalledWith(original, 256);
    expect(uploadImage).toHaveBeenCalledWith(original, 'TOKEN');
    expect(notices.notices()).toEqual([]);
  });

  it('tells nothing of one of many, but gives how large it was made', async () => {
    const { uploads, notices } = setup();
    expect(await uploads.uploadQuietly(original)).toEqual({
      imageId: 'id of orc.webp',
      bytes: 2048,
    });
    expect(notices.notices()).toEqual([]);
  });
});
