import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { AdminSession, AuthStatus, BoardSnapshot, ImageInfo, ImageType, SessionInfo } from './models';

/** Where the browser is sent to start the Google sign-in (a server redirect, not an XHR). */
export const GOOGLE_LOGIN_URL = '/oauth2/authorization/google';

/** REST API. The XSRF cookie/header handshake with Spring Security is handled by HttpClient itself. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  /** Whether hosting needs a Google sign-in and whether the caller may host. */
  authStatus(): Observable<AuthStatus> {
    return this.http.get<AuthStatus>('/api/auth/status');
  }

  createSession(sessionName: string, displayName: string): Observable<SessionInfo> {
    return this.http.post<SessionInfo>('/api/sessions', { sessionName, displayName });
  }

  /** With a {@code rejoinKey} the caller becomes the participant it belongs to, if the key is valid. */
  joinSession(
    joinCode: string,
    displayName: string,
    rejoinKey: string | null = null,
  ): Observable<SessionInfo> {
    return this.http.post<SessionInfo>('/api/sessions/join', { joinCode, displayName, rejoinKey });
  }

  /**
   * The secret that lets a participant come back as themselves, with the join code so a full link can be built. A
   * participant may ask for their own; the game master may ask for anyone's.
   */
  rejoinKey(
    sessionId: string,
    participantId: string,
  ): Observable<{ rejoinKey: string; joinCode: string }> {
    return this.http.get<{ rejoinKey: string; joinCode: string }>(
      `/api/sessions/${sessionId}/participants/${participantId}/rejoin-key`,
    );
  }

  me(): Observable<SessionInfo> {
    return this.http.get<SessionInfo>('/api/me');
  }

  logout(): Observable<void> {
    return this.http.post<void>('/api/logout', null);
  }

  /** Every campaign in the installation. The server permits game masters only. */
  adminSessions(): Observable<AdminSession[]> {
    return this.http.get<AdminSession[]>('/api/admin/sessions');
  }

  /** Permanently removes a campaign and everything belonging to it. */
  deleteAdminSession(sessionId: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/sessions/${sessionId}`);
  }

  /** Downloads a campaign as a ZIP archive, for a plain link. The server permits game masters only. */
  exportSessionUrl(sessionId: string): string {
    return `/api/admin/sessions/${sessionId}/export`;
  }

  /**
   * Creates a new campaign from an exported archive, with the caller as its game master. The result is the caller's
   * identity in the new campaign, so they can enter it with its join code and rejoin key.
   */
  importSession(file: File): Observable<SessionInfo> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<SessionInfo>('/api/admin/sessions/import', body);
  }

  /** Every image of a campaign, for the admin page. The server permits game masters only. */
  adminSessionImages(sessionId: string): Observable<ImageInfo[]> {
    return this.http.get<ImageInfo[]>(`/api/admin/sessions/${sessionId}/images`);
  }

  /** Renames a stored image. The server permits game masters only. */
  renameImage(sessionId: string, imageId: string, name: string): Observable<ImageInfo> {
    return this.http.patch<ImageInfo>(`/api/admin/sessions/${sessionId}/images/${imageId}`, { name });
  }

  /** The bytes of any campaign's image, for the admin page previews. The server permits game masters only. */
  adminImageUrl(sessionId: string, imageId: string): string {
    return `/api/admin/sessions/${sessionId}/images/${imageId}/data`;
  }

  /** The campaign's images of one type, for choosing an existing background for a map or a picture for a token. */
  sessionImages(sessionId: string, type: ImageType): Observable<ImageInfo[]> {
    return this.http.get<ImageInfo[]>(`/api/sessions/${sessionId}/images?type=${type}`);
  }

  board(sessionId: string): Observable<BoardSnapshot> {
    return this.http.get<BoardSnapshot>(`/api/sessions/${sessionId}/board`);
  }

  uploadImage(
    sessionId: string,
    file: File,
    type: ImageType = 'TOKEN',
  ): Observable<{ imageId: string }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ imageId: string }>(
      `/api/sessions/${sessionId}/images?type=${type}`,
      body,
    );
  }

  setMapImage(
    sessionId: string,
    mapId: string,
    imageId: string,
    width: number,
    height: number,
  ): Observable<void> {
    return this.http.put<void>(`/api/sessions/${sessionId}/maps/${mapId}/image`, {
      imageId,
      width,
      height,
    });
  }

  clearMapImage(sessionId: string, mapId: string): Observable<void> {
    return this.http.delete<void>(`/api/sessions/${sessionId}/maps/${mapId}/image`);
  }

  imageUrl(sessionId: string, imageId: string): string {
    return `/api/sessions/${sessionId}/images/${imageId}`;
  }
}
