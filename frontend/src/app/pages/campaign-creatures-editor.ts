import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { lengthText, squareOf } from '../board/distances';
import { ImageColorSelector } from '../board/image-color-selector';
import { CharacterSheetPanel } from '../board/panels/character-sheet-panel';
import { CharacterSheetForm } from '../board/panels/sheet/character-sheet-form';
import {
  draftOfInput,
  draftOfSheet,
  emptySheet,
  inputOf,
  SheetDraft,
  sheetOfInput,
} from '../board/panels/sheet/sheet-draft';
import { tokenSizeChoices } from '../board/token-size-choices';
import { errorText } from '../core/api-error';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { CreatureLibrary } from '../core/creature-library';
import {
  creatureMisfits,
  creatureSheet,
  creatureSummary,
  endsInNumber,
  MAX_CREATURE_NAME,
  MAX_CREATURES,
} from '../core/creatures';
import { downloadBlob, downloadText, safeFileName, sheetFileName } from '../core/download';
import { fileData, GearFileData } from '../core/gear-files';
import { CharacterSheet, Creature, Token } from '../core/models';
import { SettingsService } from '../core/settings.service';
import { effectiveLayout } from '../core/sheet-layout';
import { uploadFailure } from '../core/upload-failure';
import { BoardActions } from './board/board-actions';
import {
  creatureArchive,
  CreatureContext,
  CreatureFile,
  creatureYaml,
  readCreatureFiles,
} from './creatures/creature-files';
import { DRAGONBANE_CREATURES, playsSystem } from './creatures/bundled-creatures';
import { SheetPreview } from './sheet-designer/sheet-preview';
import { valueOf } from '../ui/dom-events';
import { FileButton } from '../ui/file-button';
import { Icon } from '../ui/icon';
import { Modal, ModalActions } from '../ui/modal';
import { SaveBar } from '../ui/save-bar';
import { SaveRun } from '../ui/save-run';
import { SegmentedControl } from '../ui/segmented-control';

/** A creature in the list being edited: a key that stays while it is edited (new ones have no id yet). */
interface Row {
  key: string;
  creature: Creature;
}

/** The Edit sheet window: the creature whose sheet it is, and the form's values. */
interface SheetEditing {
  key: string;
  name: string;
  /** The creature's sheet as it was, whose hit points the campaign does not track are edited and kept too. */
  saved: CharacterSheet;
  draft: SheetDraft;
}

let nextKey = 0;

function copy(creature: Creature): Creature {
  return { ...creature, sheet: structuredClone(creature.sheet) };
}

/**
 * GM: the campaign's creature library, NPCs kept with their sheet and look to add again from + NPC on the board. A
 * list with a search, tick boxes to delete several, and a row that opens to change a creature's name, size, picture,
 * color and description, show its sheet in the campaign's layout, edit it (Edit sheet) or download it. Creatures come
 * from Save to library on the board, from sheet files and ZIP archives (Upload creatures), from New creature, and for
 * a Drakar & Demoner campaign from the monsters that come with RemoteRPG. Edited as a draft: Save keeps it, sending
 * only what changed, so a creature saved from the board meanwhile stays.
 */
@Component({
  selector: 'app-campaign-creatures-editor',
  providers: [SheetPreview, { provide: BoardActions, useExisting: SheetPreview }],
  imports: [
    CharacterSheetForm,
    CharacterSheetPanel,
    FileButton,
    Icon,
    ImageColorSelector,
    Modal,
    ModalActions,
    SaveBar,
    SegmentedControl,
  ],
  template: `
    @if (loadProblem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }
    <input
      type="search"
      class="search"
      aria-label="Search creatures"
      placeholder="Search creatures..."
      title="Shows the creatures whose name has the text in it"
      [value]="query()"
      (input)="query.set(valueOf($event))"
    />
    @if (shown().length) {
      <div class="list-head">
        <label class="select-all">
          <input
            type="checkbox"
            [checked]="allChosen()"
            [indeterminate]="someChosen() && !allChosen()"
            (change)="chooseAll()"
          />
          Select all
        </label>
        <button
          type="button"
          class="small"
          [disabled]="!someChosen()"
          [title]="'Take the creatures ticked off the library (Save keeps it)'"
          (click)="deleteChosen()"
        >
          <app-icon name="trash" [size]="14" /> Delete
        </button>
      </div>
    }
    <ul class="plain-list creatures" aria-label="Creatures">
      @for (row of shown(); track row.key) {
        @let c = row.creature;
        @let misfit = misfits(c);
        <li [class.open]="openKey() === row.key">
          <div class="row">
            <input
              type="checkbox"
              [attr.aria-label]="'Select ' + (c.name || 'the new creature')"
              [checked]="chosen().has(row.key)"
              (change)="choose(row.key)"
            />
            <button
              type="button"
              class="summary"
              [attr.aria-expanded]="openKey() === row.key"
              (click)="toggleOpen(row)"
            >
              @if (c.imageId) {
                <img class="picture" [src]="imageUrl(c.imageId, 64)" alt="" />
              } @else {
                <span class="picture" [style.background]="c.color"></span>
              }
              <span class="name ellipsis">{{ c.name || 'New creature' }}</span>
              @if (misfit.length) {
                <span
                  class="misfit"
                  [title]="
                    'This campaign has no ' + misfit.join(', ') + ': left out when it is added'
                  "
                  >Doesn't fit</span
                >
              }
              <span class="more ellipsis">{{ summary(c) }}</span>
            </button>
          </div>
          @if (openKey() === row.key) {
            <div class="details">
              <label class="field"
                >Name
                <input
                  [attr.maxlength]="maxName"
                  [value]="c.name"
                  (input)="patch(row.key, { name: valueOf($event) })"
                />
              </label>
              <div class="field" title="How many squares across the NPCs added are">
                <span
                  >Size (squares)
                  @if (lengthText(c.size, square()); as length) {
                    <span class="length">· {{ length }}</span>
                  }
                </span>
                <app-segmented-control
                  label="Creature size"
                  [options]="sizeChoices()"
                  [value]="c.size"
                  (picked)="patch(row.key, { size: $event })"
                />
              </div>
              <app-image-color-selector
                imageType="TOKEN"
                imageTitle="Picture (optional)"
                colorTitle="Shown with the initials when the NPC has no picture"
                [loadImages]="loadImages"
                [imageUrl]="imageUrl"
                [currentImageId]="c.imageId"
                [clearable]="!!c.imageId"
                [resetKey]="row.key"
                [color]="c.color"
                (fileChosen)="uploadPicture(row.key, $event)"
                (imageChosen)="patch(row.key, { imageId: $event.id })"
                (cleared)="patch(row.key, { imageId: null })"
                (colorChange)="patch(row.key, { color: $event })"
              />
              <label class="field"
                >Description
                <textarea
                  rows="3"
                  maxlength="4000"
                  [value]="c.sheet.description ?? ''"
                  (input)="describe(row.key, valueOf($event))"
                ></textarea>
              </label>
              <p class="hint">Shown to the players once the NPC is revealed.</p>
              @if (misfit.length) {
                <p class="hint">
                  This campaign has no {{ misfit.join(', ') }}: left out when the creature is added,
                  and when its sheet is edited here.
                </p>
              }
              <app-character-sheet-panel
                [token]="previewToken(row)"
                [stats]="context().stats"
                [skills]="context().skills"
                [hitPoints]="context().hitPoints"
                [fields]="context().fields ?? []"
                [modifierStyle]="board()?.statModifierStyle ?? 'CHEVRON'"
                [library]="board()?.gear ?? []"
                [layout]="board()?.sheetLayout"
                [readOnly]="true"
              />
              <div class="actions">
                <button type="button" class="small" (click)="editSheet(row)">
                  <app-icon name="edit" [size]="14" /> Edit sheet
                </button>
                <button
                  type="button"
                  class="small"
                  title="Download the creature as a sheet file (YAML), with its size and color, to upload again here or onto an NPC"
                  [disabled]="!c.name.trim()"
                  (click)="downloadOne(c)"
                >
                  <app-icon name="export" [size]="14" /> Download creature
                </button>
              </div>
            </div>
          }
        </li>
      } @empty {
        <li class="none">
          @if (draft().length) {
            No creature has that in its name.
          } @else {
            No creatures yet. Right-click an NPC on the board and choose Save to library, upload
            sheet files, or make one with New creature.
          }
        </li>
      }
    </ul>
    <div class="adds">
      <button type="button" class="small" [disabled]="room() <= 0" (click)="addNew()">
        <app-icon name="plus" [size]="14" /> New creature
      </button>
      <button
        type="button"
        class="small"
        appFileButton
        accept=".yaml,.yml,.zip,application/yaml,text/yaml,application/zip"
        [multiple]="true"
        fileInputName="creatureFile"
        title="Add the creatures in sheet files (YAML), or in ZIP archives of them with their pictures; one with a name the library has replaces it"
        (picked)="upload($event)"
      >
        <app-icon name="import" [size]="14" /> Upload creatures
      </button>
      @if (playsDragonbane()) {
        <button
          type="button"
          class="small"
          title="Add the monsters that come with RemoteRPG for Drakar & Demoner, those the library does not have yet"
          (click)="addBundled()"
        >
          Add Drakar &amp; Demoner creatures
        </button>
      }
    </div>
    @if (notice(); as text) {
      <p class="hint notice" role="status">{{ text }}</p>
    }
    <app-save-bar
      [dirty]="dirty()"
      [run]="saveRun"
      [problem]="problem()"
      (revert)="revert()"
      (save)="save()"
    >
      <button
        type="button"
        title="Download every creature below as a ZIP archive of sheet files, with their pictures, to upload again here or in another campaign"
        [disabled]="!draft().length || downloading()"
        (click)="downloadAll()"
      >
        {{ downloading() ? 'Downloading...' : 'Download library' }}
      </button>
    </app-save-bar>

    @if (editing(); as e) {
      <app-modal
        [heading]="'Edit ' + (e.name || 'the new creature')"
        width="44rem"
        [closeOnBackdrop]="false"
        (cancelled)="editing.set(null)"
      >
        <app-character-sheet-form
          [draft]="e.draft"
          (draftChange)="editing.set({ ...e, draft: $event })"
          [stats]="context().stats"
          [skills]="context().skills"
          [hitPoints]="context().hitPoints"
          [fields]="context().fields ?? []"
          [library]="board()?.gear ?? []"
          [sheet]="e.saved"
          [layout]="formLayout()"
          [isGm]="true"
          (problems)="sheetProblems.set($event)"
        />
        @if (sheetProblems().length) {
          <ul class="problems problem" role="alert">
            @for (p of sheetProblems(); track $index) {
              <li>{{ p }}</li>
            }
          </ul>
        }
        <app-modal-actions>
          <button type="button" (click)="editing.set(null)">Cancel</button>
          <button
            type="button"
            class="primary"
            title="Take the sheet into the creature (Save keeps it)"
            [disabled]="sheetProblems().length > 0"
            (click)="takeSheet(e)"
          >
            Done
          </button>
        </app-modal-actions>
      </app-modal>
    }
  `,
  styles: `
    .search {
      width: 100%;
      margin: 0 0 var(--space-sm);
    }
    .list-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-sm);
      margin: 0 0 var(--space-xs);
    }
    .select-all {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    .creatures {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      margin: 0;
    }
    .creatures > li {
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .creatures > li.none {
      padding: var(--space-sm);
      border-style: dashed;
      color: var(--muted);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: 0 0 0 var(--space-sm);
    }
    .summary {
      display: flex;
      flex: 1;
      align-items: center;
      gap: var(--space-sm);
      min-width: 0;
      padding: var(--space-xs) var(--space-sm) var(--space-xs) 0;
      border: none;
      background: none;
      text-align: left;
    }
    .picture {
      flex: none;
      width: 1.75rem;
      height: 1.75rem;
      border-radius: 50%;
      object-fit: cover;
    }
    .name {
      flex: none;
      max-width: 45%;
      font-weight: 600;
    }
    .more {
      flex: 1;
      min-width: 0;
      color: var(--muted);
      font-size: var(--text-sm);
      text-align: right;
    }
    .misfit {
      flex: none;
      padding: 0 var(--space-xs);
      border-radius: var(--radius-sm);
      background: var(--warning-fill, var(--accent-fill));
      font-size: var(--text-sm);
    }
    .details {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-sm);
      border-top: 1px solid var(--border);
    }
    .details .hint {
      margin: calc(-1 * var(--space-xs)) 0 0;
    }
    .length {
      color: var(--muted);
      font-weight: normal;
    }
    .actions,
    .adds {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    .adds {
      margin: var(--space-sm) 0 0;
    }
    .hint.notice {
      margin: var(--space-sm) 0 0;
    }
    .problem {
      margin: 0 0 var(--space-sm);
    }
    app-save-bar {
      margin-top: 0.6rem;
    }
  `,
})
export class CampaignCreaturesEditor {
  private readonly store = inject(BoardStore);
  private readonly library = inject(CreatureLibrary);
  private readonly preview = inject(SheetPreview);
  private readonly campaignImages = inject(CampaignImages);
  private readonly settings = inject(SettingsService);

  protected readonly board = this.store.board;
  protected readonly maxName = MAX_CREATURE_NAME;
  protected readonly summary = creatureSummary;
  protected readonly lengthText = lengthText;
  protected readonly valueOf = valueOf;
  protected readonly imageUrl = (imageId: string, size?: number) =>
    this.store.imageUrl(imageId, size);
  protected readonly loadImages = () => this.campaignImages.listTokenImages();

  /** The campaign's lists the sheets are read and written against. */
  protected readonly context = computed<CreatureContext>(() => {
    const board = this.board();
    return {
      stats: board?.stats ?? [],
      skills: board?.skills ?? [],
      hitPoints: board?.hitPoints ?? {
        enabled: false,
        totalHpUsed: false,
        hitLocationsUsed: false,
        armorEnabled: false,
        tables: [],
      },
      fields: board?.fields ?? [],
      isGm: true,
    } as CreatureContext;
  });
  /** The full sheet's layout, which Edit sheet follows, as on the board. */
  protected readonly formLayout = computed(() => {
    const { stats, skills, hitPoints } = this.context();
    return effectiveLayout(this.board()?.sheetLayout, { stats, skills, hitPoints });
  });
  protected readonly square = computed(() => squareOf(null, this.board()?.settings.distances));
  protected readonly sizeChoices = computed(() => tokenSizeChoices(this.square()));
  protected readonly playsDragonbane = computed(() =>
    playsSystem(DRAGONBANE_CREATURES, this.context().stats),
  );

  /** The library as saved, and the list being edited, which starts again from it whenever it changes. */
  private readonly stored = this.library.creatures;
  protected readonly draft = linkedSignal<Row[]>(() =>
    this.stored().map((c) => ({ key: c.id ?? `new-${nextKey++}`, creature: copy(c) })),
  );
  protected readonly room = computed(() => MAX_CREATURES - this.draft().length);

  /** Shows only the creatures whose name has this in it. */
  protected readonly query = signal('');
  protected readonly shown = computed(() => {
    const text = this.query().trim().toLowerCase();
    return text
      ? this.draft().filter((r) => r.creature.name.toLowerCase().includes(text))
      : this.draft();
  });
  /** The rows ticked, by key. */
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly someChosen = computed(() =>
    this.shown().some((r) => this.chosen().has(r.key)),
  );
  protected readonly allChosen = computed(
    () => this.shown().length > 0 && this.shown().every((r) => this.chosen().has(r.key)),
  );
  /** The row open, by key, or null. */
  protected readonly openKey = signal<string | null>(null);
  protected readonly editing = signal<SheetEditing | null>(null);
  protected readonly sheetProblems = signal<string[]>([]);

  protected readonly saveRun = new SaveRun();
  protected readonly loadProblem = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly downloading = signal(false);

  /** What Save sends: the creatures new or changed, and the ids of those taken off. */
  private readonly changes = computed(() => {
    const before = new Map(this.stored().map((c) => [c.id, JSON.stringify(c)]));
    const kept = new Set(this.draft().map((r) => r.creature.id));
    return {
      saved: this.draft()
        .map((r) => r.creature)
        .filter((c) => !c.id || before.get(c.id) !== JSON.stringify(c)),
      removed: this.stored()
        .flatMap((c) => (c.id && !kept.has(c.id) ? [c.id] : []))
        .sort(),
    };
  });
  protected readonly dirty = computed(
    () => this.changes().saved.length > 0 || this.changes().removed.length > 0,
  );
  /** Why the list cannot be saved, or null: as the server checks it. */
  protected readonly problem = computed(() => {
    const seen = new Set<string>();
    for (const { creature } of this.draft()) {
      const name = creature.name.trim();
      if (!name) {
        return 'Every creature needs a name.';
      }
      if (name.length > MAX_CREATURE_NAME) {
        return `${name}: a name has at most ${MAX_CREATURE_NAME} characters.`;
      }
      if (endsInNumber(name)) {
        return `${name}: a creature's name can't end in a number, as the NPCs made from it are numbered.`;
      }
      if (seen.has(name.toLowerCase())) {
        return `There are two creatures called ${name}.`;
      }
      seen.add(name.toLowerCase());
    }
    return this.draft().length > MAX_CREATURES ? `At most ${MAX_CREATURES} creatures.` : null;
  });

  constructor() {
    this.library.load().catch((e: unknown) => {
      this.loadProblem.set(errorText(e, 'Could not load the creature library.'));
    });
  }

  protected misfits(creature: Creature): string[] {
    const { stats, hitPoints, fields } = this.context();
    return creatureMisfits(creature.sheet, stats, hitPoints, fields ?? []);
  }

  /** The made-up NPC the open creature's sheet is shown on. */
  protected previewToken(row: Row): Token {
    return {
      id: `creature-${row.key}`,
      type: 'NPC',
      label: row.creature.name,
      description: null,
      x: 0,
      y: 0,
      color: row.creature.color,
      ownerParticipantId: null,
      imageId: row.creature.imageId,
      visionRadius: 0,
      revealed: true,
      characterId: `creature-${row.key}`,
    } as Token;
  }

  /** Opens the row (showing its sheet, which the panel then loads), or closes it. */
  protected toggleOpen(row: Row): void {
    if (this.openKey() === row.key) {
      this.openKey.set(null);
      return;
    }
    this.showSheet(row);
    this.openKey.set(row.key);
  }

  /** Gives the sheet panel the creature's sheet, as the campaign shows it. */
  private showSheet(row: Row): void {
    const id = `creature-${row.key}`;
    this.preview.show(id, sheetOfInput(row.creature.sheet, id, this.context()));
  }

  protected choose(key: string): void {
    const chosen = new Set(this.chosen());
    if (!chosen.delete(key)) {
      chosen.add(key);
    }
    this.chosen.set(chosen);
  }

  /** Ticks every creature shown, or none when they all are. */
  protected chooseAll(): void {
    const all = this.allChosen();
    const chosen = new Set(this.chosen());
    for (const row of this.shown()) {
      if (all) {
        chosen.delete(row.key);
      } else {
        chosen.add(row.key);
      }
    }
    this.chosen.set(chosen);
  }

  /** Takes the creatures ticked (and shown) off the list; Save keeps it. */
  protected deleteChosen(): void {
    const gone = new Set(this.shown().flatMap((r) => (this.chosen().has(r.key) ? [r.key] : [])));
    this.draft.update((rows) => rows.filter((r) => !gone.has(r.key)));
    this.chosen.set(new Set([...this.chosen()].filter((k) => !gone.has(k))));
    if (this.openKey() && gone.has(this.openKey()!)) {
      this.openKey.set(null);
    }
  }

  protected patch(key: string, change: Partial<Creature>): void {
    this.draft.update((rows) =>
      rows.map((r) => (r.key === key ? { ...r, creature: { ...r.creature, ...change } } : r)),
    );
  }

  protected describe(key: string, text: string): void {
    const row = this.draft().find((r) => r.key === key);
    if (row) {
      this.patch(key, { sheet: { ...row.creature.sheet, description: text } });
    }
  }

  /** Uploads a picture chosen from the computer for the creature (pictures are the campaign's at once). */
  protected async uploadPicture(key: string, file: File): Promise<void> {
    try {
      this.patch(key, { imageId: await this.campaignImages.uploadImage(file, 'TOKEN') });
    } catch (e) {
      this.notice.set(uploadFailure('picture', e));
    }
  }

  /** A new creature without a sheet, open to fill in. */
  protected addNew(): void {
    const row: Row = {
      key: `new-${nextKey++}`,
      creature: {
        id: null,
        name: '',
        sheet: { stats: {}, skills: {}, hp: { total: null, locations: {} } },
        size: 1,
        color: this.settings.tokenPaletteColors()[0],
        imageId: null,
      },
    };
    this.draft.update((rows) => [...rows, row]);
    this.query.set('');
    this.showSheet(row);
    this.openKey.set(row.key);
  }

  /** Opens Edit sheet on the creature's sheet, as the campaign has it. */
  protected editSheet(row: Row): void {
    const id = `creature-${row.key}`;
    this.sheetProblems.set([]);
    this.editing.set({
      key: row.key,
      name: row.creature.name,
      saved: sheetOfInput(row.creature.sheet, id, this.context()),
      draft: draftOfInput(row.creature.sheet, draftOfSheet(emptySheet(id)), this.context()),
    });
  }

  /** Done in Edit sheet: the form's values become the creature's sheet. */
  protected takeSheet(editing: SheetEditing): void {
    const sheet = creatureSheet(inputOf(editing.draft, editing.saved, this.context()));
    this.patch(editing.key, { sheet });
    this.editing.set(null);
    const row = this.draft().find((r) => r.key === editing.key);
    if (row) {
      this.showSheet(row);
    }
  }

  protected revert(): void {
    this.draft.set(
      this.stored().map((c) => ({ key: c.id ?? `new-${nextKey++}`, creature: copy(c) })),
    );
    this.chosen.set(new Set());
    this.openKey.set(null);
    this.saveRun.error.set(null);
    this.notice.set(null);
  }

  protected async save(): Promise<void> {
    const { saved, removed } = this.changes();
    const clean = saved.map((c) => ({ ...c, name: c.name.trim() }));
    const done = await this.saveRun.run(
      () => this.library.save({ saved: clean, removed }),
      'Could not save the creature library.',
    );
    if (done) {
      this.chosen.set(new Set());
      this.openKey.set(null);
      this.notice.set(null);
    }
  }

  /** Puts the creatures in files in the list: a name it has replaces that creature's sheet and look. */
  protected async upload(files: File[]): Promise<void> {
    if (!files.length) {
      return;
    }
    const read = await readCreatureFiles(await fileData(files));
    await this.merge(
      read.creatures,
      [...read.ignored, ...read.problems],
      'replace',
      files.map((f) => f.name),
    );
  }

  /** Adds the bundled Drakar & Demoner monsters the list does not have yet. */
  protected async addBundled(): Promise<void> {
    const encoder = new TextEncoder();
    const data: GearFileData[] = DRAGONBANE_CREATURES.files.map((f) => ({
      name: f.name,
      bytes: encoder.encode(f.text),
    }));
    const read = await readCreatureFiles(data);
    await this.merge(read.creatures, [...read.ignored, ...read.problems], 'keep', [
      `${DRAGONBANE_CREATURES.system} creatures`,
    ]);
  }

  /**
   * Puts creatures read from files in the list, uploading their pictures: one with a name the list has replaces its
   * sheet and look ({@code 'replace'}) or is passed over ({@code 'keep'}); the rest are added while there is room.
   * The pictures go up first and the list is changed after, as it is then, so what the GM changes meanwhile stays.
   */
  private async merge(
    incoming: readonly CreatureFile[],
    ignored: string[],
    same: 'replace' | 'keep',
    from: string[],
  ): Promise<void> {
    const key = (name: string) => name.trim().toLowerCase();
    const imageIds = new Map<CreatureFile, string>();
    // The names the list will have, so pictures go up only for the creatures that will be added or replaced.
    const planned = new Set(this.draft().map((r) => key(r.creature.name)));
    for (const file of incoming) {
      const known = planned.has(key(file.name));
      if (known ? same === 'keep' : planned.size >= MAX_CREATURES) {
        continue;
      }
      planned.add(key(file.name));
      if (file.picture) {
        try {
          const picture = new File(
            [file.picture.bytes.slice().buffer as ArrayBuffer],
            file.picture.name,
            { type: file.picture.type },
          );
          imageIds.set(file, await this.campaignImages.uploadImage(picture, 'TOKEN'));
        } catch (e) {
          ignored.push(`${file.name}: ${uploadFailure('picture', e)}`);
        }
      }
    }
    let added = 0;
    let replaced = 0;
    let kept = 0;
    const rows = [...this.draft()];
    for (const file of incoming) {
      const at = rows.findIndex((r) => key(r.creature.name) === key(file.name));
      if (at >= 0 && same === 'keep') {
        kept++;
        continue;
      }
      if (at < 0 && rows.length >= MAX_CREATURES) {
        ignored.push(`${file.name} (at most ${MAX_CREATURES} creatures)`);
        continue;
      }
      const before = at >= 0 ? rows[at].creature : null;
      const creature: Creature = {
        id: before?.id ?? null,
        name: before?.name ?? file.name,
        sheet: file.sheet,
        // A sheet file leaves out size 1, so a file without a size is a creature of 1 square.
        size: file.size ?? 1,
        color: file.color ?? before?.color ?? this.settings.tokenPaletteColors()[0],
        imageId: imageIds.get(file) ?? before?.imageId ?? null,
      };
      if (at >= 0) {
        rows[at] = { ...rows[at], creature };
        replaced++;
      } else {
        rows.push({ key: `new-${nextKey++}`, creature });
        added++;
      }
    }
    rows.sort((a, b) =>
      a.creature.name.localeCompare(b.creature.name, undefined, { sensitivity: 'base' }),
    );
    this.draft.set(rows);
    const names = from.join(', ');
    const left = ignored.length ? ` Left out: ${ignored.join('; ')}.` : '';
    const had = kept ? ` ${kept} already in the library, kept as they are.` : '';
    this.notice.set(
      added || replaced
        ? `${added} added and ${replaced} replaced from ${names}; Save keeps them.${had}${left}`
        : `Nothing to add from ${names}.${had}${left}`,
    );
    this.saveRun.error.set(null);
  }

  /** Offers the creature as a sheet file, with its size and color (a picture goes only in Download library). */
  protected downloadOne(creature: Creature): void {
    downloadText(sheetFileName(creature.name), creatureYaml(creature, this.context()));
  }

  /** Offers every creature in the list as a ZIP archive of sheet files, with their pictures beside them. */
  protected async downloadAll(): Promise<void> {
    this.downloading.set(true);
    try {
      const creatures = this.draft().map((r) => r.creature);
      const pictures = new Map<string, { bytes: Uint8Array; type: string }>();
      for (const imageId of new Set(creatures.flatMap((c) => c.imageId ?? []))) {
        try {
          const response = await fetch(this.store.imageUrl(imageId));
          if (response.ok) {
            const blob = await response.blob();
            pictures.set(imageId, {
              bytes: new Uint8Array(await blob.arrayBuffer()),
              type: blob.type,
            });
          }
        } catch {
          // A picture that cannot be had is left out; its creature's file still goes in.
        }
      }
      const archive = creatureArchive(creatures, this.context(), pictures);
      const campaign = this.board()?.sessionName ?? 'campaign';
      downloadBlob(
        `${safeFileName(`${campaign} creatures`, 'creatures')}.zip`,
        new Blob([archive.slice().buffer as ArrayBuffer], { type: 'application/zip' }),
      );
    } finally {
      this.downloading.set(false);
    }
  }
}
