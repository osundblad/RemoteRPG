import { FileButton } from '../ui/file-button';
import { Component, computed, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { downloadText, sheetFileName } from '../core/download';
import { ConfirmDialog } from '../board/confirm-dialog';
import { hitLocationTableFromYaml, hitLocationTableToYaml } from '../core/hit-location-yaml';
import { freeSpot } from '../core/hit-figure';
import { hitTableProblem } from '../core/hit-table-checks';
import { HitLocationTable } from '../core/models';
import { sameJson } from '../core/same-json';
import { Icon } from '../ui/icon';
import { Modal, ModalActions } from '../ui/modal';
import { HitLocationTableEditor } from './hit-location-table-editor';

/** What the figure's hint says in a campaign, where the figure is opened from the map. */
const CAMPAIGN_FIGURE_HINT =
  'Place the locations to form a body, and Total HP anywhere beside it. Place Roll too for a button that rolls a ' +
  'hit location. Ctrl-click (Cmd-click on a Mac) a PC or NPC on the map to see it and record damage.';

/**
 * GM: edits one hit location table of the campaign in a modal dialog (see {@link HitLocationTableEditor}), or downloads
 * it as a file and fills it from one. Works on a copy; Done hands it back, once it can be saved, and Cancel drops it.
 * Escape drops it too, but asks first once it has been changed.
 */
@Component({
  selector: 'app-hit-location-table-dialog',
  imports: [FileButton, Modal, ModalActions, Icon, ConfirmDialog, HitLocationTableEditor],
  template: `
    <app-modal
      [heading]="adding() ? 'Add hit location table' : 'Edit hit location table'"
      width="36rem"
      [closeOnBackdrop]="false"
      (cancelled)="escape()"
    >
      <app-hit-location-table-editor
        [table]="draft()"
        [totalHpUsed]="totalHpUsed()"
        [otherNames]="otherNames()"
        [figureHint]="figureHint"
        [focusName]="true"
        (tableChange)="draft.set($event)"
      />
      @if (fileProblem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      } @else if (notice(); as text) {
        <p class="hint notice" role="status">{{ text }}</p>
      }
      <app-modal-actions>
        <button
          type="button"
          class="small"
          title="Download the table as a file (YAML), which a table project's Upload takes too"
          (click)="download()"
        >
          <app-icon name="export" [size]="16" /> Download
        </button>
        <button
          type="button"
          class="small"
          appFileButton
          accept=".yaml,.yml,application/yaml,text/yaml"
          fileInputName="fileInput"
          title="Fill the table from a table or campaign settings file (YAML), replacing what is in it; Done keeps it"
          (picked)="upload($event)"
        >
          <app-icon name="import" [size]="16" /> Upload
        </button>
        <span class="spacer"></span>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
        <button type="button" class="primary" [disabled]="!!problem()" (click)="finish()">
          {{ adding() ? 'Add' : 'Done' }}
        </button>
      </app-modal-actions>
    </app-modal>
    <app-confirm-dialog
      [open]="confirmDiscard()"
      heading="Discard changes?"
      [message]="
        'The changes to this table are kept only by ' +
        (adding() ? 'Add' : 'Done') +
        '. Close it without them?'
      "
      confirmLabel="Discard changes"
      (confirmed)="cancelled.emit()"
      (cancelled)="confirmDiscard.set(false)"
    />
  `,
  styles: `
    .small {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .problem,
    .hint.notice {
      margin: var(--space-sm) 0 0;
    }
  `,
})
export class HitLocationTableDialog {
  readonly table = input.required<HitLocationTable>();
  /** Whether the table is new, rather than one already in the list. */
  readonly adding = input(false);
  /** Whether Total HP is used, and so has a box in the figure. */
  readonly totalHpUsed = input(false);
  /** The names of the other tables, which this one may not take. */
  readonly otherNames = input<readonly string[]>([]);

  readonly done = output<HitLocationTable>();
  readonly cancelled = output<void>();

  protected readonly figureHint = CAMPAIGN_FIGURE_HINT;

  protected readonly draft = linkedSignal<HitLocationTable>(() => ({
    ...this.table(),
    locations: this.table().locations.map((l) => ({ ...l })),
  }));

  /** Whether the draft differs from the table the dialog was opened with. */
  protected readonly changed = computed(() => !sameJson(this.draft(), this.table()));
  /** Whether Escape asks before the changed draft is dropped. */
  protected readonly confirmDiscard = signal(false);

  /** What the last upload filled in and left out. */
  protected readonly notice = signal<string | null>(null);
  /** Why the last uploaded file could not be read. */
  protected readonly fileProblem = signal<string | null>(null);

  private readonly editor = viewChild.required(HitLocationTableEditor);

  protected readonly problem = computed(() =>
    hitTableProblem(this.draft(), this.otherNames(), this.totalHpUsed()),
  );

  protected download(): void {
    const table = this.draft();
    const name = table.name.trim() || 'Hit location table';
    downloadText(
      sheetFileName(name),
      hitLocationTableToYaml({
        ...table,
        name,
        rolls: table.rolls.map((r) => ({ ...r, name: r.name.trim() })),
        locations: table.locations.map((l) => ({ ...l, name: l.name.trim() })),
        totalBox: this.totalHpUsed() ? table.totalBox : null,
      }),
    );
  }

  /**
   * Fills the table from a file, keeping its id and the ids of its locations of the same numbers (or names, in files
   * from before location numbers), so sheets keep their HP in them. Total HP gets a box when the file has none.
   */
  protected async upload(files: File[]): Promise<void> {
    const [file] = files;
    if (!file) {
      return;
    }
    const read = hitLocationTableFromYaml(await file.text(), this.draft().name);
    if (!read.ok) {
      this.fileProblem.set(`Not a hit location table file: ${read.problems.join(' ')}`);
      return;
    }
    this.fileProblem.set(null);
    const before = this.table().locations;
    const locations = read.table.locations.map((l) => ({
      ...l,
      id:
        (l.number === null
          ? before.find((b) => b.name.trim().toLowerCase() === l.name.toLowerCase())
          : before.find((b) => b.number === l.number)
        )?.id ?? null,
    }));
    const totalBox =
      read.table.totalBox ??
      (this.totalHpUsed() ? (freeSpot(2, 2, locations) ?? freeSpot(1, 1, locations)) : null);
    this.draft.set({ ...read.table, id: this.draft().id, locations, totalBox });
    this.editor().pickFirstRoll();
    const left = read.ignored.length ? ` Left out: ${read.ignored.join(', ')}.` : '';
    this.notice.set(
      `Filled in from ${file.name}; ${this.adding() ? 'Add' : 'Done'} keeps it.${left}`,
    );
  }

  protected finish(): void {
    if (!this.problem()) {
      this.done.emit(this.draft());
    }
  }

  /**
   * Escape drops the draft as Cancel does, but asks first when it has changes: the key is easily pressed by mistake,
   * say to close a field's suggestions, and the dialog is not closed by a click outside for the same reason.
   */
  protected escape(): void {
    if (this.changed()) {
      this.confirmDiscard.set(true);
    } else {
      this.cancelled.emit();
    }
  }
}
