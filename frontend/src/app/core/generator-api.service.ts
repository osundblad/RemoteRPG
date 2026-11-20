import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  GeneratorForm,
  GeneratorFormSummary,
  GeneratorProject,
  GeneratorProjectInput,
  GeneratorProjects,
  GeneratorRollResult,
  GeneratorTable,
  GeneratorTableSummary,
  GeneratorUploadResult,
  UploadFileKind,
  RandomTable,
  SampleSet,
} from './generator';

/** The server's reason for refusing a call (for example which row of a table is wrong), or {@code fallback}. */
export function errorText(error: unknown, fallback: string): string {
  if (
    error instanceof HttpErrorResponse &&
    typeof error.error?.message === 'string' &&
    error.error.message
  ) {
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

  forms(projectId: string): Observable<GeneratorFormSummary[]> {
    return this.http.get<GeneratorFormSummary[]>(`/api/generator/projects/${projectId}/forms`);
  }

  form(projectId: string, name: string): Observable<GeneratorForm> {
    return this.http.get<GeneratorForm>(
      `/api/generator/projects/${projectId}/forms/${encodeURIComponent(name)}`,
    );
  }

  createForm(projectId: string, name: string, content = ''): Observable<GeneratorForm> {
    return this.http.post<GeneratorForm>(`/api/generator/projects/${projectId}/forms`, {
      name,
      content,
    });
  }

  /** Saves the form stored as {@code name}; another {@code newName} renames it. */
  saveForm(
    projectId: string,
    name: string,
    newName: string,
    content: string,
  ): Observable<GeneratorForm> {
    return this.http.put<GeneratorForm>(
      `/api/generator/projects/${projectId}/forms/${encodeURIComponent(name)}`,
      { name: newName, content },
    );
  }

  deleteForm(projectId: string, name: string): Observable<void> {
    return this.http.delete<void>(
      `/api/generator/projects/${projectId}/forms/${encodeURIComponent(name)}`,
    );
  }

  /** The form filled in {@code times} times. */
  rollForm(projectId: string, name: string, times: number): Observable<string[]> {
    return this.http.post<string[]>(
      `/api/generator/projects/${projectId}/forms/${encodeURIComponent(name)}/roll`,
      { times },
    );
  }

  /**
   * Table files (.json, .json5), form files (.yaml, .yml, .txt, .md) or ZIPs of them, with forms in a forms folder;
   * tables and forms that exist are only replaced with {@code replace}. {@code kinds} says what the .json/.json5 files
   * an earlier upload returned as undecided are.
   */
  upload(
    projectId: string,
    files: readonly File[],
    replace: boolean,
    kinds: Readonly<Record<string, UploadFileKind>> = {},
  ): Observable<GeneratorUploadResult> {
    const body = new FormData();
    for (const file of files) {
      body.append('files', file, file.name);
    }
    const fields: Record<UploadFileKind, string> = {
      TABLE: 'tableFiles',
      FORM: 'formFiles',
      SKIP: 'skipFiles',
    };
    for (const [name, kind] of Object.entries(kinds)) {
      body.append(fields[kind], name);
    }
    return this.http.post<GeneratorUploadResult>(
      `/api/generator/projects/${projectId}/tables/upload`,
      body,
      { params: { replace } },
    );
  }

  /** The sample tables that come with the app, a set per system. */
  samples(): Observable<SampleSet[]> {
    return this.http.get<SampleSet[]>('/api/generator/samples');
  }

  /** Adds a set of sample tables and forms to the project, as uploaded files; ones it has already are left alone. */
  addSamples(projectId: string, name: string): Observable<GeneratorUploadResult> {
    return this.http.post<GeneratorUploadResult>(`/api/generator/projects/${projectId}/samples`, {
      name,
    });
  }

  /** Every table of the project as table files in a ZIP, its forms in a forms folder. */
  download(projectId: string): Observable<Blob> {
    return this.http.get(`/api/generator/projects/${projectId}/download`, { responseType: 'blob' });
  }

  roll(
    projectId: string,
    table: string,
    times: number,
    parameters: readonly string[],
    variables = '',
  ): Observable<GeneratorRollResult[]> {
    return this.http.post<GeneratorRollResult[]>(`/api/generator/projects/${projectId}/roll`, {
      table,
      times,
      parameters,
      variables,
    });
  }
}
