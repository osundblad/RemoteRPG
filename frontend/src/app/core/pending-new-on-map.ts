import { computed, Injectable, signal } from '@angular/core';
import { MadeKind } from './generator';
import { ObjectDraft, objectFromYaml } from './object-yaml';

/**
 * A PC/NPC's sheet file, or an object, to open in the board's form for a new one: rolled on a table project's form,
 * on the project's page or in the Dice section. The board's side panel shows the form's section, also when it starts
 * only later, and the form takes it.
 */
@Injectable({ providedIn: 'root' })
export class PendingNewOnMap {
  private readonly file = signal<File | null>(null);
  private readonly draft = signal<ObjectDraft | null>(null);

  /** Whether a sheet file waits to be taken. */
  readonly hasSheet = computed(() => this.file() !== null);
  /** Whether an object waits to be taken. */
  readonly hasObject = computed(() => this.draft() !== null);

  /**
   * Hands over what a form made: its filled-in text, and the name of the file a sheet is taken for. Gives what is
   * wrong with an object that cannot be read (nothing is handed over then); a sheet's problems show in its form.
   */
  setMade(kind: MadeKind, text: string, fileName: string): string[] {
    if (kind !== 'OBJECT') {
      this.setSheet(new File([text], fileName, { type: 'text/yaml' }));
      return [];
    }
    const read = objectFromYaml(text);
    if (!read.ok) {
      return read.problems;
    }
    this.setObject(read.object);
    return [];
  }

  setSheet(file: File): void {
    this.file.set(file);
    this.draft.set(null);
  }

  setObject(draft: ObjectDraft): void {
    this.draft.set(draft);
    this.file.set(null);
  }

  /** The sheet file, once: taking it forgets it. */
  takeSheet(): File | null {
    const file = this.file();
    this.file.set(null);
    return file;
  }

  /** The object, once: taking it forgets it. */
  takeObject(): ObjectDraft | null {
    const draft = this.draft();
    this.draft.set(null);
    return draft;
  }
}
