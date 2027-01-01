import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import type { lightenPicture } from '../tokens/shrink-picture';
import { NoticeService } from '../ui/notices';
import {
  LARGE_MAP_BYTES,
  BOARD_NOT_LOADED,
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
  const boardIsCurrent = signal(true);
  const me = signal<{ sessionId: string } | null>({ sessionId: 'mine' });
  TestBed.configureTestingModule({
    providers: [
      {
        provide: BoardStore,
        useValue: { me, viewAsPlayers, boardIsCurrent, requireSessionId: () => me()!.sessionId },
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
    boardIsCurrent,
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
    await uploads.upload(original, 'BACKGROUND', useOriginal, { large: LARGE_MAP_BYTES });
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

  it('puts no original on a board that is not the GM’s, or is not loaded, but offers it again', async () => {
    const { uploads, notices, uploadImage, viewAsPlayers, boardIsCurrent, useOriginal } = setup();
    const offered = (text: string) => ({ text, action: { label: 'Use the original' } });
    await uploads.upload(original, 'OBJECT', useOriginal);
    viewAsPlayers.set(true);
    boardIsCurrent.set(false);
    notices.act(notices.notices()[0].id);
    expect(notices.notices()).toMatchObject([offered(LEAVE_PLAYER_VIEW)]);
    // Player view is left, but the board is still the players'.
    viewAsPlayers.set(false);
    notices.act(notices.notices()[0].id);
    expect(notices.notices()).toMatchObject([offered(BOARD_NOT_LOADED)]);
    expect(uploadImage).toHaveBeenCalledOnce();

    // Nor when the connection is lost while the original is on its way.
    boardIsCurrent.set(true);
    uploadImage.mockImplementationOnce(async () => {
      boardIsCurrent.set(false);
      return 'original';
    });
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(notices.notices()).toMatchObject([offered(BOARD_NOT_LOADED)]));
    expect(useOriginal).not.toHaveBeenCalled();

    boardIsCurrent.set(true);
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(useOriginal).toHaveBeenCalledOnce());
  });

  it('puts an original that is not for the board in place whatever that shows', async () => {
    const { uploads, notices, viewAsPlayers, boardIsCurrent, useOriginal } = setup();
    viewAsPlayers.set(true);
    boardIsCurrent.set(false);
    await uploads.upload(original, 'BACKGROUND', useOriginal, { onBoard: false });
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(useOriginal).toHaveBeenCalledOnce());
  });

  it('uploads an original once, however often it is asked for before the board is there', async () => {
    const { uploads, notices, uploadImage, boardIsCurrent, useOriginal } = setup();
    await uploads.upload(original, 'OBJECT', useOriginal);
    uploadImage.mockImplementationOnce(async () => {
      boardIsCurrent.set(false);
      return 'the original';
    });
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(notices.notices()[0]?.text).toBe(BOARD_NOT_LOADED));
    boardIsCurrent.set(true);
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() =>
      expect(useOriginal).toHaveBeenCalledExactlyOnceWith('the original', 'id of cave.jpg'),
    );
    expect(uploadImage.mock.calls.filter(([file]) => file === original)).toHaveLength(1);
  });

  it.each(['made smaller', 'uploaded'])(
    'gives no picture for a thing another was chosen for while it was %s, and says so',
    async (when) => {
      const { uploads, notices, uploadImage, useOriginal } = setup();
      const choose = () => uploads.choose('handout a');
      if (when === 'uploaded') {
        uploadImage.mockImplementationOnce(async () => (choose(), 'late'));
      } else {
        lighten.mockImplementationOnce(async () => (choose(), small));
      }
      expect(
        await uploads.uploadFor(uploads.choose('handout a'), original, 'HANDOUT', useOriginal),
      ).toBeNull();
      expect(uploadImage).toHaveBeenCalledTimes(when === 'uploaded' ? 1 : 0);
      expect(notices.notices().map((n) => n.text)).toEqual([
        'cave.png was not used, as something else was chosen after it.',
      ]);
    },
  );

  it('takes a choice for another thing, or in another campaign, for none of this one', async () => {
    const { uploads, me } = setup();
    const isLatest = uploads.choose('map m1');
    uploads.choose('map m2');
    me.set({ sessionId: 'another' });
    uploads.choose('map m1');
    expect(isLatest()).toBe(true);
    me.set({ sessionId: 'mine' });
    uploads.choose('map m1');
    expect(isLatest()).toBe(false);
  });

  it('offers no original of a picture the board could not take', async () => {
    const { uploads, notices, boardIsCurrent, useOriginal } = setup();
    boardIsCurrent.set(false);
    await expect(
      uploads.uploadFor(uploads.choose('object o'), original, 'OBJECT', useOriginal),
    ).rejects.toThrow('Choose the picture again');
    expect(notices.notices()).toEqual([]);
    const elsewhere = { onBoard: false };
    expect(
      await uploads.uploadFor(
        uploads.choose('campaign'),
        original,
        'BACKGROUND',
        useOriginal,
        elsewhere,
      ),
    ).toBe('id of cave.jpg');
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
    const { uploads, notices, uploadImage, me, boardIsCurrent, useOriginal } = setup();
    lighten.mockImplementationOnce(async () => {
      me.set({ sessionId: 'another' });
      return small;
    });
    await expect(uploads.upload(original, 'FLOOR', useOriginal)).rejects.toThrow('no longer open');
    expect(uploadImage).not.toHaveBeenCalled();

    await uploads.upload(original, 'FLOOR', useOriginal);
    me.set(null);
    boardIsCurrent.set(false); // nor is there a board
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() =>
      expect(notices.notices()).toMatchObject([
        { kind: 'error', text: expect.stringContaining('no longer open'), action: null },
      ]),
    );
    expect(uploadImage).toHaveBeenCalledOnce();
    expect(useOriginal).not.toHaveBeenCalled();
  });
});
