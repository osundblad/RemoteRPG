import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import type { lightenPicture } from '../tokens/shrink-picture';
import { NoticeService } from '../ui/notices';
import { LARGE_MAP_BYTES, PICTURE_LIGHTENER, PictureUploads } from './picture-uploads.service';

const lighten = vi.fn<typeof lightenPicture>();
const small = new File(['x'.repeat(2048)], 'cave.jpg');
const original = new File(['x'.repeat(10_240)], 'cave.png');

function setup() {
  const uploadImage = vi.fn(async (file: File, _type: string) => `id of ${file.name}`);
  const me = signal<{ sessionId: string } | null>({ sessionId: 'mine' });
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardStore, useValue: { me, requireSessionId: () => me()!.sessionId } },
      { provide: CampaignImages, useValue: { uploadImage } },
      { provide: PICTURE_LIGHTENER, useValue: lighten },
    ],
  });
  return {
    uploads: TestBed.inject(PictureUploads),
    notices: TestBed.inject(NoticeService),
    uploadImage,
    me,
    useOriginal: vi.fn(),
  };
}

describe('PictureUploads', () => {
  beforeEach(() => {
    lighten.mockReset().mockResolvedValue(small);
  });

  it('uploads the smaller file of a picture over 1 MB, saying so, and the original when asked', async () => {
    const { uploads, notices, uploadImage, useOriginal } = setup();
    expect(await uploads.upload(original, 'OBJECT', useOriginal)).toBe('id of cave.jpg');
    expect(lighten).toHaveBeenCalledWith(original, 1024 * 1024);
    expect(uploadImage.mock.calls).toEqual([[small, 'OBJECT']]);
    const [notice] = notices.notices();
    expect(notice.text).toBe('Picture made smaller: 10 KB to 2 KB.');
    expect(notice.action?.label).toBe('Use the original');

    notices.act(notice.id);
    await vi.waitFor(() =>
      expect(useOriginal).toHaveBeenCalledWith('id of cave.png', 'id of cave.jpg'),
    );
    expect(uploadImage).toHaveBeenLastCalledWith(original, 'OBJECT');
  });

  it('sends one that is fine as it is without a word; a map may be larger', async () => {
    lighten.mockResolvedValue(null);
    const { uploads, notices, uploadImage, useOriginal } = setup();
    await uploads.upload(original, 'BACKGROUND', useOriginal, LARGE_MAP_BYTES);
    expect(lighten).toHaveBeenCalledWith(original, 5 * 1024 * 1024);
    expect(uploadImage.mock.calls).toEqual([[original, 'BACKGROUND']]);
    expect(notices.notices()).toEqual([]);
  });

  it('says so when the original could not be put back', async () => {
    const { uploads, notices, useOriginal } = setup();
    useOriginal.mockRejectedValue(new Error('away'));
    await uploads.upload(original, 'HANDOUT', useOriginal);
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() =>
      expect(notices.notices()[0]).toMatchObject({
        kind: 'error',
        text: 'Could not upload the picture: away',
      }),
    );
  });

  it('uploads nothing once the campaign it was chosen in has been left', async () => {
    const { uploads, notices, uploadImage, me, useOriginal } = setup();
    lighten.mockImplementationOnce(async () => {
      me.set({ sessionId: 'another' });
      return small;
    });
    await expect(uploads.upload(original, 'FLOOR', useOriginal)).rejects.toThrow('no longer open');
    expect(uploadImage).not.toHaveBeenCalled();

    await uploads.upload(original, 'FLOOR', useOriginal);
    me.set(null);
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(notices.notices()[0]?.kind).toBe('error'));
    expect(uploadImage).toHaveBeenCalledOnce();
    expect(useOriginal).not.toHaveBeenCalled();
  });
});
