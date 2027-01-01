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
  PicturePlace,
  PutPicture,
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

/** A thing with a picture, which is as it was last put. */
function placeFor(more: Partial<PicturePlace> = {}) {
  const shown = signal<string | null | undefined>(null);
  const put = vi.fn((imageId: string | null, _how: PutPicture): unknown => shown.set(imageId));
  const place: PicturePlace = { key: 'handout a', type: 'HANDOUT', now: shown, put, ...more };
  return { place, shown, puts: () => put.mock.calls.map(([imageId]) => imageId), put };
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

  it('gives a place its picture, and the original when asked while it still has it', async () => {
    const { uploads, notices, uploadImage } = setup();
    const { place, shown, puts } = placeFor();
    await uploads.uploadTo(place, original);
    expect(uploadImage.mock.calls).toEqual([[small, 'HANDOUT']]);
    expect(shown()).toBe('id of cave.jpg');
    const { id } = notices.notices()[0];
    notices.act(id);
    await vi.waitFor(() => expect(shown()).toBe('id of cave.png'));

    await uploads.uploadTo(place, original);
    shown.set('from another GM');
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(notices.notices()[0]?.text).toBe(PICTURE_CHANGED_SINCE));
    expect(puts()).toEqual(['id of cave.jpg', 'id of cave.png', 'id of cave.jpg']);
  });

  it.each(['made smaller', 'uploaded', 'put in place'])(
    'leaves what was chosen for the place while another was %s, and says so',
    async (when) => {
      const { uploads, notices, uploadImage } = setup();
      const { place, shown, put } = placeFor();
      const remove = () => uploads.set(place, null);
      if (when === 'made smaller') {
        lighten.mockImplementationOnce(async () => (remove(), small));
      } else if (when === 'uploaded') {
        uploadImage.mockImplementationOnce(async () => (remove(), 'late'));
      } else {
        // One that waits for something itself asks once more.
        put.mockImplementationOnce(async (_imageId, { isLatest }) => (remove(), isLatest()));
      }
      await uploads.uploadTo(place, original);
      expect(shown()).toBeNull();
      expect(uploadImage).toHaveBeenCalledTimes(when === 'made smaller' ? 0 : 1);
      expect(notices.notices()).toMatchObject([
        { text: 'cave.png was not used, as something else was chosen after it.', action: null },
      ]);
    },
  );

  it('leaves what was chosen while the original was uploaded, though that does not show yet', async () => {
    const { uploads, notices, uploadImage } = setup();
    const { place, puts } = placeFor();
    await uploads.uploadTo(place, original);
    uploadImage.mockImplementationOnce(async () => (uploads.choose(place.key), 'the original'));
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(notices.notices()[0]?.text).toBe(PICTURE_CHANGED_SINCE));
    expect(puts()).toEqual(['id of cave.jpg']);
  });

  it('puts an original in place without counting over one being uploaded', async () => {
    const { uploads, notices, uploadImage } = setup();
    const { place, shown, puts } = placeFor();
    await uploads.uploadTo(place, original);
    let uploaded!: (id: string) => void;
    lighten.mockResolvedValue(null);
    uploadImage.mockReturnValueOnce(new Promise((resolve) => (uploaded = resolve)));
    const next = uploads.uploadTo(place, new File(['x'], 'b.png'));
    await vi.waitFor(() => expect(uploadImage).toHaveBeenCalledTimes(2));
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(shown()).toBe('id of cave.png'));
    uploaded('b');
    await next;
    expect(puts()).toEqual(['id of cave.jpg', 'id of cave.png', 'b']);
  });

  it('puts nothing in a place that is gone, and says nothing', async () => {
    const { uploads, notices } = setup();
    const { place, shown, put } = placeFor();
    shown.set(undefined);
    await uploads.uploadTo(place, original);
    expect(put).not.toHaveBeenCalled();
    expect(notices.notices()).toEqual([]);
  });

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

  it.each([
    [false, 'the board was not loaded just then'],
    [true, 'Player view was on just then'],
  ])('sends nothing from a board that is not current (Player view: %s)', async (view, why) => {
    const { uploads, notices, boardIsCurrent, viewAsPlayers } = setup();
    boardIsCurrent.set(false);
    viewAsPlayers.set(view);
    const { place, put } = placeFor();
    await expect(uploads.uploadTo(place, original)).rejects.toThrow(why);
    expect(put).not.toHaveBeenCalled();
    expect(notices.notices()).toEqual([]);

    const elsewhere = placeFor({ onBoard: false });
    await uploads.uploadTo(elsewhere.place, original);
    expect(elsewhere.shown()).toBe('id of cave.jpg');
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
