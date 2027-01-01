import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import type { lightenPicture } from '../tokens/shrink-picture';
import { NoticeService } from '../ui/notices';
import {
  LARGE_MAP_BYTES,
  LEAVE_PLAYER_VIEW,
  PICTURE_CHANGED_SINCE,
  PICTURE_LIGHTENER,
  PictureUploads,
  UseOriginal,
} from './picture-uploads.service';

const lighten = vi.fn<typeof lightenPicture>();
const small = new File(['x'.repeat(2048)], 'cave.jpg');
const original = new File(['x'.repeat(10_240)], 'cave.png');

function setup() {
  const uploadImage = vi.fn(async (file: File, _type: string) => `id of ${file.name}`);
  const viewAsPlayers = signal(false);
  const me = signal<{ sessionId: string } | null>({ sessionId: 'mine' });
  TestBed.configureTestingModule({
    providers: [
      {
        provide: BoardStore,
        useValue: { me, viewAsPlayers, requireSessionId: () => me()!.sessionId },
      },
      { provide: CampaignImages, useValue: { uploadImage } },
      { provide: PICTURE_LIGHTENER, useValue: lighten },
    ],
  });
  return {
    uploads: TestBed.inject(PictureUploads),
    notices: TestBed.inject(NoticeService),
    uploadImage,
    me,
    viewAsPlayers,
    useOriginal: vi.fn<UseOriginal>(() => true),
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

  it('says so when the smaller picture is no longer where it was put', async () => {
    const { uploads, notices, useOriginal } = setup();
    useOriginal.mockReturnValue(false);
    await uploads.upload(original, 'OBJECT', useOriginal);
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(notices.notices()[0]?.text).toBe(PICTURE_CHANGED_SINCE));
  });

  it('puts no original in place in Player view, which does not show everything, but offers it again', async () => {
    const { uploads, notices, uploadImage, viewAsPlayers, useOriginal } = setup();
    await uploads.upload(original, 'OBJECT', useOriginal);
    viewAsPlayers.set(true);
    notices.act(notices.notices()[0].id);
    const [again] = notices.notices();
    expect(again).toMatchObject({ text: LEAVE_PLAYER_VIEW, action: { label: 'Use the original' } });
    expect(uploadImage).toHaveBeenCalledOnce();

    // Nor when that is chosen while the original is on its way.
    viewAsPlayers.set(false);
    uploadImage.mockImplementationOnce(async () => {
      viewAsPlayers.set(true);
      return 'original';
    });
    notices.act(again.id);
    await vi.waitFor(() =>
      expect(notices.notices()[0]?.text).toBe(
        'Could not upload the picture: leave Player view first',
      ),
    );
    expect(useOriginal).not.toHaveBeenCalled();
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
