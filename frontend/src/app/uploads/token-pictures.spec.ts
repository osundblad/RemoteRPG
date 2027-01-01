import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { NoticeService } from '../ui/notices';
import type { shrinkPicture } from '../tokens/shrink-picture';
import { MAX_ORIGINAL_BYTES, PICTURE_SHRINKER, PictureUploads } from './picture-uploads.service';

const shrink = vi.fn<typeof shrinkPicture>();
const small = new File(['x'.repeat(2048)], 'orc.webp');
const original = new File(['x'.repeat(10_240)], 'orc.png');

function setup(tokenPictureSize?: number) {
  const uploadImage = vi.fn(async (file: File, _type: string) => `id of ${file.name}`);
  const me = signal<{ sessionId: string } | null>({ sessionId: 'mine' });
  TestBed.configureTestingModule({
    providers: [
      {
        provide: BoardStore,
        useValue: {
          me,
          board: signal({ settings: { tokenPictureSize } }),
          requireSessionId: () => me()!.sessionId,
          boardIsCurrent: () => true,
          viewAsPlayers: signal(false),
        },
      },
      { provide: CampaignImages, useValue: { uploadImage } },
      { provide: PICTURE_SHRINKER, useValue: shrink },
    ],
  });
  return {
    uploads: TestBed.inject(PictureUploads),
    notices: TestBed.inject(NoticeService),
    uploadImage,
    enter: (sessionId: string | null) => me.set(sessionId ? { sessionId } : null),
    useOriginal: vi.fn(() => true),
  };
}

describe('PictureUploads, for tokens', () => {
  beforeEach(() => {
    shrink.mockReset().mockResolvedValue(small);
  });

  it('uploads the smaller picture, saying so, and the original when asked', async () => {
    const { uploads, notices, uploadImage, useOriginal } = setup(512);
    expect(await uploads.upload(original, 'TOKEN', useOriginal)).toBe('id of orc.webp');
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
    await uploads.upload(original, 'TOKEN', useOriginal);
    uploadImage.mockRejectedValueOnce(new Error('away'));
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(notices.notices()[0]?.kind).toBe('error'));
    expect(useOriginal).not.toHaveBeenCalled();
  });

  it('does not offer an original that is too large', async () => {
    const { uploads, notices, useOriginal } = setup();
    await uploads.upload(
      new File([new Uint8Array(MAX_ORIGINAL_BYTES + 1)], 'a.png'),
      'TOKEN',
      useOriginal,
    );
    expect(notices.notices()[0].action).toBeNull();
  });

  it('uploads a picture that is fine as it is without a word, at the default size', async () => {
    shrink.mockResolvedValue(null);
    const { uploads, notices, uploadImage, useOriginal } = setup();
    expect(await uploads.upload(original, 'TOKEN', useOriginal)).toBe('id of orc.png');
    expect(shrink).toHaveBeenCalledWith(original, 256);
    expect(uploadImage).toHaveBeenCalledWith(original, 'TOKEN');
    expect(notices.notices()).toEqual([]);
  });

  it.each(['another', null])(
    'uploads the original to the campaign it was chosen in alone (now in %s)',
    async (now) => {
      const { uploads, notices, uploadImage, useOriginal, enter } = setup();
      await uploads.upload(original, 'TOKEN', useOriginal);
      enter(now);
      notices.act(notices.notices()[0].id);
      await vi.waitFor(() => expect(notices.notices()[0]?.kind).toBe('error'));
      expect(notices.notices()[0].text).toContain('no longer open');
      expect(uploadImage).toHaveBeenCalledTimes(1);
      expect(useOriginal).not.toHaveBeenCalled();
    },
  );

  it('uploads nothing when the campaign is left while the picture is made smaller', async () => {
    const { uploads, notices, uploadImage, useOriginal, enter } = setup();
    let made!: (file: File) => void;
    shrink.mockReturnValue(new Promise((resolve) => (made = resolve)));
    const uploading = uploads.upload(original, 'TOKEN', useOriginal);
    enter('another');
    made(small);
    await expect(uploading).rejects.toThrow('no longer open');
    expect(uploadImage).not.toHaveBeenCalled();
    expect(notices.notices()).toEqual([]);
  });

  it('gives no picture to use when the campaign is left while it is uploaded', async () => {
    const { uploads, uploadImage, useOriginal, enter } = setup();
    uploadImage.mockImplementationOnce(async () => {
      enter('another');
      return 'late';
    });
    await expect(uploads.upload(original, 'TOKEN', useOriginal)).rejects.toThrow('no longer open');
  });

  it('refuses the rest of many pictures once their campaign is left', async () => {
    const { uploads, uploadImage, enter } = setup();
    enter('another');
    await expect(uploads.uploadQuietly(original, 'mine')).rejects.toThrow('no longer open');
    expect(shrink).not.toHaveBeenCalled();
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it('tells nothing of one of many, but gives how large it was made', async () => {
    const { uploads, notices } = setup();
    expect(await uploads.uploadQuietly(original, 'mine')).toEqual({
      imageId: 'id of orc.webp',
      bytes: 2048,
    });
    expect(notices.notices()).toEqual([]);
  });
});
