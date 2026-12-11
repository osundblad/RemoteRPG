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
  ImportableToken,
  NewTokenMode,
  Participant,
  SheetInput,
  TokenType,
} from '../../core/models';
import { sheetFromYaml } from '../../core/sheet-yaml';
import { SettingsService } from '../../core/settings.service';
import { BoardActions } from '../../pages/board/board-actions';
import { ImageColorSelector } from '../image-color-selector';
import { lengthText } from '../distances';
import { tokenSizeChoices } from '../token-size-choices';
import { InfoTip } from '../../ui/info-tip';
import { SegmentedControl } from '../../ui/segmented-control';
import { StickyActions } from '../../ui/sticky-actions';
import { checkedOf, valueOf } from '../../ui/dom-events';

/**
 * How the token form was opened: the button pressed, the sheet file of an import, and the player a new PC is for (who
 * is then picked under Controlled by).
 */
export interface NewTokenStart {
  mode: NewTokenMode;
  file?: File;
  owner?: string;
}

/**
 * Form for adding a token of the type picked with the New PC or New NPC button. The game master also picks the owner
 * and picture; a player (when the GM allows it) can only name and color a PC token, which the server assigns to them.
 * A sheet file comes with From file beside New PC/NPC (an import: the type, name and sheet from the file), not in
 * this form. Started with Copy from map, the GM gets a list of tokens on other maps to copy onto this one instead.
 */
@Component({
  selector: 'app-add-token-panel',
  imports: [ImageColorSelector, InfoTip, SegmentedControl, StickyActions],
  template: `
    @if (copying()) {
      <fieldset class="import">
        <legend class="title ellipsis">Copy from other maps</legend>
        @for (t of importable(); track t.id) {
          <label class="field check">
            <input
              type="checkbox"
              [checked]="chosen().has(t.id)"
              (change)="toggle(t.id, checkedOf($event))"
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
        <legend class="title ellipsis">New {{ type() }}</legend>
        @if (importProblems().length) {
          <ul class="problems problem" role="alert">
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
              <select (change)="type.set(valueOf($event) === 'NPC' ? 'NPC' : 'PC')">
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
            (input)="label.set(valueOf($event))"
            (keydown.enter)="canSubmit() && submit()"
          />
        </label>
        <div class="field" title="How many squares across each token added is">
          <span
            >Size (squares)
            @if (lengthText(size(), actions.square()); as length) {
              <span class="length">· {{ length }}</span>
            }
          </span>
          <app-segmented-control
            label="Token size"
            [options]="sizeChoices()"
            [value]="size()"
            (picked)="size.set($event)"
          />
        </div>
        @if (isGm() && type() === 'PC') {
          <label class="field"
            >Controlled by
            <select (change)="owner.set(valueOf($event))">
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
            (input)="description.set(valueOf($event))"
          ></textarea>
        </label>
        <app-image-color-selector
          imageType="TOKEN"
          imageTitle="Image (optional)"
          colorTitle="Shown with the initials when the token has no image"
          [showImage]="isGm()"
          [loadImages]="actions.loadTokenImages"
          [imageUrl]="actions.imageUrl"
          [resetKey]="resetKey()"
          [color]="color()"
          (fileChosen)="image = $event; imageId = null"
          (imageChosen)="imageId = $event.id; image = null"
          (colorChange)="color.set($event)"
        />
        @if (!isGm()) {
          <p class="hint">The token is yours: only you (and the game master) can move it.</p>
        }
        <div class="actions" appStickyActions>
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
      margin-top: 0.2rem;
    }
    legend.title {
      max-width: 100%;
      font-weight: 600;
    }
    .problems {
      margin: 0;
      padding-left: var(--space-lg);
    }
    .sheet {
      margin: 0;
      font-size: var(--text-sm);
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-sm);
    }
  `,
})
export class AddTokenPanel {
  readonly isGm = input.required<boolean>();
  readonly players = input.required<readonly Participant[]>();
  /** Tokens on other maps that are not already on this one (GM only). */
  readonly importable = input<readonly ImportableToken[]>([]);
  /**
   * Adds the new PCs/NPCs, copies the tokens the GM chose onto this map, and searches the token images for reusing an
   * existing picture.
   */
  protected readonly actions = inject(BoardActions);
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

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;

  protected importChosen(): void {
    const ids = [...this.chosen()];
    if (ids.length) {
      this.actions.importTokens(ids);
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
  /** How many squares across the tokens added are: 1 again with each button that opens the form. */
  protected readonly size = linkedSignal<NewTokenStart | null, number>({
    source: this.start,
    computation: () => 1,
  });
  /** The sizes to pick from, with how wide each is on this map. */
  protected readonly sizeChoices = computed(() => tokenSizeChoices(this.actions.square()));
  protected readonly lengthText = lengthText;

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
          void this.readSheet(start.file);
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

  /** Reads an imported sheet file: the sheet, and the type, name and description in it. */
  private async readSheet(file: File): Promise<void> {
    const reading = ++this.reading;
    const read = sheetFromYaml(await file.text());
    if (reading !== this.reading) {
      return; // another button was pressed or file chosen meanwhile
    }
    if (!read.ok) {
      this.importProblems.set(read.problems);
      return;
    }
    if (read.type) {
      this.type.set(this.isGm() ? read.type : 'PC');
    }
    if (read.name) {
      this.label.set(read.name);
    }
    if (read.sheet.description) {
      this.description.set(read.sheet.description);
    }
    this.sheet.set(read.sheet);
    this.sheetName.set(file.name);
    this.sheetIgnored.set(
      !this.isGm() && read.type === 'NPC'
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
    void this.actions.addToken({
      type: gm ? this.type() : 'PC',
      label: this.label().trim(),
      description: this.description().trim() || null,
      color: this.color(),
      ownerParticipantId:
        gm && this.type() === 'PC' && this.ownerChoice() ? this.ownerChoice() : null,
      image: gm ? this.image : null,
      imageId: gm ? this.imageId : null,
      sheet: this.sheet(),
      size: this.size(),
    });
    this.label.set('');
    this.description.set('');
    this.image = null;
    this.imageId = null;
    this.resetKey.update((n) => n + 1);
  }
}
