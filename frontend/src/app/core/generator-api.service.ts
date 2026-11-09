import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  GeneratorProject,
  GeneratorProjectInput,
  GeneratorProjects,
  GeneratorRollResult,
  GeneratorTable,
  GeneratorTableSummary,
  GeneratorUploadResult,
  RandomTable,
} from './generator';

/** The server's reason for refusing a call (for example which row of a table is wrong), or {@code fallback}. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string' && error.error.message) {
    return error.error.message;
  }
  return fallback;
}

/** REST API of the random table projects. Every call needs a game master login; changes need the project's owner. */
@Injectable({ providedIn: 'root' })
export class GeneratorApiService {
  private readonly http = inject(HttpClient);

  myProjects(): Observable<GeneratorProjects> {
    return this.http.get<GeneratorProjects>('/api/generator/projects');
  }

  /** Other game masters' public projects whose name, description or owner contains {@code query}. */
  searchPublic(query: string): Observable<GeneratorProject[]> {
    return this.http.get<GeneratorProject[]>('/api/generator/projects/public', {
      params: { q: query },
    });
  }

  project(projectId: string): Observable<GeneratorProject> {
    return this.http.get<GeneratorProject>(`/api/generator/projects/${projectId}`);
  }

  createProject(input: GeneratorProjectInput): Observable<GeneratorProject> {
    return this.http.post<GeneratorProject>('/api/generator/projects', input);
  }

  updateProject(projectId: string, input: GeneratorProjectInput): Observable<GeneratorProject> {
    return this.http.put<GeneratorProject>(`/api/generator/projects/${projectId}`, input);
  }

  deleteProject(projectId: string): Observable<void> {
    return this.http.delete<void>(`/api/generator/projects/${projectId}`);
  }

  tables(projectId: string): Observable<GeneratorTableSummary[]> {
    return this.http.get<GeneratorTableSummary[]>(`/api/generator/projects/${projectId}/tables`);
  }

  table(projectId: string, name: string): Observable<GeneratorTable> {
    return this.http.get<GeneratorTable>(
      `/api/generator/projects/${projectId}/tables/${encodeURIComponent(name)}`,
    );
  }

  /** A new table with one empty row. */
  createTable(projectId: string, name: string): Observable<GeneratorTable> {
    return this.http.post<GeneratorTable>(`/api/generator/projects/${projectId}/tables`, { name });
  }

  /** Saves the table stored as {@code name}; another name in {@code table} renames it. */
  saveTable(projectId: string, name: string, table: RandomTable): Observable<GeneratorTable> {
    return this.http.put<GeneratorTable>(
      `/api/generator/projects/${projectId}/tables/${encodeURIComponent(name)}`,
      table,
    );
  }

  deleteTable(projectId: string, name: string): Observable<void> {
    return this.http.delete<void>(
      `/api/generator/projects/${projectId}/tables/${encodeURIComponent(name)}`,
    );
  }

  /** Table files (.json) or ZIPs of them; tables that exist are only replaced with {@code replace}. */
  upload(projectId: string, files: readonly File[], replace: boolean): Observable<GeneratorUploadResult> {
    const body = new FormData();
    for (const file of files) {
      body.append('files', file, file.name);
    }
    return this.http.post<GeneratorUploadResult>(
      `/api/generator/projects/${projectId}/tables/upload`,
      body,
      { params: { replace } },
    );
  }

  /** Every table of the project as table files in a ZIP. */
  download(projectId: string): Observable<Blob> {
    return this.http.get(`/api/generator/projects/${projectId}/download`, { responseType: 'blob' });
  }

  roll(
    projectId: string,
    table: string,
    times: number,
    parameters: readonly string[],
  ): Observable<GeneratorRollResult[]> {
    return this.http.post<GeneratorRollResult[]>(`/api/generator/projects/${projectId}/roll`, {
      table,
      times,
      parameters,
    });
  }
}
