import { effect, inject, Signal, signal } from '@angular/core';
import { TableVariable } from './generator';
import { GeneratorApiService } from './generator-api.service';

/** A table of a project, whose variables are asked for. */
export interface VariablesOf {
  projectId: string;
  table: string;
}

/**
 * The variables that a roll of the {@code source} table reads, asked for whenever it (or a signal read in it)
 * changes; null while they are not known: no table, still loading, or they could not be loaded, which is no error as
 * they are only a hint. An answer about a table that is no longer the source is dropped.
 */
export function tableVariables(
  source: () => VariablesOf | null,
): Signal<readonly TableVariable[] | null> {
  const api = inject(GeneratorApiService);
  const variables = signal<readonly TableVariable[] | null>(null);
  let shown = '';
  effect((onCleanup) => {
    const of = source();
    const key = of ? `${of.projectId}/${of.table}` : '';
    if (key !== shown) {
      // Asked for again after a save, the same table's stay until the answer, so the hint does not flicker
      variables.set(null);
      shown = key;
    }
    if (of) {
      const asked = api.tableVariables(of.projectId, of.table).subscribe({
        next: (answer) => variables.set(answer),
        error: () => variables.set(null),
      });
      onCleanup(() => asked.unsubscribe());
    }
  });
  return variables.asReadonly();
}
