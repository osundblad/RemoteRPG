import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BoardSnapshot, SessionInfo } from './models';

/** REST API. The XSRF cookie/header handshake with Spring Security is handled by HttpClient itself. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  createSession(sessionName: string, displayName: string): Observable<SessionInfo> {
    return this.http.post<SessionInfo>('/api/sessions', { sessionName, displayName });
  }

  joinSession(joinCode: string, displayName: string): Observable<SessionInfo> {
    return this.http.post<SessionInfo>('/api/sessions/join', { joinCode, displayName });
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
