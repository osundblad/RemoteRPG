import { HttpClient, HttpEvent, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ImageType,
  LibraryImage,
  LibraryLabel,
  LibraryLabeled,
  LibraryPage,
  LibraryPart,
  LibraryUploaded,
  SamplePicture,
} from './models';
import { sizeQuery } from './api-urls';

/** The most pictures one download of several takes, as one ZIP archive (the server's limit). */
export const MAX_DOWNLOAD = 50;
/** The most labels the library has (the server's limit). */
export const MAX_LABELS = 500;
/** The most pictures one change of several takes (the server's limit). */
export const MAX_BATCH = 500;

/** What else a search of the library looks for, besides a name and labels. */
export interface LibrarySearchOptions {
  /** Only the pictures with no label (the labels are then not looked at). */
  readonly unlabeled?: boolean;
  /** The pictures in the trash instead of the library: admins only. */
  readonly trash?: boolean;
}

/** REST API of the image library shared by every campaign: its pictures and labels, and a campaign's copies of them. */
@Injectable({ providedIn: 'root' })
export class LibraryApiService {
  private readonly http = inject(HttpClient);

  /** Whether the caller may change the image library (an admin; without the sign-in gate any game master). */
  libraryAccess(): Observable<{ canEdit: boolean; canDownloadSeveral: boolean }> {
    return this.http.get<{ canEdit: boolean; canDownloadSeveral: boolean }>('/api/library');
  }

  /**
   * Library images whose name contains {@code name} and that carry every one of {@code labelIds}, newest first; or as
   * {@code options} asks, those with no label, or those in the trash (the last deleted first).
   */
  libraryImages(
    name: string,
    labelIds: readonly string[],
    page = 0,
    options: LibrarySearchOptions = {},
  ): Observable<LibraryPage> {
    let params = new HttpParams().set('page', page);
    if (name.trim()) {
      params = params.set('name', name.trim());
    }
    for (const id of labelIds) {
      params = params.append('label', id);
    }
    if (options.unlabeled) {
      params = params.set('unlabeled', true);
    }
    if (options.trash) {
      params = params.set('trash', true);
    }
    return this.http.get<LibraryPage>('/api/library/images', { params });
  }

  /** A library image's bytes, or with {@code size} a small copy for lists. */
  libraryImageUrl(imageId: string, size?: number): string {
    return `/api/library/images/${imageId}${sizeQuery(size)}`;
  }

  /** Several library images, and samples by their keys, as one ZIP archive to download (at most {@link MAX_DOWNLOAD}). */
  libraryDownloadUrl(imageIds: readonly string[], sampleKeys: readonly string[]): string {
    const ids = imageIds.map((id) => `id=${encodeURIComponent(id)}`);
    const samples = sampleKeys.map((key) => `sample=${encodeURIComponent(key)}`);
    return `/api/library/images/download?${[...ids, ...samples].join('&')}`;
  }

  /** The sample pictures that come with the app, by name, with the library's labels on them. */
  samplePictures(): Observable<SamplePicture[]> {
    return this.http.get<SamplePicture[]>('/api/library/samples');
  }

  /** A sample picture's bytes. */
  samplePictureUrl(key: string): string {
    return `/api/library/samples/${encodeURIComponent(key)}`;
  }

  libraryLabels(): Observable<LibraryLabel[]> {
    return this.http.get<LibraryLabel[]>('/api/library/labels');
  }

  /** The ZIP archives the whole library is downloaded as, one after the other. Admins only. */
  libraryParts(): Observable<LibraryPart[]> {
    return this.http.get<LibraryPart[]>('/api/library/parts');
  }

  /** One of those archives, as it comes. */
  libraryPart(part: LibraryPart): Observable<HttpEvent<Blob>> {
    return this.http.get(this.libraryDownloadUrl(part.ids, part.samples), {
      responseType: 'blob',
      observe: 'events',
      reportProgress: true,
    });
  }

  /**
   * Adds a picture to the library, named {@code name} or after its file, with the given labels; one the library has
   * already only gets the labels. Admins only.
   */
  uploadLibraryImage(
    file: File,
    labelIds: readonly string[],
    name?: string | null,
  ): Observable<LibraryUploaded> {
    const body = new FormData();
    body.append('file', file);
    if (name) {
      body.append('name', name);
    }
    if (labelIds.length) {
      // In one part: the server takes at most 50 parts in a request.
      body.append('label', labelIds.join(','));
    }
    return this.http.post<LibraryUploaded>('/api/library/images', body);
  }

  renameLibraryImage(imageId: string, name: string): Observable<LibraryImage> {
    return this.http.patch<LibraryImage>(`/api/library/images/${imageId}`, { name });
  }

  /**
   * Puts the labels {@code add} on every one of the pictures, and samples by their keys, and takes {@code remove} off
   * them, in one change; the pictures as they are now. Admins only.
   */
  changeLibraryLabels(
    imageIds: readonly string[],
    sampleKeys: readonly string[],
    add: readonly string[],
    remove: readonly string[],
  ): Observable<LibraryLabeled> {
    return this.http.post<LibraryLabeled>('/api/library/images/labels', {
      imageIds,
      sampleKeys,
      add,
      remove,
    });
  }

  /** Moves pictures to the trash, where they wait 7 days; how many went. Admins only. */
  trashLibraryImages(ids: readonly string[]): Observable<number> {
    return this.http.post<number>('/api/library/images/trash', { ids });
  }

  /** Puts pictures in the trash back in the library; the pictures as they are now. Admins only. */
  restoreLibraryImages(ids: readonly string[]): Observable<LibraryImage[]> {
    return this.http.post<LibraryImage[]>('/api/library/images/restore', { ids });
  }

  /** Deletes pictures in the trash for good; how many went. Admins only. */
  deleteLibraryImagesForGood(ids: readonly string[]): Observable<number> {
    return this.http.post<number>('/api/library/images/delete', { ids });
  }

  createLabel(name: string): Observable<LibraryLabel> {
    return this.http.post<LibraryLabel>('/api/library/labels', { name });
  }

  /** Deletes the labels no picture carries; answers how many went. Admins only. */
  deleteUnusedLabels(): Observable<number> {
    return this.http.delete<number>('/api/library/labels/unused');
  }

  renameLabel(labelId: string, name: string): Observable<LibraryLabel> {
    return this.http.patch<LibraryLabel>(`/api/library/labels/${labelId}`, { name });
  }

  deleteLabel(labelId: string): Observable<void> {
    return this.http.delete<void>(`/api/library/labels/${labelId}`);
  }

  /** The campaign's copy of a library image for this use, made the first time: the image id to use. */
  useLibraryImage(
    sessionId: string,
    libraryImageId: string,
    type: ImageType,
  ): Observable<{ imageId: string }> {
    return this.http.post<{ imageId: string }>(`/api/sessions/${sessionId}/images/from-library`, {
      libraryImageId,
      type,
    });
  }

  /** The campaign's copy of a sample picture for this use, made the first time: the image id to use. */
  useSamplePicture(
    sessionId: string,
    key: string,
    type: ImageType,
  ): Observable<{ imageId: string }> {
    return this.http.post<{ imageId: string }>(`/api/sessions/${sessionId}/images/from-sample`, {
      key,
      type,
    });
  }
}
