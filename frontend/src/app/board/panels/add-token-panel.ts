import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  ImageInfo,
  ImageUrlBuilder,
  ImportableToken,
  NewToken,
  NewTokenMode,
  Participant,
  SheetInput,
  TokenType,
} from '../../core/models';
import { sheetFromYaml } from '../../core/sheet-yaml';
import { SettingsService } from '../../core/settings.service';
import { ImageColorSelector } from '../image-color-selector';
import { InfoTip } from '../../ui/info-tip';

/**
 * Form for adding a token of the type picked with the New PC or New NPC button. The game master also picks the owner
 * and picture; a player (when the GM allows it) can only name and color a PC token, which the server assigns to them.
 * Upload sheet gives the new PC/NPC, and each of a range of NPCs, the sheet from a file. Started with Copy from map,
 * the GM gets a list of tokens on other maps to copy onto this one instead.
 */
/**
 * How the token form was opened: the button pressed, the sheet file of an import, and the player a new PC is for (who
 * is then picked under Controlled by).
 */
export interface NewTokenStart {
  mode: NewTokenMode;
  file?: File;
  owner?: string;
}

@Component({
  selector: 'app-add-token-panel',
  imports: [ImageColorSelector, InfoTip],
  template: `
    @if (copying()) {
      <fieldset class="import">
        <legend class="title">Copy from other maps</legend>
        @for (t of importable(); track t.id) {
          <label class="field check">
            <input
              type="checkbox"
              [checked]="chosen().has(t.id)"
              (change)="toggle(t.id, checked($event))"
            />
            {{ t.label }} ({{ t.type }}) &mdash; {{ t.mapName }}
          </label>
        } @empty {
          <p class="hint">There are no tokens on other maps to copy.</p>
        }
        <button type="button" [disabled]="!chosen().size" (click)="importChosen()">
          Copy to this map
        </button>
      </fieldset>
    } @else {
      <fieldset>
        <legend class="title">New {{ type() }}</legend>
        @if (importProblems().length) {
          <ul class="problems" role="alert">
            @for (p of importProblems(); track $index) {
              <li>{{ p }}</li>
            }
          </ul>
        }
        @if (importing()) {
          @if (sheetName(); as file) {
            <p class="sheet">Sheet: {{ file }}</p>
          }
        }
        @if (sheetIgnored().length) {
          <p class="hint" role="status">Left out: {{ sheetIgnored().join(', ') }}.</p>
        }
        @if (importing()) {
          @if (isGm()) {
            <label class="field"
              >Type
              <select (change)="type.set(selectValue($event) === 'NPC' ? 'NPC' : 'PC')">
                <option value="PC" [selected]="type() === 'PC'">PC</option>
                <option value="NPC" [selected]="type() === 'NPC'">NPC</option>
              </select>
            </label>
          }
        }
        <label class="field"
          ><span
            >Name
            @if (isGm() && type() === 'NPC') {
              <app-info-tip
                tipId="npc-range-info"
                label="About adding several NPCs"
                text='Name an NPC like "Orc [2-5]" to add several at once (Orc 2, Orc 3, Orc 4, Orc 5).'
              />
            }
          </span>
          <input
            #nameInput
            maxlength="50"
            aria-label="Name"
            [value]="label()"
            [attr.aria-describedby]="isGm() && type() === 'NPC' ? 'npc-range-info' : null"
            (input)="label.set(inputValue($event))"
            (keydown.enter)="canSubmit() && submit()"
          />
        </label>
        @if (isGm() && type() === 'PC') {
          <label class="field"
            >Controlled by
            <select (change)="owner.set(selectValue($event))">
              <option value="" [selected]="ownerChoice() === ''">Nobody (GM only)</option>
              @for (p of players(); track p.id) {
                <option [value]="p.id" [selected]="ownerChoice() === p.id">
                  {{ p.displayName }}
                </option>
              }
            </select>
          </label>
        }
        <label class="field"
          >Description
          <textarea
            rows="4"
            maxlength="2000"
            [value]="description()"
            (input)="description.set(inputValue($event))"
          ></textarea>
        </label>
        <app-image-color-selector
          imageType="TOKEN"
          imageTitle="Image (optional)"
          colorTitle="Shown with the initials when the token has no image"
          [showImage]="isGm()"
          [loadImages]="loadTokenImages()"
          [imageUrl]="imageUrl()"
          [resetKey]="resetKey()"
          [color]="color()"
          (fileChosen)="image = $event; imageId = null"
          (imageChosen)="imageId = $event.id; image = null"
          (colorChange)="color.set($event)"
        />
        @if (!isGm()) {
          <p class="hint">The token is yours: only you (and the game master) can move it.</p>
        }
        @if (!importing()) {
          <div class="sheet-row">
            @if (sheetName(); as file) {
              <span class="sheet">Sheet: {{ file }}</span>
              <button type="button" class="small" (click)="clearSheet()">Remove sheet</button>
            } @else {
              <span class="hint">Or give it a sheet file:</span>
              <button
                type="button"
                class="small"
                title="Give the new PC/NPC (each of them, for a range) the stats, skills and HP of a sheet file (YAML)"
                (click)="sheetFile.click()"
              >
                Upload sheet
              </button>
            }
            <input
              #sheetFile
              type="file"
              accept=".yaml,.yml,application/yaml,text/yaml"
              hidden
              (change)="sheetChosen($event)"
            />
          </div>
        }
        <div class="actions">
          <button type="button" (click)="cancelled.emit()">Cancel</button>
          <button type="button" class="primary" [disabled]="!canSubmit()" (click)="submit()">
            Add to board
          </button>
        </div>
      </fieldset>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
      margin: 0.2rem 0 0;
      padding: var(--space-sm) var(--space-sm);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }
    legend.title {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 600;
    }
    .problems {
      margin: 0;
      padding-left: var(--space-lg);
      color: var(--error);
      font-size: var(--text-sm);
    }
    .sheet {
      margin: 0;
      font-size: var(--text-sm);
      overflow-wrap: anywhere;
    }
    .sheet-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
    }
    .sheet-row .hint {
      margin: 0;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-sm);
    }
    textarea {
      resize: vertical;
      font-family: inherit;
    }
  `,
})
export class AddTokenPanel {
  readonly isGm = input.required<boolean>();
  readonly players = input.required<readonly Participant[]>();
  /** Tokens on other maps that are not already on this one (GM only). */
  readonly importable = input<readonly ImportableToken[]>([]);
  /** Loads the campaign's token images on demand, for reusing an existing picture. */
  readonly loadTokenImages = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  /** Builds the URL for an image's bytes, for the picture search thumbnails. */
  readonly imageUrl = input<ImageUrlBuilder>(() => '');
  readonly tokenAdded = output<NewToken>();
  /** The ids of the tokens the GM chose to copy onto this map. */
  readonly tokensImported = output<string[]>();
  /** Cancel was pressed: the form is to close without adding anything. */
  readonly cancelled = output<void>();

  protected readonly chosen = signal(new Set<string>());

  protected toggle(id: string, on: boolean): void {
    this.chosen.update((set) => {
      const next = new Set(set);
      if (on) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected importChosen(): void {
    const ids = [...this.chosen()];
    if (ids.length) {
      this.tokensImported.emit(ids);
      this.chosen.set(new Set());
    }
  }

  /**
   * Set by the New PC, New NPC and Copy from map buttons; each press is a new object, so pressing the same button again
   * counts.
   */
  readonly start = input<NewTokenStart | null>(null);

  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  /** Copying tokens from other maps instead of adding a new one (GM only). */
  protected readonly copying = computed(() => this.isGm() && this.start()?.mode === 'COPY');
  /** Adding PCs/NPCs from a sheet file, chosen with the Import button. */
  protected readonly importing = computed(() => this.start()?.mode === 'IMPORT');
  /** The type to add, from the button that opened the form; going to copy and back keeps the one before. */
  protected readonly type = linkedSignal<{ mode: NewTokenMode } | null, TokenType>({
    source: this.start,
    computation: (start, previous) =>
      start?.mode === 'PC' || start?.mode === 'NPC' ? start.mode : (previous?.value ?? 'PC'),
  });
  /**
   * The sheet read from the imported or uploaded file, and the file's name; every token added gets a copy of it.
   */
  protected readonly sheet = signal<SheetInput | null>(null);
  protected readonly sheetName = signal<string | null>(null);
  protected readonly importProblems = signal<string[]>([]);
  /** What the sheet file had that could not be used. */
  protected readonly sheetIgnored = signal<string[]>([]);
  protected readonly label = signal('');
  protected readonly description = signal('');
  /** New tokens start with the first color of the token palette. */
  protected readonly color = signal(inject(SettingsService).tokenPaletteColors()[0]);
  /** null = untouched: default to the first player; '' = the GM explicitly chose "nobody". */
  protected readonly owner = linkedSignal<NewTokenStart | null, string | null>({
    source: this.start,
    computation: (start, previous) => start?.owner ?? previous?.value ?? null,
  });
  protected readonly ownerChoice = computed(() => this.owner() ?? this.players()[0]?.id ?? '');

  /** A new picture to upload, or an existing token image to reuse; only one is kept at a time (GM only). */
  protected image: File | null = null;
  protected imageId: string | null = null;
  /** Bumped after each add, so the image selector forgets the name it was showing. */
  protected readonly resetKey = signal(0);
  /** Bumped by every button press and upload, so a file read after another one was chosen is dropped. */
  private reading = 0;

  constructor() {
    // A player cannot choose a type: make sure a leftover GM choice never applies.
    effect(() => {
      if (!this.isGm()) {
        this.type.set('PC');
      }
    });
    effect(() => {
      if (this.start() && !this.copying()) {
        this.nameInput()?.nativeElement.focus();
      }
    });
    effect(() => {
      const start = this.start();
      untracked(() => {
        this.clearSheet();
        if (start?.mode === 'IMPORT' && start.file) {
          void this.readSheet(start.file, true);
        }
      });
    });
  }

  /** Forgets the sheet file, its problems and what it left out. */
  protected clearSheet(): void {
    this.reading++;
    this.sheet.set(null);
    this.sheetName.set(null);
    this.importProblems.set([]);
    this.sheetIgnored.set([]);
  }

  /** Upload sheet: the file's sheet goes with the PC/NPC; its name and description only when none is typed yet. */
  protected sheetChosen(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      this.clearSheet();
      void this.readSheet(file, false);
    }
  }

  /** Reads a sheet file; an imported one also gives the type and name. */
  private async readSheet(file: File, imported: boolean): Promise<void> {
    const reading = ++this.reading;
    const read = sheetFromYaml(await file.text());
    if (reading !== this.reading) {
      return; // another button was pressed or file chosen meanwhile
    }
    if (!read.ok) {
      this.importProblems.set(read.problems);
      return;
    }
    if (imported && read.type) {
      this.type.set(this.isGm() ? read.type : 'PC');
    }
    if (read.name && (imported || !this.label().trim())) {
      this.label.set(read.name);
    }
    if (read.sheet.description && (imported || !this.description().trim())) {
      this.description.set(read.sheet.description);
    }
    this.sheet.set(read.sheet);
    this.sheetName.set(file.name);
    this.sheetIgnored.set(
      imported && !this.isGm() && read.type === 'NPC'
        ? ['type NPC (players add PCs)', ...read.ignored]
        : read.ignored,
    );
  }

  /** Whether Add to board (or Enter in the name) adds: a name is typed, and an import has read its sheet. */
  protected readonly canSubmit = computed(
    () => !!this.label().trim() && (!this.importing() || !!this.sheet()),
  );

  protected submit(): void {
    const gm = this.isGm();
    this.tokenAdded.emit({
      type: gm ? this.type() : 'PC',
      label: this.label().trim(),
      description: this.description().trim() || null,
      color: this.color(),
      ownerParticipantId:
        gm && this.type() === 'PC' && this.ownerChoice() ? this.ownerChoice() : null,
      image: gm ? this.image : null,
      imageId: gm ? this.imageId : null,
      sheet: this.sheet(),
    });
    this.label.set('');
    this.description.set('');
    this.image = null;
    this.imageId = null;
    this.resetKey.update((n) => n + 1);
  }

  protected inputValue(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  protected selectValue(event: Event): string {
    return (event.target as HTMLSelectElement).value;
  }
}
