import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { DeletedLog, PastSession, PastSessionLog } from './models';

/** The path of a campaign's past sessions. */
function pastPath(sessionId: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}/past-sessions`;
}

/**
 * REST API of a campaign's logs that last: its past sessions with their rolls and fights, as the viewer may see them,
 * and the GM deleting one's log and putting it back (Undo).
 */
@Injectable({ providedIn: 'root' })
export class PastSessionsApiService {
  private readonly http = inject(HttpClient);

  /** The campaign's past sessions of the last year, the latest first. */
  list(sessionId: string): Observable<PastSession[]> {
    return this.http.get<PastSession[]>(pastPath(sessionId));
  }

  /** The log of the past session from {@code from} up to {@code to}. */
  log(sessionId: string, from: string, to: string): Observable<PastSessionLog> {
    return this.http.get<PastSessionLog>(`${pastPath(sessionId)}/log`, { params: { from, to } });
  }

  /** GM: deletes a past session's log (its rolls and fights; a recap stays). */
  delete(sessionId: string, from: string, to: string): Observable<DeletedLog> {
    return this.http.post<DeletedLog>(`${pastPath(sessionId)}/delete`, { from, to });
  }

  /** GM: puts back a log deleted a moment ago. */
  restore(sessionId: string, deletedAt: string): Observable<void> {
    return this.http.post<void>(`${pastPath(sessionId)}/restore`, { deletedAt });
  }
}
