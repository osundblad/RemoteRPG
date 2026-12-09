import { ColorPicker } from '../board/color-picker';
import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { TabPanel, Tabs } from '../ui/tabs';
import { downloadBlob, safeFileName } from '../core/download';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { blockSpot, objectRect, placementAreas } from '../board/placement-areas';
import { BoardStore } from '../core/board.store';
import { ObjectCommands } from '../core/commands/object-commands';
import { tabParticipant } from '../core/tab-login';
import { uploadFailure } from '../core/upload-failure';
import { isRecord } from '../core/plain-values';
import { readJson, writeJson } from '../core/storage';
import { random } from '../objects/noise';
import {
  Field,
  GeneratorId,
  numberSetting,
  ObjectGenerator,
  randomized,
  SelectOption,
  Settings,
  SettingValue,
  SliderField,
} from '../objects/object-generator';
import { BuildingDesign, designText, rooms } from '../objects/building-design';
import { BuildingDesigner, CANVAS_PX } from '../objects/building-designer';
import { frameWithRoom, tokenStart, tokenWithin } from '../objects/sample-token';
import { Point } from '../objects/shapes';
import { designFrame } from '../objects/plan-view';
import { fittedFrame, ObjectRenderer, viewedFrame } from '../objects/object-renderer';
import { FITTED, resizedView, sameView, View } from '../ui/pan-zoom';
import { designFromGenerated, designOf, WALLS } from '../objects/buildings';
import { DetailSlider } from '../objects/detail-slider';
import { UprightSlider } from '../objects/upright-slider';
import { ObjectPreview } from '../objects/object-preview';
import {
  buildArchive,
  generatorOf,
  GENERATORS,
  SetItem,
  specOf,
  wallsOf,
} from '../objects/objects-archive';
import { Icon } from '../ui/icon';
import { Menu, MenuItem } from '../ui/menu';
import { ObjectGeneratorAbout } from './object-generator-about';
import { LockToggle } from '../ui/lock-toggle';
import { PageHeader } from '../ui/page-header';
import { PanelResizer } from '../ui/panel-resizer';
import { SECTION_HEADING_STYLES } from './page-styles';
import { checkedOf, valueOf } from '../ui/dom-events';
import { MAX_SET, migrated, Saved, usable } from './object-generator-saved';

/** How many pixels across the big picture of the object is drawn. */
const PICTURE_PX = 720;
/** Where the page keeps its settings and the set being made, in this browser only. */
const STORAGE_KEY = 'rrpg.objectGenerator';
/** Where the set's width, as dragged, is kept: apart from what is being made, which is much to write at every move. */
const SET_WIDTH_KEY = 'rrpg.objectGenerator.setWidth';
/** The width, in pixels, the set starts at and may be dragged between; the generator has the rest of the window. */
export const SET_WIDTH = { default: 360, min: 300, max: 560 } as const;

/** The level of detail chosen when none has been: the most detailed the generators draw so far. */
export const DEFAULT_DETAIL = 3;

/** A new design's seed: any 32-bit number. */
function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

function storedSetWidth(): number {
  const width = readJson(SET_WIDTH_KEY, (v: unknown): v is number => typeof v === 'number', NaN);
  return Number.isFinite(width)
    ? Math.min(SET_WIDTH.max, Math.max(SET_WIDTH.min, width))
    : SET_WIDTH.default;
}

function load(): Partial<Saved> {
  return usable(migrated(readJson(STORAGE_KEY, isRecord, {}) as Partial<Saved>));
}

/**
 * Makes map objects at random, standing on its own like the random tables (anyone may use it; nothing is stored on
 * the server): trees, ponds, pools, furniture, statues, buildings, effects and odds and ends (barrels, chests, firewood, sacks), each with its settings and a design that "New design" rolls again.
 * The objects collected in the set download as a zip, which a GM imports onto a map in the Objects panel; a GM whose
 * tab is in a campaign adds them straight to the map shown on the board.
 */
@Component({
  selector: 'app-object-generator-page',
  imports: [
    ColorPicker,
    TabPanel,
    Tabs,
    PageHeader,
    DetailSlider,
    UprightSlider,
    ObjectPreview,
    Icon,
    RouterLink,
    BuildingDesigner,
    NgTemplateOutlet,
    PanelResizer,
    ObjectGeneratorAbout,
    LockToggle,
    Menu,
    MenuItem,
  ],
  template: `
    <main class="page">
      <app-page-header
        heading="Object generator"
        subtitle="Trees, stones, ponds, pools, furniture, statues, buildings, stairs, effects and barrels, chests, firewood and sacks for your maps, made at random. Download them as a zip and import it in a campaign's Objects panel."
      >
        <button type="button" class="about" (click)="aboutOpen.set(true)">About</button>
      </app-page-header>
      @if (aboutOpen()) {
        <app-object-generator-about (closed)="aboutOpen.set(false)" />
      }
      <p class="hint ready-made">
        Looking for something ready-made? Signed in or in a campaign, browse the
        <a routerLink="/library">image library</a>.
      </p>

      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }

      <div class="layout">
        <section class="maker" aria-label="Make an object">
          <app-tabs
            class="kinds"
            label="Kind of object"
            idPrefix="object"
            look="compact"
            [tabs]="generators"
            [selected]="generatorId()"
            (chosen)="choose($event)"
          />

          <div appTabPanel="object" [tab]="generatorId()" [class.designing]="design()">
            <!-- The settings, and the object they make: beside each other where there is room. -->
            <div class="controls">
              @if (fixedLines().length) {
                <!-- What is made, its kind, shape and size: above the line, never picked at random; its kind and
                   type on a line of their own. -->
                @for (line of fixedLines(); track $index) {
                  <div class="settings">
                    @for (field of line; track field.key) {
                      <ng-container
                        *ngTemplateOutlet="fieldControl; context: { $implicit: field }"
                      />
                    }
                  </div>
                }
                <hr class="divider" />
              }
              <div class="settings">
                @for (group of fieldGroups(); track group.name) {
                  @if (group.name) {
                    <details class="group">
                      <summary>{{ group.name }}</summary>
                      <div class="settings">
                        @for (field of group.fields; track field.key) {
                          <ng-container
                            *ngTemplateOutlet="fieldControl; context: { $implicit: field }"
                          />
                        }
                      </div>
                    </details>
                  } @else {
                    @for (field of group.fields; track field.key) {
                      <ng-container
                        *ngTemplateOutlet="fieldControl; context: { $implicit: field }"
                      />
                    }
                  }
                }
              </div>

              <!-- A setting, at the start of a line if it asks to be. -->
              <ng-template #fieldControl let-field>
                @if (field.newLine) {
                  <div class="new-line">
                    <ng-container
                      *ngTemplateOutlet="lockableControl; context: { $implicit: field }"
                    />
                  </div>
                } @else {
                  <ng-container
                    *ngTemplateOutlet="lockableControl; context: { $implicit: field }"
                  />
                }
              </ng-template>

              <!-- A setting, with its lock beside it where Randomize may change it. -->
              <ng-template #lockableControl let-field>
                @if (lockable(field)) {
                  <div class="lockable">
                    <ng-container *ngTemplateOutlet="control; context: { $implicit: field }" />
                    <app-lock-toggle
                      [locked]="isLocked(field)"
                      [label]="field.label"
                      (toggled)="toggleLock(field)"
                    />
                  </div>
                } @else {
                  <ng-container *ngTemplateOutlet="control; context: { $implicit: field }" />
                }
              </ng-template>

              <ng-template #control let-field>
                @switch (field.type) {
                  @case ('select') {
                    @if (pictured(field)) {
                      <div class="icon-select" [title]="field.title ?? ''">
                        <span>{{ field.label }}</span>
                        <app-menu
                          [label]="chosen(field)?.label ?? ''"
                          [icon]="chosen(field)?.icon ?? null"
                          [title]="field.label + ': ' + (chosen(field)?.label ?? '')"
                          align="start"
                        >
                          @for (option of options(field); track option.value) {
                            <button
                              appMenuItem
                              [attr.aria-current]="
                                option.value === settings()[field.key] ? 'true' : null
                              "
                              (click)="set(field, option.value)"
                            >
                              @if (option.icon) {
                                <app-icon [name]="option.icon" [size]="28" />
                              }
                              {{ option.label }}
                            </button>
                          }
                        </app-menu>
                      </div>
                    } @else {
                      <label [title]="field.title ?? ''">
                        {{ field.label }}
                        <select [name]="field.key" (change)="set(field, valueOf($event))">
                          @for (option of options(field); track option.value) {
                            <option
                              [value]="option.value"
                              [selected]="option.value === settings()[field.key]"
                            >
                              {{ option.label }}
                            </option>
                          }
                        </select>
                      </label>
                    }
                  }
                  @case ('number') {
                    <label [title]="field.title ?? ''">
                      {{ field.label }}
                      <input
                        type="number"
                        [name]="field.key"
                        [min]="bounds(field).min"
                        [max]="bounds(field).max"
                        [step]="bounds(field).step"
                        [value]="settings()[field.key]"
                        (change)="setNumber(field, $event)"
                      />
                    </label>
                  }
                  @case ('checkbox') {
                    <label class="check" [title]="field.title ?? ''">
                      <input
                        type="checkbox"
                        [name]="field.key"
                        [checked]="settings()[field.key] === true"
                        (change)="set(field, checkedOf($event))"
                      />
                      {{ field.label }}
                    </label>
                  }
                  @case ('color') {
                    <label [title]="field.title ?? ''">
                      {{ field.label }}
                      <app-color-picker
                        [name]="field.key"
                        [color]="colorOf(field)"
                        (colorChange)="set(field, $event)"
                      />
                    </label>
                  }
                  @case ('text') {
                    <label [title]="field.title ?? ''">
                      {{ field.label }}
                      <input
                        type="text"
                        [name]="field.key"
                        [attr.maxlength]="maxLengthOf(field)"
                        [value]="settings()[field.key] ?? ''"
                        (input)="set(field, valueOf($event))"
                      />
                    </label>
                  }
                }
              </ng-template>

              @if (generatorId() === 'building') {
                @if (design(); as d) {
                  <app-building-designer
                    [design]="d"
                    [wallFloor]="wallFloor()"
                    [(view)]="planView"
                    (changed)="setDesign($event)"
                    (dropped)="dropDesign()"
                  />
                } @else {
                  <button
                    type="button"
                    class="design"
                    title="Draw the building's shape, rooms, doors and windows yourself"
                    (click)="startDesign()"
                  >
                    <app-icon name="walls" [size]="16" /> Design the building
                  </button>
                }
              }
            </div>
            <div class="result">
              @if (pictureFields().length) {
                <div class="shown">
                  @for (field of pictureFields(); track field.key) {
                    <ng-container *ngTemplateOutlet="fieldControl; context: { $implicit: field }" />
                  }
                </div>
              }
              <div class="preview">
                <div class="sliders">
                  @if ((generator().detailLevels ?? 1) > 1) {
                    <app-detail-slider
                      [levels]="generator().detailLevels ?? 1"
                      [value]="shownDetail()"
                      (valueChange)="setDetail($event)"
                    />
                  }
                  @for (field of sliderFields(); track field.key) {
                    <div class="slider">
                      <app-upright-slider
                        [name]="field.key"
                        [label]="field.label"
                        [min]="field.min"
                        [max]="field.max"
                        [value]="sliderValue(field)"
                        [top]="field.top"
                        [bottom]="field.bottom"
                        [hint]="field.title ?? ''"
                        (valueChange)="set(field, $event)"
                      />
                      @if (lockable(field)) {
                        <app-lock-toggle
                          [locked]="isLocked(field)"
                          [label]="field.label"
                          (toggled)="toggleLock(field)"
                        />
                      }
                    </div>
                  }
                </div>
                <div class="picture">
                  <app-object-preview
                    [item]="current()"
                    [size]="pictureSize"
                    [zoomable]="true"
                    [view]="pictureView()"
                    (viewChange)="setPictureView($event)"
                    [frame]="frame()"
                    [token]="token()"
                    (tokenMoved)="tokenAt.set($event)"
                  />
                  <div class="caption">
                    <p class="hint">{{ sizeText(current()) }}</p>
                    @if (aboutShown(); as about) {
                      <p class="about-shown" aria-live="polite">{{ about }}</p>
                    }
                    @if (token()) {
                      <p class="hint">Drag the PC under it to try it.</p>
                    }
                    <button
                      type="button"
                      class="fit"
                      aria-label="Fit the picture"
                      title="Show the whole picture again"
                      [disabled]="pictureFitted()"
                      (click)="setPictureView(fitted)"
                    >
                      <app-icon name="fit-view" [size]="18" />
                    </button>
                  </div>
                </div>
              </div>

              <div class="buttons">
                <button
                  type="button"
                  title="The same settings, drawn differently"
                  (click)="seed.set(nextSeed())"
                >
                  <app-icon name="dice" [size]="16" /> New design
                </button>
                @if (generator().randomizable) {
                  <button
                    type="button"
                    title="Picks every setting below the line at random, but those locked"
                    (click)="randomize()"
                  >
                    <app-icon name="swap" [size]="16" /> Randomize
                  </button>
                }
                <button
                  type="button"
                  class="primary"
                  [disabled]="items().length >= maxSet"
                  (click)="add()"
                >
                  Add to the set
                </button>
              </div>
            </div>
          </div>
        </section>

        <app-panel-resizer
          side="right"
          label="Resize the set"
          [(width)]="setWidth"
          [min]="setWidths.min"
          [max]="setWidths.max"
          [defaultWidth]="setWidths.default"
        />

        <section class="set" aria-labelledby="set-heading" [style.--set-width.px]="setWidth()">
          <h2 id="set-heading">The set ({{ items().length }})</h2>
          @if (items().length === 0) {
            <p class="hint">
              Objects you add are listed here, to
              {{ canAddToMap() ? 'add to the map or' : '' }} download together as one zip file.
            </p>
          } @else {
            <ul>
              @for (item of items(); track item.id) {
                <li>
                  <button
                    type="button"
                    class="thumb"
                    [attr.aria-label]="'Open ' + item.name + ' in the generator'"
                    title="Open in the generator, to make another like it"
                    (click)="open(item)"
                  >
                    <app-object-preview [item]="item" [size]="64" />
                  </button>
                  <span class="about">
                    <input
                      maxlength="50"
                      [attr.aria-label]="'Name of ' + item.name"
                      [title]="item.name"
                      [value]="item.name"
                      (change)="rename(item, $event)"
                    />
                    <span class="hint">{{ sizeText(item) }}</span>
                  </span>
                  <button
                    type="button"
                    class="trash"
                    [attr.aria-label]="'Remove ' + item.name"
                    title="Remove from the set"
                    (click)="remove(item)"
                  >
                    <app-icon name="trash" [size]="16" />
                  </button>
                </li>
              }
            </ul>
          }
          <label>
            File name
            <input
              name="fileName"
              maxlength="60"
              [value]="fileName()"
              (change)="fileName.set(valueOf($event)); save()"
            />
          </label>
          <div class="buttons">
            <button
              type="button"
              [class.primary]="!canAddToMap()"
              [disabled]="items().length === 0 || busy() !== null"
              (click)="download()"
            >
              {{ busy() === 'zip' ? 'Drawing...' : 'Download zip' }}
            </button>
            @if (canAddToMap()) {
              <button
                type="button"
                class="primary"
                [disabled]="items().length === 0 || busy() !== null || !map()"
                [title]="addToMapTitle()"
                (click)="addToMap()"
              >
                {{ busy() === 'map' ? 'Adding...' : 'Add to Map' }}
              </button>
            }
            @if (items().length) {
              <button type="button" (click)="clear()">Empty the set</button>
            }
          </div>
          @if (addedNote(); as note) {
            <p class="hint added" role="status">{{ note }}</p>
          }
          <p class="hint">
            @if (canAddToMap()) {
              <strong>Add to Map</strong> places the objects, hidden, in the Objects area of the map
              shown on the board.
            }
            In a campaign, a GM imports the zip with <strong>Import objects (zip)</strong> in the
            Objects panel: the objects are placed, hidden, where the GM is looking, and their
            pictures go into the image library.
          </p>
        </section>
      </div>
    </main>
  `,
  styles: [
    SECTION_HEADING_STYLES,
    `
      /* As wide as the window: the set as wide as it was dragged, the generator the rest of it. */
      main {
        --page-width: 100vw;
      }
      /* Some room between the pointer to the library and the generator under it. */
      .ready-made {
        margin-bottom: var(--space-xl);
      }
      .layout {
        display: flex;
        align-items: flex-start;
      }
      app-panel-resizer {
        align-self: stretch;
        margin: 0 var(--space-md);
        border-radius: var(--radius-sm);
      }
      section {
        padding: var(--space-lg);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        background: var(--panel);
      }
      .maker {
        flex: 1 1 0;
        min-width: 520px;
      }
      .set {
        box-sizing: border-box;
        flex: 0 1 var(--set-width);
        min-width: 300px;
      }
      /* A narrow window: the set under the generator, with nothing to drag. */
      @media (max-width: 900px) {
        .layout {
          flex-direction: column;
          align-items: stretch;
          gap: var(--space-xl);
        }
        .maker {
          flex: none;
          min-width: 0;
        }
        .set {
          flex: none;
        }
        app-panel-resizer {
          display: none;
        }
      }
      /* Wrapped by the room there is, which the divider changes as well as the window: side by side, or stacked. */
      #object-panel {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--space-md) var(--space-xl);
      }
      .controls {
        flex: 2 1 320px;
        min-width: 0;
      }
      /* Stays in sight while the settings beside it scroll. */
      .result {
        position: sticky;
        top: var(--space-md);
        flex: 3 1 380px;
        min-width: 0;
        /* As large as leaves room for the sliders under it and the buttons in the window. */
        --picture-most: min(640px, max(320px, 100dvh - 30rem));
      }
      /* Which view is shown, above the picture. */
      .shown {
        max-width: var(--picture-most);
        margin: 0 auto var(--space-md);
      }
      .shown label {
        flex-direction: row;
        align-items: center;
        gap: var(--space-sm);
      }
      .shown select {
        flex: 1;
        min-width: 0;
      }
      /*
       * A building being designed: its settings over both, then the plan and the picture as large as each other (twice
       * the plan's most, and the gap) and side by side where there is room. Their rows are shared: the tools and which
       * view is shown; the plan and the picture; then what is under them.
       */
      #object-panel.designing {
        display: grid;
        grid-template-columns: repeat(
          auto-fit,
          minmax(min(100%, max(360px, 50% - var(--space-xl))), 1fr)
        );
        max-width: calc(1024px + var(--space-xl));
      }
      .designing .controls {
        display: contents;
      }
      .designing .controls > .settings {
        grid-column: 1 / -1;
        margin: 0;
      }
      .designing .result {
        position: static;
        display: grid;
        grid-row: span 4;
        grid-template-rows: subgrid;
        /* As large as the plan. */
        --picture-most: 512px;
      }
      .designing .shown,
      .designing .buttons {
        align-self: end;
        margin: 0;
      }
      .designing .preview,
      .designing .picture {
        display: contents;
      }
      .designing app-object-preview,
      .designing .caption {
        max-width: var(--picture-most);
      }
      .kinds {
        margin-bottom: var(--space-md);
      }
      .settings {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
        gap: var(--space-sm) var(--space-md);
        margin-bottom: var(--space-md);
      }
      label {
        display: flex;
        flex-direction: column;
        gap: var(--space-2xs);
        font-size: var(--text-sm);
      }
      .new-line {
        grid-column-start: 1;
        display: flex;
        flex-direction: column;
      }
      label.check {
        flex-direction: row;
        align-items: center;
        gap: var(--space-xs);
      }
      /* A choice with pictures: its name above a menu button as wide as a select, the pictures in the list. */
      .icon-select {
        display: flex;
        flex-direction: column;
        gap: var(--space-2xs);
        font-size: var(--text-sm);
      }
      /* The menu's own button is not this page's element. */
      .icon-select app-menu,
      .icon-select ::ng-deep .menu-trigger {
        width: 100%;
      }
      .icon-select ::ng-deep .menu-chevron {
        margin-left: auto;
      }
      .icon-select [role='menuitem'][aria-current='true'] {
        background: var(--tint);
        font-weight: 600;
      }
      /* A setting with its lock beside it. */
      .lockable {
        display: flex;
        align-items: flex-end;
        gap: var(--space-2xs);
      }
      .lockable > label {
        flex: 1;
        min-width: 0;
      }
      .lockable > label.check {
        align-self: center;
      }
      .slider {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-xs);
      }
      hr.divider {
        border: 0;
        border-top: 1px solid var(--border);
        margin: 0 0 var(--space-md);
      }
      /* A group of settings, folded away until opened, across the whole width. */
      details.group {
        grid-column: 1 / -1;
        font-size: var(--text-sm);
      }
      details.group summary {
        cursor: pointer;
        font-weight: 600;
      }
      details.group .settings {
        margin: var(--space-xs) 0 0;
        padding-left: var(--space-md);
      }
      /* The sliders beside the picture, or under it where they would leave it little room. */
      .preview {
        display: flex;
        flex-wrap: wrap-reverse;
        align-items: stretch;
        justify-content: center;
        gap: var(--space-md);
      }
      .sliders {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: var(--space-md);
      }
      .sliders > * {
        max-height: 360px;
      }
      .sliders:empty {
        display: none;
      }
      .picture {
        flex: 1 1 360px;
        max-width: var(--picture-most);
        text-align: center;
      }
      .caption p {
        margin: var(--space-2xs) 0;
        font-size: var(--text-sm);
      }
      .design {
        margin-top: var(--space-md);
      }
      .buttons {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-sm);
        margin: var(--space-md) 0;
      }
      ul {
        list-style: none;
        margin: 0 0 var(--space-md);
        padding: 0;
      }
      li {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
        padding: var(--space-xs) 0;
        border-bottom: 1px solid var(--border);
      }
      .thumb {
        padding: 0;
        border: none;
        background: none;
        cursor: pointer;
      }
      li .about {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--space-2xs);
        min-width: 0;
      }
      .set input {
        min-width: 0;
      }
    `,
  ],
})
export class ObjectGeneratorPage {
  protected readonly generators = GENERATORS;
  protected readonly maxSet = MAX_SET;
  private readonly renderer = inject(ObjectRenderer);
  private readonly saved = load();
  private readonly store = inject(BoardStore);
  private readonly objectCommands = inject(ObjectCommands);

  /** Whether the set can go straight to a map: this is a GM, in a campaign in this tab. */
  protected readonly canAddToMap = this.store.isGm;
  /** The map shown on the board, where the set goes; null while the board loads. */
  protected readonly map = this.store.activeMap;
  protected readonly addToMapTitle = computed(() => {
    const map = this.map();
    if (!map) {
      return 'The board is still loading';
    }
    const count = this.items().length;
    return count === 0
      ? 'Add objects to the set first'
      : `Add ${count === 1 ? 'it' : `all ${count}`} to ${map.name}, the map shown on the board`;
  });

  /** The set's width, as dragged; remembered in this browser. */
  protected readonly setWidths = SET_WIDTH;
  protected readonly setWidth = signal(storedSetWidth());

  protected readonly generatorId = signal<GeneratorId>(this.saved.generator ?? 'tree');
  private readonly settingsBy = signal<Partial<Record<GeneratorId, Settings>>>(
    this.saved.settings ?? {},
  );
  protected readonly seed = signal(newSeed());
  protected readonly items = signal<SetItem[]>(
    Array.isArray(this.saved.items) ? this.saved.items : [],
  );
  protected readonly fileName = signal(this.saved.fileName ?? 'Objects');
  /** The level of detail chosen for the generators that have more than one. */
  protected readonly detail = signal(
    Number.isInteger(this.saved.detail) && this.saved.detail! >= 1
      ? this.saved.detail!
      : DEFAULT_DETAIL,
  );
  /** What the set is being drawn for, if it is: the zip to download, or the map. */
  protected readonly busy = signal<'zip' | 'map' | null>(null);
  protected readonly error = signal<string | null>(null);
  /** The settings locked against Randomize, by generator: their keys. */
  protected readonly locks = signal<Partial<Record<GeneratorId, string[]>>>(this.saved.locks ?? {});
  /** Whether the About dialog, crediting the projects the objects are ported from, is open. */
  protected readonly aboutOpen = signal(false);
  private counter = 0;
  /** What was added to the map last, to say so; forgotten when the set changes. */
  protected readonly addedNote = linkedSignal<readonly SetItem[], string | null>({
    source: this.items,
    computation: () => null,
  });

  constructor() {
    effect(() => writeJson(SET_WIDTH_KEY, this.setWidth()));
    // This page is open to everybody, so nothing has restored the login after a reload; a tab in no campaign stays so.
    if (tabParticipant()) {
      void this.store.restore();
    }
  }

  protected readonly generator = computed<ObjectGenerator>(() => generatorOf(this.generatorId()));
  /** The chosen level of detail as the current generator draws it: no more than the levels it has. */
  protected readonly shownDetail = computed(() =>
    Math.min(this.detail(), this.generator().detailLevels ?? 1),
  );
  /** The chosen generator's settings: its defaults, with what was changed. */
  protected readonly settings = computed<Settings>(() => ({
    ...this.generator().defaults,
    ...this.settingsBy()[this.generatorId()],
    ...(this.generator().detailLevels ? { detail: this.shownDetail() } : {}),
  }));
  protected readonly visibleFields = computed(() =>
    this.generator().fields.filter((field) => !field.showIf || field.showIf(this.settings())),
  );
  /**
   * The chosen generator's fields shown among the settings (not its sliders), by their {@link Field.group}, the groups
   * in the order of their first field; the fields of no group (named '') are shown as they are.
   */
  protected readonly fieldGroups = computed(() => {
    const groups = new Map<string, Field[]>();
    const fixedApart = this.generator().randomizable;
    for (const field of this.visibleFields()) {
      if (field.type !== 'slider' && !field.abovePicture && !(fixedApart && field.fixed)) {
        const name = field.group ?? '';
        groups.set(name, [...(groups.get(name) ?? []), field]);
      }
    }
    return [...groups].map(([name, fields]) => ({ name, fields }));
  });
  /**
   * The settings that say what is made (kind, shape, size), above a line, in a generator that offers Randomize, the
   * leading ones (kind, type) apart from the rest; none in the others, which show their settings as they are.
   */
  protected readonly fixedLines = computed(() => {
    if (!this.generator().randomizable) {
      return [];
    }
    const fixed = this.visibleFields().filter((field) => field.fixed && field.type !== 'slider');
    return [fixed.filter((field) => field.leading), fixed.filter((field) => !field.leading)].filter(
      (line) => line.length > 0,
    );
  });
  /** The chosen generator's settings that say which view is shown, above the picture. */
  protected readonly pictureFields = computed(() =>
    this.visibleFields().filter((field) => field.abovePicture),
  );
  /** The chosen generator's sliders, shown beside the preview rather than among the other settings. */
  protected readonly sliderFields = computed(() =>
    this.visibleFields().filter((field): field is SliderField => field.type === 'slider'),
  );
  /** The building drawn in the designer, when the Buildings tab has one. */
  protected readonly design = computed(() =>
    this.generatorId() === 'building' ? designOf(this.settings()) : null,
  );
  /** How the designer's plan is zoomed and moved; the picture follows it while designing. */
  protected readonly planView = signal<View>(FITTED);
  /** How the picture of a generated object is zoomed and moved, in its pixels. */
  private readonly objectView = signal<View>(FITTED);
  protected readonly pictureSize = PICTURE_PX;
  protected readonly fitted = FITTED;
  /** Whether the object is layered, a picture over the tokens too: a sample PC then shows how it looks. */
  private readonly layered = computed(() => specOf(this.current()).overhead);
  /**
   * What the picture shows, fitted: the designer's whole plan, room for a sample PC beside a layered object, or the
   * object fitted, among a few squares at least for small things.
   */
  private readonly fittedFrame = computed(() => {
    const design = this.design();
    const spec = specOf(this.current());
    return design
      ? designFrame(design)
      : this.layered()
        ? frameWithRoom(spec)
        : fittedFrame(spec, this.generator().previewSquares);
  });
  /** How the picture is zoomed and moved: while designing, as the plan (on a canvas of another size). */
  protected readonly pictureView = computed(() =>
    this.design() ? resizedView(this.planView(), PICTURE_PX / CANVAS_PX) : this.objectView(),
  );
  protected readonly pictureFitted = computed(() => sameView(this.pictureView(), FITTED));
  /** What the picture shows, as zoomed and moved. */
  protected readonly frame = computed(() =>
    viewedFrame(this.fittedFrame(), this.pictureView(), PICTURE_PX),
  );
  /** Where the sample PC was dragged, in squares from the object's middle; null until it is, beside the object. */
  protected readonly tokenAt = signal<Point | null>(null);
  /**
   * Where the sample PC is, within what the picture shows fitted (zoomed in, it may be out of sight); null unless the
   * object is layered.
   */
  protected readonly token = computed(() =>
    this.layered()
      ? tokenWithin(this.tokenAt() ?? tokenStart(specOf(this.current())), this.fittedFrame())
      : null,
  );
  /** What the view shown is for. */
  protected readonly aboutShown = computed(() =>
    this.pictureFields()
      .flatMap((field) =>
        (field.type === 'select' ? field.options : []).filter(
          (option) => option.value === this.settings()[field.key],
        ),
      )
      .map((option) => option.about)
      .join(' '),
  );
  /** The floor the chosen walls give rooms left "as the walls". */
  protected readonly wallFloor = computed(
    () => (WALLS[String(this.settings()['walls'])] ?? WALLS['wood']).floor,
  );
  /** The object being made, as it would be added. */
  protected readonly current = computed<SetItem>(() => ({
    id: 'current',
    generator: this.generatorId(),
    settings: this.settings(),
    seed: this.seed(),
    name: this.generator().spec(this.settings()).name,
  }));

  protected choose(id: GeneratorId): void {
    this.generatorId.set(id);
    this.showAnew();
    this.save();
  }

  /** Another kind of object: its picture whole, the sample PC beside it. */
  private showAnew(): void {
    this.objectView.set(FITTED);
    this.tokenAt.set(null);
  }

  /** The picture zoomed or moved: while designing, the plan with it. */
  protected setPictureView(view: View): void {
    if (this.design()) {
      this.planView.set(resizedView(view, CANVAS_PX / PICTURE_PX));
    } else {
      this.objectView.set(view);
    }
  }

  /** A color setting's value, for its picker: black when it holds no color. */
  protected colorOf(field: Field): string {
    const value = this.settings()[field.key];
    return typeof value === 'string' ? value : '#000000';
  }

  protected set(field: Field, value: SettingValue): void {
    this.setKey(field.key, value);
  }

  private setKey(key: string, value: SettingValue): void {
    const id = this.generatorId();
    const generator = this.generator();
    this.settingsBy.update((all) => {
      const changed = { ...all[id], [key]: value };
      // The settings that follow from this one, such as a preset's values, change with it.
      return {
        ...all,
        [id]: generator.adjust
          ? generator.adjust(key, { ...generator.defaults, ...changed })
          : changed,
      };
    });
    this.save();
  }

  /**
   * Starts designing the building from the house shown: its rectangle, door and windows, seen from inside, where the
   * rooms show.
   */
  protected startDesign(): void {
    this.setKey('design', designText(designFromGenerated(this.settings(), this.seed())));
    if (this.settings()['view'] === 'roof') {
      this.setKey('view', 'inside');
    }
  }

  protected setDesign(design: BuildingDesign): void {
    this.setKey('design', designText(design));
  }

  /** Back to a house drawn at random from its width and depth. */
  protected dropDesign(): void {
    this.setKey('design', '');
    this.planView.set(FITTED);
  }

  /** The most characters a text field takes. */
  protected maxLengthOf(field: Field): number | null {
    return field.type === 'text' ? field.maxLength : null;
  }

  protected setNumber(field: Field, event: Event): void {
    const value = Number(valueOf(event));
    if (field.type === 'number' && Number.isFinite(value)) {
      this.set(field, Math.max(field.min, Math.min(field.max, value)));
    }
  }

  /** Whether Randomize may change the field, so it has a lock: in a generator with Randomize, and not fixed. */
  protected lockable(field: Field): boolean {
    return !!this.generator().randomizable && !field.fixed;
  }

  protected isLocked(field: Field): boolean {
    return (this.locks()[this.generatorId()] ?? []).includes(field.key);
  }

  /** Locks the field against Randomize, or opens it again. */
  protected toggleLock(field: Field): void {
    const id = this.generatorId();
    this.locks.update((all) => {
      const keys = all[id] ?? [];
      return {
        ...all,
        [id]: keys.includes(field.key) ? keys.filter((k) => k !== field.key) : [...keys, field.key],
      };
    });
    this.save();
  }

  /** Picks every setting below the line at random, but those locked; the design (seed) stays. */
  protected randomize(): void {
    const id = this.generatorId();
    const generator = this.generator();
    const locked = new Set(this.locks()[id] ?? []);
    this.settingsBy.update((all) => ({
      ...all,
      [id]: randomized(generator, { ...generator.defaults, ...all[id] }, locked, Math.random),
    }));
    this.save();
  }

  /** A seed for the next design: random, but never the same as the current one. */
  protected nextSeed(): number {
    const seed = newSeed();
    return seed === this.seed() ? (seed + 1) >>> 0 : seed;
  }

  protected add(): void {
    if (this.items().length >= MAX_SET) {
      return;
    }
    const item = { ...this.current(), id: `${Date.now()}-${this.counter++}` };
    this.items.update((items) => [...items, item]);
    // The next one comes out different, as one usually wants several trees, not the same one twice.
    this.seed.set((random(item.seed)() * 2 ** 32) >>> 0);
    this.save();
  }

  /** The level of detail chosen with the slider. */
  protected setDetail(level: number): void {
    if (Number.isInteger(level) && level >= 1) {
      this.detail.set(level);
      this.save();
    }
  }

  /** Loads the item's generator, settings, level of detail and design into the maker. */
  protected open(item: SetItem): void {
    const level = Number(item.settings['detail']);
    if (Number.isInteger(level) && level >= 1) {
      this.detail.set(level);
    }
    this.generatorId.set(item.generator);
    this.showAnew();
    this.settingsBy.update((all) => ({ ...all, [item.generator]: { ...item.settings } }));
    this.seed.set(item.seed);
    this.save();
  }

  protected rename(item: SetItem, event: Event): void {
    const name = valueOf(event).trim();
    this.items.update((items) => items.map((i) => (i.id === item.id ? { ...i, name } : i)));
    this.save();
  }

  protected remove(item: SetItem): void {
    this.items.update((items) => items.filter((i) => i.id !== item.id));
    this.save();
  }

  protected clear(): void {
    this.items.set([]);
    this.save();
  }

  protected async download(): Promise<void> {
    await this.working('zip', async () => {
      const file = await this.archive(this.items());
      downloadBlob(file.name, file);
    });
  }

  /** GM: puts the whole set on the map shown on the board, hidden, where its objects area has room. */
  protected async addToMap(): Promise<void> {
    const items = this.items();
    const map = this.map();
    if (!map || items.length === 0) {
      return;
    }
    await this.working('map', async () => {
      const file = await this.archive(items);
      // As the map is now that the pictures are drawn, which may have taken a while.
      const now = this.store.board()?.maps.find((m) => m.id === map.id) ?? map;
      const corner = blockSpot(
        placementAreas(now).object,
        now,
        items.map((item) => {
          const { width, height, round } = specOf(item);
          return { width, height: round ? width : height };
        }),
        now.objects.map(objectRect),
      );
      try {
        await this.objectCommands.importObjects(file, corner.x, corner.y, true, map.id);
      } catch (e) {
        throw new Error(uploadFailure('objects', e), { cause: e });
      }
      const what = items.length === 1 ? specOf(items[0]).name : `${items.length} objects`;
      this.addedNote.set(`Added ${what} to ${now.name}, hidden from the players.`);
    });
  }

  /** Does what the set is drawn for, one thing at a time, and tells what went wrong. */
  private async working(what: 'zip' | 'map', work: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(what);
    this.error.set(null);
    this.addedNote.set(null);
    try {
      await work();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not make the zip file');
    } finally {
      this.busy.set(null);
    }
  }

  /** The zip of the objects, named as asked. */
  private async archive(items: readonly SetItem[]): Promise<File> {
    const archive = await buildArchive(items, (item, part) => this.renderer.png(item, part));
    return new File(
      [archive.slice().buffer as ArrayBuffer],
      `${safeFileName(this.fileName(), 'objects')}.objects.zip`,
      { type: 'application/zip' },
    );
  }

  protected sizeText(item: SetItem): string {
    // Sizes in squares to one decimal: a bed is 0.9 × 2 squares, not 0.9333… × 2.0333….
    const squares = (n: number) => String(Math.round(n * 10) / 10);
    const spec = specOf(item);
    const size = spec.round
      ? `${squares(spec.width)} squares across`
      : `${squares(spec.width)} × ${squares(spec.height)} squares`;
    if (spec.visionLimit !== null) {
      return `${size}, darkness: sees ${spec.visionLimit} ${spec.visionLimit === 1 ? 'square' : 'squares'} in`;
    }
    const parts = [size];
    const design = item.generator === 'building' ? designOf(item.settings) : null;
    if (design) {
      const count = rooms(design).length;
      parts.push(`${count} ${count === 1 ? 'room' : 'rooms'}`);
    }
    if (spec.overhead) {
      parts.push(`${spec.image ? 'roof' : 'all'} over the tokens`);
    }
    const walls = wallsOf(item);
    if (walls.length > 0) {
      // A building's come with doors and windows; a flight of stairs' are walls alone.
      parts.push(
        walls.some((wall) => wall.kind !== 'WALL')
          ? 'with its walls, door and windows on the map'
          : 'with its walls on the map',
      );
    }
    return parts.join(', ');
  }

  /** The choices offered now: those whose condition holds for the settings. */
  protected options(field: Field): readonly SelectOption[] {
    const settings = this.settings();
    return field.type === 'select'
      ? field.options.filter((option) => !option.showIf || option.showIf(settings))
      : [];
  }

  /** Whether the field's choices have pictures, so it is chosen from a menu showing them. */
  protected pictured(field: Field): boolean {
    return field.type === 'select' && field.options.some((option) => option.icon);
  }

  /** The choice made, among those offered; the first offered when none is. */
  protected chosen(field: Field): SelectOption | undefined {
    const offered = this.options(field);
    return offered.find((option) => option.value === this.settings()[field.key]) ?? offered[0];
  }

  /** Where a slider stands: its setting within its ends. */
  protected sliderValue(field: SliderField): number {
    return numberSetting(this.generator(), field.key, this.settings());
  }

  protected bounds(field: Field) {
    return field.type === 'number' ? field : { min: 0, max: 0, step: 1 };
  }

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;

  /**
   * Remembers the settings and the set in this browser, so they are there next time. In a private window or with the
   * storage full the page works without remembering.
   */
  protected save(): void {
    const saved: Saved = {
      generator: this.generatorId(),
      settings: this.settingsBy(),
      items: this.items(),
      fileName: this.fileName(),
      detail: this.detail(),
      locks: this.locks(),
    };
    writeJson(STORAGE_KEY, saved);
  }
}
