import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ImageType, LibraryImage, LibraryLabel, LibraryPage, SamplePicture } from './models';
import { sizeQuery } from './api-urls';

/** REST API of the image library shared by every campaign: its pictures and labels, and a campaign's copies of them. */
@Injectable({ providedIn: 'root' })
export class LibraryApiService {
  private readonly http = inject(HttpClient);

  /** Whether the caller may change the image library (an admin; without the sign-in gate any game master). */
  libraryAccess(): Observable<{ canEdit: boolean }> {
    return this.http.get<{ canEdit: boolean }>('/api/library');
  }

  /** Library images whose name contains {@code name} and that carry every one of {@code labelIds}, newest first. */
  libraryImages(name: string, labelIds: readonly string[], page = 0): Observable<LibraryPage> {
    let params = new HttpParams().set('page', page);
    if (name.trim()) {
      params = params.set('name', name.trim());
    }
    for (const id of labelIds) {
      params = params.append('label', id);
    }
    return this.http.get<LibraryPage>('/api/library/images', { params });
  }

  /** A library image's bytes, or with {@code size} a small copy for lists. */
  libraryImageUrl(imageId: string, size?: number): string {
    return `/api/library/images/${imageId}${sizeQuery(size)}`;
  }

  /** The sample pictures that come with the app, by name. */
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

  /** Adds a picture to the library, named after its file, with the given labels. Admins only. */
  uploadLibraryImage(file: File, labelIds: readonly string[]): Observable<LibraryImage> {
    const body = new FormData();
    body.append('file', file);
    for (const id of labelIds) {
      body.append('label', id);
    }
    return this.http.post<LibraryImage>('/api/library/images', body);
  }

  renameLibraryImage(imageId: string, name: string): Observable<LibraryImage> {
    return this.http.patch<LibraryImage>(`/api/library/images/${imageId}`, { name });
  }

  deleteLibraryImage(imageId: string): Observable<void> {
    return this.http.delete<void>(`/api/library/images/${imageId}`);
  }

  addLibraryLabel(imageId: string, labelId: string): Observable<LibraryImage> {
    return this.http.put<LibraryImage>(`/api/library/images/${imageId}/labels/${labelId}`, null);
  }

  removeLibraryLabel(imageId: string, labelId: string): Observable<LibraryImage> {
    return this.http.delete<LibraryImage>(`/api/library/images/${imageId}/labels/${labelId}`);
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
