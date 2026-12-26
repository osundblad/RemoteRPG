import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { setupHttp } from '../../testing/http';
import { LibraryApiService } from './library-api.service';

describe('LibraryApiService', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  const setup = () => setupHttp(LibraryApiService);

  it('searches the image library by trimmed name and every label, a page at a time', () => {
    const { api, http } = setup();

    api.libraryImages('  oak ', ['l1', 'l2'], 2).subscribe();
    api.libraryImages('   ', []).subscribe();

    const [named, all] = http.match((r) => r.url === '/api/library/images');
    expect(named.request.params.get('name')).toBe('oak');
    expect(named.request.params.getAll('label')).toEqual(['l1', 'l2']);
    expect(named.request.params.get('page')).toBe('2');
    expect(all.request.params.keys()).toEqual(['page']);
  });

  it('uploads a picture to the library with its labels', () => {
    const { api, http } = setup();
    const file = new File(['png'], 'oak.png');

    api.uploadLibraryImage(file, ['l1', 'l2']).subscribe();

    const body = http.expectOne('/api/library/images').request.body as FormData;
    expect(body.get('file')).toBe(file);
    expect(body.getAll('label')).toEqual(['l1,l2']);
    expect(body.has('name')).toBe(false);
  });

  it('uploads a picture to the library under the name it had in another', () => {
    const { api, http } = setup();

    api.uploadLibraryImage(new File(['png'], 'king_s guard.png'), [], "King's guard").subscribe();

    const body = http.expectOne('/api/library/images').request.body as FormData;
    expect(body.get('name')).toBe("King's guard");
    expect(body.has('label')).toBe(false);
  });

  it('plans the download of the whole library, and downloads one of its files', () => {
    const { api, http } = setup();

    api.libraryParts().subscribe();
    api.libraryPart({ ids: ['a', 'b'], samples: ['cow'], size: 10 }).subscribe();

    expect(http.expectOne('/api/library/parts').request.method).toBe('GET');
    const file = http.expectOne(api.libraryDownloadUrl(['a', 'b'], ['cow'])).request;
    expect(file.responseType).toBe('blob');
    expect(file.reportProgress).toBe(true);
  });

  it('lists the sample pictures, serves one, and copies one into a campaign', () => {
    const { api, http } = setup();

    api.samplePictures().subscribe();
    api.useSamplePicture('s1', 'dwarf-fighter', 'TOKEN').subscribe();

    http.expectOne('/api/library/samples');
    const copy = http.expectOne('/api/sessions/s1/images/from-sample');
    expect(copy.request.method).toBe('POST');
    expect(copy.request.body).toEqual({ key: 'dwarf-fighter', type: 'TOKEN' });
    expect(api.samplePictureUrl('river-crossing')).toBe('/api/library/samples/river-crossing');
  });

  it('searches for the pictures with no label, and the trash', () => {
    const { api, http } = setup();

    api.libraryImages('', [], 0, { unlabeled: true }).subscribe();
    api.libraryImages('', [], 0, { trash: true }).subscribe();

    const [unlabeled, trash] = http.match((r) => r.url === '/api/library/images');
    expect(unlabeled.request.params.get('unlabeled')).toBe('true');
    expect(unlabeled.request.params.has('trash')).toBe(false);
    expect(trash.request.params.get('trash')).toBe('true');
  });

  it('labels, trashes, restores and deletes several pictures at once, and downloads them', () => {
    const { api, http } = setup();

    api.changeLibraryLabels(['a', 'b'], ['wizard'], ['l1'], ['l2']).subscribe();
    api.trashLibraryImages(['a']).subscribe();
    api.restoreLibraryImages(['a']).subscribe();
    api.deleteLibraryImagesForGood(['b']).subscribe();

    expect(http.expectOne('/api/library/images/labels').request.body).toEqual({
      imageIds: ['a', 'b'],
      sampleKeys: ['wizard'],
      add: ['l1'],
      remove: ['l2'],
    });
    expect(http.expectOne('/api/library/images/trash').request.body).toEqual({ ids: ['a'] });
    expect(http.expectOne('/api/library/images/restore').request.body).toEqual({ ids: ['a'] });
    const deleted = http.expectOne('/api/library/images/delete');
    expect(deleted.request.method).toBe('POST');
    expect(deleted.request.body).toEqual({ ids: ['b'] });
    expect(api.libraryDownloadUrl(['a', 'b'], ['wizard'])).toBe(
      '/api/library/images/download?id=a&id=b&sample=wizard',
    );
  });
});
