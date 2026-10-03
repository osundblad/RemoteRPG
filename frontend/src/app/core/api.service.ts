import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { AuthStatus, BoardSnapshot, SessionInfo } from './models';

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

  /** GM only: the secret that lets a player come back as themselves. */
  rejoinKey(sessionId: string, participantId: string): Observable<{ rejoinKey: string }> {
    return this.http.get<{ rejoinKey: string }>(
      `/api/sessions/${sessionId}/participants/${participantId}/rejoin-key`,
    );
  }

  me(): Observable<SessionInfo> {
    return this.http.get<SessionInfo>('/api/me');
  }

  logout(): Observable<void> {
    return this.http.post<void>('/api/logout', null);
  }

  board(sessionId: string): Observable<BoardSnapshot> {
    return this.http.get<BoardSnapshot>(`/api/sessions/${sessionId}/board`);
  }

  uploadImage(sessionId: string, file: File): Observable<{ imageId: string }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ imageId: string }>(`/api/sessions/${sessionId}/images`, body);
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

  imageUrl(sessionId: string, imageId: string): string {
    return `/api/sessions/${sessionId}/images/${imageId}`;
  }
}
