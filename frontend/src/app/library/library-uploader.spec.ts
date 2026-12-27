import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { LibraryImage, LibraryLabel, LibraryUploaded, SamplePicture } from '../core/models';
import { LibraryUploader, uploadedText, UploadLabels, UploadResult } from './library-uploader';
import { PictureTooLarge, UploadPicture } from './upload-files';

const refusal = (status: number, message: string) =>
  throwError(() => new HttpErrorResponse({ status, error: { message } }));
const picture = (title: string, ...labels: string[]): UploadPicture => ({
  title,
  name: title,
  labels,
  open: () => Promise.resolve(new File(['x'], `${title}.png`)),
});
const added = (id: string): LibraryUploaded => ({
  added: true,
  image: { id } as LibraryImage,
  sample: null,
  labelsPut: [],
});

function setup(existing: LibraryLabel[] = []) {
  const api = {
    uploadLibraryImage: vi.fn((_file: File, _labels: readonly string[], name?: string | null) =>
      of(added(`id-${name}`)),
    ),
    createLabel: vi.fn((name: string) => of({ id: `l-${name}`, name, count: 0 })),
    libraryLabels: vi.fn(() => of(existing)),
    trashLibraryImages: vi.fn((ids: readonly string[]) => of(ids.length)),
    changeLibraryLabels: vi.fn(() => of({ images: [], samples: [] })),
  };
  TestBed.configureTestingModule({ providers: [LibraryUploader, ...provideApi(api)] });
  const labels = (...ticked: string[]): UploadLabels => ({
    forAll: [],
    ticked: new Set(ticked),
    existing,
  });
  const sent = () => api.uploadLibraryImage.mock.calls.map(([, ids, name]) => [name, ids]);
  return { api, uploader: TestBed.inject(LibraryUploader), labels, sent };
}

describe('LibraryUploader', () => {
  afterEach(() => vi.restoreAllMocks());

  it('puts the labels for all and the ticked ones on, creating a new one once', async () => {
    const { api, uploader, labels, sent } = setup([{ id: 'l1', name: 'Lion', count: 1 }]);

    const done = await uploader.start(
      [picture('a', 'lion', 'cave', 'unticked'), picture('b', 'cave'), picture('c')],
      { ...labels('lion', 'cave'), forAll: ['l9'] },
    );

    expect(sent()).toEqual([
      ['a', ['l9', 'l1', 'l-cave']],
      ['b', ['l9', 'l-cave']],
      ['c', ['l9']],
    ]);
    expect(api.createLabel.mock.calls).toEqual([['cave']]);
    expect(done).toEqual({ added: ['id-a', 'id-b', 'id-c'], known: [], problems: [] });
    expect(uploader.run()).toBeNull();
  });

  it('finds a label somebody else made meanwhile, and goes on without one that is refused', async () => {
    const { api, uploader, labels, sent } = setup();
    api.createLabel.mockImplementation(() => refusal(409, 'No'));
    api.libraryLabels.mockReturnValue(of([{ id: 'theirs', name: 'Cave', count: 0 }]));

    const done = await uploader.start([picture('a', 'cave', 'odd')], labels('cave', 'odd'));

    expect(sent()).toEqual([['a', ['theirs']]]);
    expect(done.problems).toEqual(['The label odd was not created: No.']);
  });

  it('does not send a picture that is too large, nor create its labels, and says why', async () => {
    const { api, uploader, labels, sent } = setup();
    const large = {
      ...picture('a', 'cave'),
      open: () => Promise.reject(new PictureTooLarge(20 * 1024 * 1024)),
    };

    await uploader.start([large, picture('b')], labels('cave'));

    expect(sent().map(([name]) => name)).toEqual(['b']);
    expect(api.createLabel).not.toHaveBeenCalled();
    expect(uploader.run()!.failed.map((f) => f.reason)).toEqual([
      'Library images may be up to 20 MB.',
    ]);
  });

  it('goes on past pictures that fail, and tries only those again', async () => {
    const { api, uploader, labels, sent } = setup();
    api.uploadLibraryImage.mockReturnValueOnce(refusal(400, 'Too large'));

    const first = await uploader.start([picture('a'), picture('b')], labels());

    expect(first.added).toEqual(['id-b']);
    expect(uploader.run()).toMatchObject({
      uploading: false,
      total: 2,
      uploaded: 1,
      left: [],
      stoppedBy: null,
    });
    expect(uploader.run()!.failed.map((f) => [f.picture.title, f.reason])).toEqual([
      ['a', 'Too large'],
    ]);

    const second = await uploader.goOn();

    expect(second.added).toEqual(['id-a']);
    expect(sent().map(([name]) => name)).toEqual(['a', 'b', 'a']);
    expect(uploader.run()).toBeNull();
  });

  it.each([0, 401, 403, 429, 503])(
    'stops at an answer of %i, which every other picture would get too, and goes on from there',
    async (status) => {
      const { api, uploader, labels, sent } = setup();
      api.uploadLibraryImage
        .mockReturnValueOnce(of(added('first')))
        .mockReturnValueOnce(refusal(status, 'Not now'));

      await uploader.start([picture('a'), picture('b'), picture('c')], labels());

      expect(api.uploadLibraryImage).toHaveBeenCalledTimes(2);
      expect(uploader.run()).toMatchObject({ uploading: false, uploaded: 1, failed: [] });
      expect(uploader.run()!.left.map((p) => p.title)).toEqual(['b', 'c']);
      expect(uploader.run()!.stoppedBy).toBe(
        {
          0: 'The server could not be reached. It is not certain whether b was uploaded: Continue finds out.',
          503: 'Not now. It is not certain whether b was uploaded: Continue finds out.',
        }[status] ?? 'Not now',
      );

      await uploader.goOn();
      expect(sent().map(([name]) => name)).toEqual(['a', 'b', 'b', 'c']);
      expect(uploader.run()).toBeNull();
    },
  );

  it('counts a picture as uploaded when it was, though the answer was lost, and undoes it', async () => {
    const { api, uploader, labels } = setup();
    const known = (id: string, addedMsAgo: number): LibraryUploaded => ({
      ...added(id),
      added: false,
      addedMsAgo,
    });
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    api.uploadLibraryImage.mockReturnValueOnce(refusal(0, ''));
    await uploader.start([picture('a'), picture('b')], labels());

    // Again without an answer: it is from the first time it was sent that it may be there.
    clock.mockReturnValue(5_000);
    api.uploadLibraryImage.mockReturnValueOnce(refusal(502, ''));
    await uploader.goOn();
    clock.mockReturnValue(9_000);
    api.uploadLibraryImage
      .mockReturnValueOnce(of(known('mine', 7_900)))
      .mockReturnValueOnce(of(known('before', 10)));
    const done = await uploader.goOn();

    expect(done.added).toEqual(['mine']);
    // This one was answered for the first time: it was there.
    expect(done.known.map((k) => k.imageId)).toEqual(['before']);
  });

  it('counts a picture the library had before the answer was lost as known', async () => {
    const { api, uploader, labels } = setup();
    vi.spyOn(performance, 'now').mockReturnValueOnce(1_000).mockReturnValue(2_000);
    api.uploadLibraryImage.mockReturnValueOnce(refusal(0, ''));
    await uploader.start([picture('a')], labels());
    api.uploadLibraryImage.mockReturnValueOnce(
      of({ ...added('old'), added: false, addedMsAgo: 60_000 }),
    );

    expect(await uploader.goOn()).toMatchObject({ added: [], known: [{ imageId: 'old' }] });
  });

  it('goes on without a label for all that was deleted, and creates a ticked one again', async () => {
    const { api, uploader, labels, sent } = setup();
    api.uploadLibraryImage.mockReturnValueOnce(refusal(400, 'No'));
    await uploader.start([picture('a', 'cave')], { ...labels('cave'), forAll: ['gone', 'kept'] });
    api.libraryLabels.mockReturnValue(of([{ id: 'kept', name: 'Kept', count: 0 }]));
    api.createLabel.mockReturnValueOnce(of({ id: 'anew', name: 'cave', count: 0 }));

    await uploader.goOn();

    expect(sent()[1]).toEqual(['a', ['kept', 'anew']]);
  });

  it('goes on with the labels it knows when they cannot be read again', async () => {
    const { api, uploader, labels, sent } = setup();
    api.uploadLibraryImage.mockReturnValueOnce(refusal(400, 'No'));
    await uploader.start([picture('a', 'cave')], { ...labels('cave'), forAll: ['all'] });
    api.libraryLabels.mockReturnValue(refusal(500, ''));

    await uploader.goOn();

    expect(sent()[1]).toEqual(['a', ['all', 'l-cave']]);
    expect(api.createLabel).toHaveBeenCalledTimes(1);
  });

  it('stops, when asked, after the picture under way', async () => {
    const { api, uploader, labels } = setup();
    const sending = new Subject<LibraryUploaded>();
    api.uploadLibraryImage.mockReturnValueOnce(sending);
    const going = uploader.start([picture('a'), picture('b')], labels());
    await vi.waitFor(() => expect(api.uploadLibraryImage).toHaveBeenCalled());

    uploader.forget();
    expect(uploader.run(), 'not while under way').toMatchObject({ uploading: true, uploaded: 0 });
    uploader.stop();
    sending.next(added('id-a'));
    sending.complete();

    expect((await going).added).toEqual(['id-a']);
    expect(uploader.run()).toMatchObject({ uploading: false, uploaded: 1, stoppedBy: null });
    uploader.forget();
    expect(uploader.run()).toBeNull();
  });

  it('stops when its page is left', async () => {
    const { api, uploader, labels } = setup();
    const sending = new Subject<LibraryUploaded>();
    api.uploadLibraryImage.mockReturnValueOnce(sending);
    const going = uploader.start([picture('a'), picture('b')], labels());
    await vi.waitFor(() => expect(api.uploadLibraryImage).toHaveBeenCalled());

    TestBed.resetTestingModule();
    sending.next(added('id-a'));
    sending.complete();

    await going;
    expect(api.uploadLibraryImage).toHaveBeenCalledTimes(1);
  });

  it('undoes an upload: new pictures to the trash, labels off those there before', async () => {
    const { api, uploader } = setup();
    const ids = Array.from({ length: 501 }, (_, i) => `${i}`);

    await uploader.undo({
      added: ids,
      known: [
        { imageId: 'x', sampleKey: null, labels: ['l1', 'l2'] },
        { imageId: null, sampleKey: 'cow', labels: ['l1'] },
        { imageId: 'y', sampleKey: null, labels: [] },
      ],
      problems: [],
    });

    expect(api.trashLibraryImages.mock.calls.map(([some]) => some.length)).toEqual([500, 1]);
    expect(api.changeLibraryLabels.mock.calls).toEqual([
      [['x'], ['cow'], [], ['l1']],
      [['x'], [], [], ['l2']],
    ]);
  });

  it('undoes the rest when some of the pictures are gone already', async () => {
    const { api, uploader } = setup();
    const gone = (ids: readonly string[]) => ids.some((id) => ['b', 'y'].includes(id));
    const trashed: string[] = [];
    const unlabeled: string[] = [];
    api.trashLibraryImages.mockImplementation((ids) => {
      if (gone(ids)) {
        return refusal(404, 'Image not found');
      }
      trashed.push(...ids);
      return of(ids.length);
    });
    api.changeLibraryLabels.mockImplementation(((ids: string[], samples: string[]) => {
      if (gone(ids)) {
        return refusal(404, 'Image not found');
      }
      unlabeled.push(...ids, ...samples);
      return of({ images: [], samples: [] });
    }) as never);
    const known = (imageId: string | null, sampleKey: string | null = null) => ({
      imageId,
      sampleKey,
      labels: ['l1'],
    });

    await uploader.undo({
      added: ['a', 'b', 'c'],
      known: [known('x'), known('y'), known(null, 'cow')],
      problems: [],
    });

    expect(trashed).toEqual(['a', 'c']);
    expect(unlabeled).toEqual(['x', 'cow']);
  });

  it('stops undoing at any other failure', async () => {
    const { api, uploader } = setup();
    api.trashLibraryImages.mockReturnValue(refusal(403, 'No'));

    await expect(
      uploader.undo({ added: ['a', 'b'], known: [], problems: [] }),
    ).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(api.trashLibraryImages).toHaveBeenCalledTimes(1);
  });

  it('leaves the labels of a new picture that came twice, which is in the trash', async () => {
    const { api, uploader } = setup();

    await uploader.undo({
      added: ['new'],
      known: [
        { imageId: 'new', sampleKey: null, labels: ['l1'] },
        { imageId: 'old', sampleKey: null, labels: ['l1'] },
      ],
      problems: [],
    });

    expect(api.trashLibraryImages.mock.calls).toEqual([[['new']]]);
    expect(api.changeLibraryLabels.mock.calls).toEqual([[['old'], [], [], ['l1']]]);
  });

  it('counts a picture the library has as known, with the labels put on it', async () => {
    const { api, uploader, labels } = setup();
    api.uploadLibraryImage.mockReturnValueOnce(
      of({
        added: false,
        image: null,
        sample: { key: 'cow' } as SamplePicture,
        labelsPut: ['l1'],
      }),
    );

    const done = await uploader.start([picture('a')], labels());

    expect(done.known).toEqual([{ imageId: null, sampleKey: 'cow', labels: ['l1'] }]);
  });
});

describe('uploadedText', () => {
  const result = (count: number, known: string[][], problems: string[] = []): UploadResult => ({
    added: Array.from({ length: count }, (_, i) => `${i}`),
    known: known.map((labels) => ({ imageId: 'x', sampleKey: null, labels })),
    problems,
  });

  it.each([
    [result(1, []), 'Uploaded 1 picture.'],
    [
      result(8, [['l'], []]),
      'Uploaded 8 pictures. 2 were already in the library; their labels were added.',
    ],
    [result(0, [[]]), '1 picture was already in the library.'],
    [result(0, [['l']]), '1 picture was already in the library; its labels were added.'],
    [result(1, [], ['No label.']), 'Uploaded 1 picture. No label.'],
    [result(0, []), ''],
  ])('says what was done', (done, text) => {
    expect(uploadedText(done)).toBe(text);
  });
});
