import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ColorPicker } from '../board/color-picker';
import { AdminApiService } from '../core/admin-api.service';
import { AuthService } from '../core/auth.service';
import { BoardStore } from '../core/board.store';
import { downloadBlob, safeFileName } from '../core/download';
import { LibraryApiService } from '../core/library-api.service';
import { LibraryTabLink, tellLibraryTabs } from '../core/library-tab';
import { PictureToolTabLink } from '../core/picture-tool-tab';
import { inTokenMakerTab, tellTokensAdded } from '../core/token-maker-tab';
import { readNumberField } from '../core/number-field';
import { isRecord } from '../core/plain-values';
import { readJson, writeJson } from '../core/storage';
import { tabParticipant } from '../core/tab-login';
import { failure } from '../core/upload-failure';
import { zip, ZipFile } from '../objects/zip-writer';
import { AddToLibraryDialog, TokenToAdd } from '../tokens/add-to-library-dialog';
import { KeptToken, MAX_NAME, TokenBatch, TokenPicture, uniqueName } from '../tokens/token-batch';
import { TokenEditor, ZOOM_STEP } from '../tokens/token-editor';
import { MAX_PICTURES, readMessage, readPictures } from '../tokens/token-files';
import { Circle, looksBlurry } from '../tokens/token-frame';
import { TokenPictures } from '../tokens/token-pictures.service';
import { TokenPreview } from '../tokens/token-preview';
import {
  DEFAULT_LOOK,
  extensionOf,
  MAX_BORDER,
  Source,
  TOKEN_PIXELS,
  TokenLook,
  TokenPixels,
} from '../tokens/token-rendering';
import { checkedOf, numberOf, valueOf } from '../ui/dom-events';
import { FileButton } from '../ui/file-button';
import { fileSize } from '../ui/file-size';
import { BackToGame } from '../ui/back-to-game';
import { Icon } from '../ui/icon';
import { NoticeService } from '../ui/notices';
import { FeedbackLink } from '../ui/feedback-link';
import { PageHeader } from '../ui/page-header';
import { TeaLink } from '../ui/tea-link';
import { HasUnsavedChanges, UnsavedDrafts } from '../ui/unsaved-drafts';
import { UnsavedWork } from '../ui/unsaved-work';
import { SECTION_HEADING_STYLES } from './page-styles';

/** Where the page keeps how tokens are made, in this browser only; the pictures are not kept. */
export const LOOK_KEY = 'rrpg.tokenMaker';
/** How long the token in the frame rests before its preview is drawn again, in milliseconds. */
export const PREVIEW_DELAY_MS = 120;
/** The color behind the picture when one is first asked for. */
const FIRST_BEHIND = '#2f4a7a';

const isColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const isShare = (value: unknown, most: number): value is number =>
  typeof value === 'number' && value >= 0 && value <= most;

/** The look kept in this browser; the default for whatever of it is missing or cannot be used. */
export function storedLook(): TokenLook {
  const kept = readJson(LOOK_KEY, isRecord, {});
  return {
    size: TOKEN_PIXELS.find((s) => s === kept['size']) ?? DEFAULT_LOOK.size,
    border: isShare(kept['border'], MAX_BORDER) ? kept['border'] : DEFAULT_LOOK.border,
    borderColor: isColor(kept['borderColor']) ? kept['borderColor'] : DEFAULT_LOOK.borderColor,
    format: kept['format'] === 'png' ? 'png' : 'webp',
    quality:
      isShare(kept['quality'], 1) && kept['quality'] >= 0.1
        ? kept['quality']
        : DEFAULT_LOOK.quality,
  };
}

/** The token in the frame as it will be saved. */
interface Drawn {
  readonly url: string;
  readonly bytes: number;
}

/**
 * The token maker: cuts round tokens with a border out of pictures, one at a time, by moving and zooming each picture
 * behind a circle that stays where it is. Done keeps a token, and one picture gives as many as are wanted. They are
 * downloaded one by one or as a zip; a GM whose tab is in a campaign adds them to its token pictures, and whoever may
 * change the image library adds them there, and has a link to it (in another tab, so that the pictures here stay). Open to
 * everybody, as the object generator is: it draws in the browser, and the server gets only what is added.
 */
@Component({
  selector: 'app-token-maker-page',
  imports: [
    AddToLibraryDialog,
    BackToGame,
    ColorPicker,
    FileButton,
    Icon,
    PageHeader,
    FeedbackLink,
    LibraryTabLink,
    RouterLink,
    TeaLink,
    TokenEditor,
    TokenPreview,
    PictureToolTabLink,
  ],
  providers: [UnsavedDrafts],
  host: {
    '(dragover)': 'dragOver($event)',
    '(dragleave)': 'dropping.set(false)',
    '(drop)': 'drop($event)',
  },
  template: `
    <main class="page">
      <app-page-header
        heading="Token maker"
        subtitle="Round tokens with a border, cut out of your own pictures. All is done locally in your browser."
        [back]="besideGame ? [] : undefined"
      >
        @if (canAddToLibrary()) {
          <a
            class="button"
            href="#/library"
            appLibraryTab
            title="Pictures for everybody on this server: objects, tokens and backgrounds"
            >Image library<span class="sr-only"> (opens in another tab)</span></a
          >
        }
        <a
          class="button"
          href="#/picture-tool"
          appPictureToolTab
          title="Crop a picture or make its file smaller, for anything but round tokens"
          >Picture tool<span class="sr-only"> (opens in another tab)</span></a
        >
        <app-feedback-link newTab />
        <app-tea-link />
        @if (besideGame) {
          <app-back-to-game page="the Token maker" />
        }
      </app-page-header>
      <div class="adding" [class.dropping]="dropping()">
        <button
          type="button"
          class="with-icon"
          appFileButton
          accept="image/*,.zip,application/zip"
          fileInputName="tokenPictures"
          [class.primary]="!picture() || batch.onlyExample()"
          [multiple]="true"
          [disabled]="busy() !== null"
          (picked)="add($event)"
        >
          <app-icon name="image" [size]="16" />
          {{ busy() === 'reading' ? 'Reading pictures...' : 'Add pictures' }}
        </button>
        <span class="hint">or drop pictures, or a zip of them, anywhere on the page</span>
      </div>
      @if (message(); as text) {
        <div class="banner warning message" role="status">
          <span>{{ text }}</span>
          <button
            type="button"
            class="icon"
            aria-label="Close the message"
            (click)="message.set(null)"
          >
            <app-icon name="close" [size]="16" />
          </button>
        </div>
      }

      @if (batch.onlyExample()) {
        <p class="hint example">
          This one is an example to try the tools on: the pictures you add take its place. Looking
          for ready-made tokens? Signed in or in a campaign, browse the
          <a routerLink="/library">image library</a>.
        </p>
      }
      @if (picture(); as shown) {
        <div class="layout">
          <section class="pictures" aria-label="Pictures and their tokens">
            <ul class="plain-list">
              @for (p of batch.pictures(); track p.id) {
                <li [class.current]="p.id === shown.id">
                  <div class="line">
                    <button
                      type="button"
                      class="open"
                      [attr.aria-current]="p.id === shown.id ? 'true' : null"
                      (click)="openPicture(p.id)"
                    >
                      <img [src]="p.thumbnail" alt="" width="32" height="32" />
                      <span class="ellipsis" [title]="p.name">{{ p.name }}</span>
                    </button>
                    <button
                      type="button"
                      class="trash"
                      [attr.aria-label]="'Remove the picture ' + p.name"
                      title="Remove the picture and its tokens"
                      (click)="removePicture(p)"
                    >
                      <app-icon name="trash" [size]="14" />
                    </button>
                  </div>
                  <div class="made">
                    @for (token of batch.tokensOf(p.id); track token.id) {
                      <button
                        type="button"
                        class="token"
                        [class.active]="token.id === batch.token()?.id && p.id === shown.id"
                        [attr.aria-label]="'Change ' + batch.nameOf(token)"
                        [title]="batch.nameOf(token)"
                        (click)="openToken(token.id)"
                      >
                        @if (thumbnails().get(token.id); as url) {
                          <img
                            [src]="url"
                            alt=""
                            [style.border-color]="ringColor()"
                            [style.background-color]="token.behind"
                          />
                        } @else {
                          {{ token.number }}
                        }
                      </button>
                    } @empty {
                      <span class="hint">not done</span>
                    }
                  </div>
                </li>
              }
            </ul>
          </section>

          <section class="placing" aria-label="Place the token">
            <app-token-editor
              [source]="source()"
              [circle]="batch.circle()!"
              [others]="batch.others()"
              [look]="look()"
              [behind]="batch.behind()"
              [name]="batch.name()"
              [picking]="picking()"
              (pickingChange)="setPicking($event)"
              (picked)="take($event)"
              (missed)="pickNote.set('No color there. Click on the picture itself.')"
              (circleChange)="move($event)"
              (opened)="openToken($event)"
              (done)="enter($event.goOn)"
            />
            <div class="row">
              <button
                type="button"
                class="icon"
                aria-label="Zoom out"
                title="Zoom out (−)"
                (click)="editor()?.zoom(1 / zoomStep)"
              >
                <app-icon name="minus" [size]="16" />
              </button>
              <button
                type="button"
                class="icon"
                aria-label="Zoom in"
                title="Zoom in (+)"
                (click)="editor()?.zoom(zoomStep)"
              >
                <app-icon name="plus" [size]="16" />
              </button>
              <button
                type="button"
                class="icon"
                aria-label="Start over"
                title="Put the picture back as it was"
                (click)="startOver()"
              >
                <app-icon name="reset" [size]="16" />
              </button>
              <label
                class="check"
                title="Fills what is see-through and where the picture does not reach the border. The next token starts with it too."
              >
                <input
                  type="checkbox"
                  name="behind"
                  [checked]="batch.behind() !== null"
                  (change)="setBehind(checkedOf($event) ? lastColor() : null)"
                />
                Color behind the picture
              </label>
              <button
                type="button"
                class="icon"
                aria-label="Take a color from the picture"
                title="Take a color from the picture (I)"
                [class.active]="picking()"
                [attr.aria-pressed]="picking()"
                [disabled]="!source()"
                (click)="togglePicking()"
              >
                <app-icon name="eyedropper" [size]="16" />
              </button>
              <app-color-picker
                name="behindColor"
                label="Color behind the picture"
                [class.unseen]="batch.behind() === null"
                [color]="batch.behind() ?? lastColor()"
                (click)="picking.set(false)"
                (colorInput)="setBehind($event)"
                (colorChange)="setBehind($event)"
              />
              <button
                type="button"
                title="Give every token you are done with this color"
                [class.unseen]="!batch.behindDiffers()"
                (click)="useForAll()"
              >
                Use for all
              </button>
            </div>
            <div class="row">
              <input
                type="text"
                class="name"
                aria-label="Name of the token"
                title="The token's name, and its file's"
                [attr.maxlength]="maxName"
                [value]="batch.name()"
                (change)="rename($event)"
              />
              <button
                type="button"
                class="trash"
                [class.unseen]="!batch.token()"
                [attr.aria-label]="'Remove ' + batch.name()"
                title="Remove this token"
                (click)="removeToken()"
              >
                <app-icon name="trash" [size]="16" />
              </button>
              <button
                type="button"
                [class.primary]="!batch.nextPicture() && !batch.onlyExample()"
                title="Keep the token; move the picture for another one from it (Shift+Enter)"
                [disabled]="!batch.canKeep()"
                (click)="done(false)"
              >
                Done
              </button>
              @if (batch.pictures().length > 1) {
                <button
                  type="button"
                  class="primary"
                  title="Keep the token and go on to the next picture without one (Enter)"
                  [disabled]="!batch.nextPicture()"
                  (click)="done(true)"
                >
                  Done, next image
                </button>
                <span class="hint"
                  >Picture {{ batch.position() }} of {{ batch.pictures().length }}</span
                >
              }
            </div>
            <p class="hint" role="status">
              @if (picking()) {
                {{ pickNote() ?? 'Click a color in the picture. Esc cancels.' }}
              } @else if (pickNote(); as note) {
                {{ note }}
              } @else if (!batch.canKeep()) {
                Kept. Move the picture to make another token from it.
              }
            </p>
          </section>

          <section class="look" aria-label="How the tokens look">
            <h2>For all tokens</h2>
            <label class="field"
              >Size
              <select name="size" (change)="setSize(valueOf($event))">
                @for (size of sizes; track size) {
                  <option [value]="size" [selected]="size === look().size">
                    {{ size }} × {{ size }}
                  </option>
                }
              </select>
            </label>
            <div class="pair">
              <label class="field"
                >Border, pixels
                <input
                  type="number"
                  name="border"
                  min="0"
                  step="1"
                  [max]="look().size * maxBorder"
                  [value]="borderPixels()"
                  title="0 for no border. It keeps its share of the token when the size changes."
                  (change)="setBorder($event)"
                />
              </label>
              <label class="field"
                >Color
                <app-color-picker
                  name="borderColor"
                  label="Border color"
                  [color]="look().borderColor"
                  (colorInput)="setLook({ borderColor: $event })"
                  (colorChange)="setLook({ borderColor: $event })"
                />
              </label>
            </div>
            @if (webp()) {
              <label class="field"
                >Format
                <select name="format" (change)="setFormat(valueOf($event))">
                  <option value="webp" [selected]="look().format === 'webp'">
                    WebP (small files)
                  </option>
                  <option value="png" [selected]="look().format === 'png'">PNG</option>
                </select>
              </label>
            } @else {
              <p class="hint">This browser cannot save WebP, so tokens are saved as PNG.</p>
            }
            @if (look().format === 'webp') {
              <label class="field" title="Lower makes smaller files with less detail"
                >Quality: {{ qualityPercent() }}%
                <input
                  type="range"
                  name="quality"
                  min="10"
                  max="100"
                  step="5"
                  [value]="qualityPercent()"
                  (input)="setLook({ quality: numberOf($event) / 100 })"
                />
              </label>
            }
            <h2>Preview</h2>
            <app-token-preview [src]="drawn()?.url ?? null" />
            <p class="hint">
              @if (drawn(); as token) {
                The file is about {{ fileSize(token.bytes) }}.
              }
              @if (blurry()) {
                This part of the picture is small and may look blurry at {{ look().size }} pixels.
              }
            </p>
          </section>
        </div>

        <div class="actions">
          <button
            type="button"
            title="Save the token in the circle as a file"
            [class.primary]="finished() && batch.tokens().length === 1"
            [disabled]="busy() !== null"
            (click)="download()"
          >
            Download
          </button>
          @if (batch.pictures().length > 1 || batch.tokens().length > 1) {
            <button
              type="button"
              title="Save every token you are done with as one zip file"
              [class.primary]="finished() && batch.tokens().length > 1"
              [disabled]="busy() !== null || !batch.tokens().length"
              (click)="downloadAll()"
            >
              {{
                busy() === 'zip'
                  ? 'Making the zip...'
                  : 'Download all (' + batch.tokens().length + ')'
              }}
            </button>
          }
          @if (canAddToCampaign()) {
            <button
              type="button"
              [title]="'Add the tokens you are done with to the token pictures of ' + campaign()"
              [disabled]="busy() !== null || !batch.tokens().length"
              (click)="addToCampaign()"
            >
              {{ busy() === 'campaign' ? 'Adding...' : 'Add to campaign' }}
            </button>
          }
          @if (canAddToLibrary()) {
            <button
              type="button"
              title="Add the tokens you are done with to the image library, for everybody on this server"
              [disabled]="busy() !== null || !batch.tokens().length"
              (click)="toLibrary.set(tokensToAdd())"
            >
              Add to Library...
            </button>
          }
        </div>
      } @else if (!starting()) {
        <div class="empty" [class.dropping]="dropping()">
          <p>Add a portrait, a monster or a whole sheet of them, and cut out the tokens.</p>
          <p class="hint">
            To use a token, choose <strong>Upload...</strong> where a token's picture is picked on
            the board. Looking for ready-made ones? Signed in or in a campaign, browse the
            <a routerLink="/library">image library</a>.
          </p>
        </div>
      }
    </main>
    @if (toLibrary(); as tokens) {
      <app-add-to-library-dialog
        [tokens]="tokens"
        [make]="makeForLibrary"
        (added)="addedOne($event)"
        (closed)="addedToLibrary($event)"
      />
    }
  `,
  styles: [
    SECTION_HEADING_STYLES,
    `
      :host {
        display: block;
        min-height: 100vh;
      }
      main {
        --page-width: 90rem;
      }
      .adding,
      .row,
      .actions,
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-sm);
      }
      .with-icon {
        display: inline-flex;
        align-items: center;
        gap: var(--space-sm);
      }
      .message {
        display: flex;
        align-items: start;
        justify-content: space-between;
        gap: var(--space-md);
        margin-top: var(--space-md);
        overflow-wrap: anywhere;
      }
      .layout {
        display: grid;
        grid-template-columns: 14rem minmax(0, 1fr) 17.5rem;
        gap: var(--space-lg);
        align-items: start;
        margin: var(--space-md) 0;
      }
      .pictures {
        max-height: 75vh;
        overflow-y: auto;
      }
      .pictures li {
        padding: var(--space-xs);
        border: 1px solid transparent;
        border-radius: var(--radius);
      }
      .pictures li.current {
        border-color: var(--border-strong);
        background: var(--tint);
      }
      .line {
        flex-wrap: nowrap;
      }
      .open {
        display: flex;
        flex: 1;
        align-items: center;
        gap: var(--space-sm);
        min-width: 0;
        padding: var(--space-2xs);
        border: none;
        background: none;
        text-align: left;
      }
      .open img {
        flex: none;
        border-radius: 50%;
      }
      .made {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-xs);
        padding-left: 2.6rem;
      }
      .token {
        display: grid;
        place-items: center;
        width: 2.5rem;
        height: 2.5rem;
        padding: 2px;
        border-radius: 50%;
      }
      .token img {
        display: block;
        width: 100%;
        height: 100%;
        border: 2px solid transparent;
        border-radius: 50%;
        background-clip: padding-box;
      }
      .placing,
      .look {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
      }
      .placing .row {
        justify-content: center;
      }
      .placing p {
        min-height: 1.3em;
        text-align: center;
      }
      .name {
        flex: 0 1 14rem;
        min-width: 0;
      }
      .placing .check {
        display: inline-flex;
        align-items: center;
        gap: var(--space-sm);
        margin-left: var(--space-sm);
        font-size: var(--text-sm);
      }
      .placing app-color-picker {
        width: 2.1rem;
      }
      /* Its place is kept, so that the buttons beside it stay where they are. */
      .unseen {
        visibility: hidden;
      }
      .look h2 {
        margin-bottom: 0;
      }
      .pair {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: end;
        gap: var(--space-sm);
      }
      .pair input[type='number'] {
        width: 7rem;
      }
      /* In sight on a low window too, whatever the list and the settings take. */
      .actions {
        position: sticky;
        bottom: 0;
        padding: var(--space-md) 0;
        border-top: 1px solid var(--border);
        background: var(--bg);
      }
      .example {
        margin: var(--space-sm) 0;
      }
      .empty {
        margin-top: var(--space-lg);
        padding: var(--space-2xl);
        border: 2px dashed var(--border-strong);
        border-radius: var(--radius-lg);
        text-align: center;
      }
      .dropping {
        border-color: var(--accent);
      }
      .adding.dropping {
        outline: 2px dashed var(--accent);
        outline-offset: var(--space-xs);
      }
      @media (max-width: 1000px) {
        .layout {
          grid-template-columns: 11rem minmax(0, 1fr);
        }
        .look {
          grid-column: 1 / -1;
        }
      }
    `,
  ],
})
export class TokenMakerPage implements HasUnsavedChanges {
  private readonly store = inject(BoardStore);
  private readonly auth = inject(AuthService);
  private readonly adminApi = inject(AdminApiService);
  private readonly libraryApi = inject(LibraryApiService);
  private readonly pictures = inject(TokenPictures);
  private readonly notices = inject(NoticeService);
  private readonly drafts = inject(UnsavedDrafts, { self: true });

  /** Whether a board opened this tab beside it: then Board closes the tab, and the board lists the tokens added. */
  protected readonly besideGame = inTokenMakerTab();

  protected readonly batch = new TokenBatch();
  protected readonly picture = this.batch.picture;
  /** The picture in the frame, decoded; null while it is being. */
  protected readonly source = signal<Source | null>(null);
  protected readonly editor = viewChild(TokenEditor);

  private readonly chosenLook = signal(storedLook());
  /** Whether this browser can write WebP; taken to until it is known. */
  protected readonly webp = signal(true);
  /** How the tokens are made: as chosen, in a format this browser can write. */
  protected readonly look = computed<TokenLook>(() =>
    this.webp() ? this.chosenLook() : { ...this.chosenLook(), format: 'png' },
  );
  protected readonly borderPixels = computed(
    () => Math.round(this.look().border * this.look().size * 10) / 10,
  );
  protected readonly qualityPercent = computed(() => Math.round(this.look().quality * 100));
  protected readonly ringColor = computed(() =>
    this.look().border > 0 ? this.look().borderColor : 'transparent',
  );

  /** The color behind a picture chosen last, for when one is asked for again. */
  protected readonly lastColor = signal(FIRST_BEHIND);
  /** Whether the next click on the picture takes a color from it. */
  protected readonly picking = signal(false);
  /** What came of picking a color, until the next thing is done. */
  protected readonly pickNote = signal<string | null>(null);

  protected readonly drawn = signal<Drawn | null>(null);
  protected readonly blurry = computed(() => {
    const circle = this.batch.circle();
    return !!circle && looksBlurry(circle, this.look().size);
  });
  /** The small pictures of the kept tokens, by the tokens' ids. */
  protected readonly thumbnails = signal<ReadonlyMap<number, string>>(new Map());
  /** Nothing is left to place: the token in the frame is kept, and so is one of every picture. */
  protected readonly finished = computed(() => !this.batch.canKeep() && !this.batch.nextPicture());

  /** Whether the example is still on its way; the page is not said to be empty until then. */
  protected readonly starting = signal(true);
  /** Whether the page was left: what is under way stops, and nothing of it is saved or sent. */
  private left = false;
  /** What is under way, one thing at a time. */
  protected readonly busy = signal<'reading' | 'token' | 'zip' | 'campaign' | null>(null);
  /** What was left out of the files added last; stays until it is closed or more are added. */
  protected readonly message = signal<string | null>(null);
  protected readonly dropping = signal(false);
  /** The tokens the library dialog is open for; null while it is closed. */
  protected readonly toLibrary = signal<readonly TokenToAdd[] | null>(null);

  /** Whether the tokens can go to a campaign: this is a GM, in one in this tab. */
  protected readonly canAddToCampaign = this.store.isGm;
  protected readonly campaign = computed(() => this.store.me()?.sessionName ?? 'the campaign');
  /** Whether the tokens can go to the image library; its link in the header shows for the same people. */
  protected readonly canAddToLibrary = signal(false);

  protected readonly sizes = TOKEN_PIXELS;
  protected readonly maxBorder = MAX_BORDER;
  protected readonly maxName = MAX_NAME;
  protected readonly zoomStep = ZOOM_STEP;
  protected readonly checkedOf = checkedOf;
  protected readonly numberOf = numberOf;
  protected readonly valueOf = valueOf;
  protected readonly fileSize = fileSize;

  constructor() {
    this.drafts.track(this.batch.dirty);
    // Pictures added are kept nowhere but here, so no new version may load by itself over them.
    const untrack = inject(UnsavedWork).trackOpen(
      computed(() => this.batch.hasOwn() || this.busy() === 'reading'),
    );
    void this.pictures.writesWebp().then((can) => this.webp.set(can));
    void this.findRights();
    void this.startWithExample();
    effect(() => {
      const picture = this.picture();
      untracked(() => void this.show(picture));
    });
    this.keepDrawn();
    inject(DestroyRef).onDestroy(() => {
      untrack();
      this.left = true;
      this.pictures.forget();
    });
  }

  hasUnsavedChanges(): boolean {
    return this.drafts.any();
  }

  /** This page is open to everybody, so nothing has restored the login after a reload; a visitor is asked nothing. */
  private async findRights(): Promise<void> {
    const inCampaign = !!tabParticipant() && (await this.store.restore());
    if (!inCampaign) {
      await this.auth.load();
    }
    if (inCampaign || this.auth.signedIn()) {
      try {
        const access = await firstValueFrom(this.libraryApi.libraryAccess());
        this.canAddToLibrary.set(access.canEdit);
      } catch {
        // Not known to be allowed: the button and the link stay away.
      }
    }
  }

  // ---- The pictures

  private async startWithExample(): Promise<void> {
    try {
      this.batch.startWith(await this.pictures.example());
    } catch {
      // The page starts empty.
    } finally {
      this.starting.set(false);
    }
  }

  protected dragOver(event: DragEvent): void {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      this.dropping.set(true);
    }
  }

  protected drop(event: DragEvent): void {
    this.dropping.set(false);
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length) {
      event.preventDefault();
      void this.add(files);
    }
  }

  protected async add(files: readonly File[]): Promise<void> {
    if (this.toLibrary()) {
      return;
    }
    await this.working('reading', 'read the pictures', async () => {
      this.message.set(null);
      const room = MAX_PICTURES - (this.batch.onlyExample() ? 0 : this.batch.pictures().length);
      const read = await readPictures(files, room, (blob) => this.pictures.open(blob), {
        stopped: () => this.left,
      });
      if (this.left) {
        return;
      }
      this.batch.add(read.pictures);
      this.message.set(readMessage(read));
      if (read.pictures.length) {
        this.focusEditor();
      }
    });
  }

  /** Decodes the picture for the frame, unless another is opened meanwhile. */
  private async show(picture: TokenPicture | null): Promise<void> {
    if (picture?.id === this.shownId) {
      return;
    }
    this.shownId = picture?.id ?? null;
    this.source.set(null);
    if (!picture) {
      return;
    }
    try {
      const source = await this.pictures.source(picture);
      if (this.shownId === picture.id) {
        this.source.set(source);
      }
    } catch {
      this.notices.error(`Could not show ${picture.name}.`);
    }
  }
  private shownId: number | null = null;

  protected openPicture(id: number): void {
    this.setPicking(false);
    this.batch.openPicture(id);
    this.focusEditor();
  }

  protected openToken(id: number): void {
    this.setPicking(false);
    this.batch.openToken(id);
    this.focusEditor();
  }

  protected removePicture(picture: TokenPicture): void {
    this.setPicking(false);
    const undo = this.batch.removePicture(picture.id);
    this.notices.info(`Removed ${picture.name}.`, { label: 'Undo', run: undo });
  }

  // ---- The token in the frame

  protected move(circle: Circle): void {
    this.pickNote.set(null);
    this.batch.move(circle);
  }

  protected startOver(): void {
    this.setPicking(false);
    this.batch.reset();
  }

  protected rename(event: Event): void {
    this.batch.rename(valueOf(event));
    (event.target as HTMLInputElement).value = this.batch.name();
  }

  protected removeToken(): void {
    const token = this.batch.token();
    if (!token) {
      return;
    }
    this.setPicking(false);
    const name = this.batch.nameOf(token);
    const undo = this.batch.removeToken(token.id);
    this.notices.info(`Removed ${name}.`, { label: 'Undo', run: undo });
  }

  /** Enter in the frame: on to the next picture when there is one, else as Done. */
  protected enter(goOn: boolean): void {
    this.done(goOn && !!this.batch.nextPicture());
  }

  protected done(goOn: boolean): void {
    this.setPicking(false);
    const picture = this.picture();
    const kept = goOn ? this.batch.keepAndGoOn() : this.batch.keep();
    if (picture && kept) {
      void this.drawThumbnail(picture, kept);
    }
    this.focusEditor();
  }

  private async drawThumbnail(picture: TokenPicture, token: KeptToken): Promise<void> {
    try {
      const url = await this.pictures.thumbnail(picture, token.circle);
      this.thumbnails.update((all) => new Map(all).set(token.id, url));
    } catch {
      // The list shows its number instead.
    }
  }

  private focusEditor(): void {
    // Once the frame is there, after the first pictures.
    setTimeout(() => this.editor()?.focus());
  }

  // ---- The color behind the picture

  protected setPicking(on: boolean): void {
    this.picking.set(on);
    this.pickNote.set(null);
  }

  /** The eyedropper: the keyboard goes to the picture, whose keys move the crosshair. */
  protected togglePicking(): void {
    this.setPicking(!this.picking());
    this.editor()?.focus();
  }

  protected setBehind(color: string | null): void {
    this.setPicking(false);
    this.batch.setBehind(color);
    if (color) {
      this.lastColor.set(color);
    }
  }

  protected take(color: string): void {
    this.setBehind(color);
    this.pickNote.set(`Color taken: ${color}.`);
  }

  protected useForAll(): void {
    this.setPicking(false);
    const undo = this.batch.useBehindForAll();
    const count = this.batch.tokens().length;
    const what = this.batch.behind() ? 'this color' : 'no color';
    this.notices.info(
      `${count === 1 ? 'The token you are done with now has' : `All ${count} tokens now have`} ${what} behind the picture.`,
      { label: 'Undo', run: undo },
    );
  }

  // ---- How the tokens look

  protected setLook(change: Partial<TokenLook>): void {
    this.chosenLook.update((look) => ({ ...look, ...change }));
    writeJson(LOOK_KEY, this.chosenLook());
  }

  protected setSize(size: string): void {
    this.setLook({ size: Number(size) as TokenPixels });
  }

  protected setFormat(format: string): void {
    this.setLook({ format: format === 'png' ? 'png' : 'webp' });
  }

  protected setBorder(event: Event): void {
    const { size } = this.look();
    const pixels = readNumberField(event.target as HTMLInputElement, {
      current: this.borderPixels(),
      min: 0,
      max: size * MAX_BORDER,
      decimals: 1,
    });
    if (pixels !== null) {
      this.setLook({ border: pixels / size });
    }
  }

  /** Draws the token in the frame as its file will be, once it rests, for the preview and the file's size. */
  private keepDrawn(): void {
    let latest = 0;
    let url: string | null = null;
    const show = (blob: Blob | null) => {
      if (url) {
        URL.revokeObjectURL(url);
      }
      url = blob && URL.createObjectURL(blob);
      this.drawn.set(blob && url ? { url, bytes: blob.size } : null);
    };
    effect((onCleanup) => {
      const picture = this.picture();
      const circle = this.batch.circle();
      const behind = this.batch.behind();
      const look = this.look();
      const turn = ++latest;
      if (!picture || !circle) {
        untracked(() => show(null));
        return;
      }
      const timer = setTimeout(() => {
        this.pictures.token(picture, { circle, behind }, look).then(
          (blob) => turn === latest && show(blob),
          () => turn === latest && show(null),
        );
      }, PREVIEW_DELAY_MS);
      onCleanup(() => clearTimeout(timer));
    });
    inject(DestroyRef).onDestroy(() => {
      latest++;
      if (url) {
        URL.revokeObjectURL(url);
      }
    });
  }

  // ---- What becomes of them

  /** Saves the token in the frame, which is Done first if it is not. */
  protected async download(): Promise<void> {
    if (this.batch.canKeep()) {
      this.done(false);
    }
    const token = this.batch.token();
    if (token) {
      await this.working('token', 'make the token', async () => {
        const file = await this.makeFile(token.id);
        if (!this.left) {
          downloadBlob(file.name, file);
          this.batch.markSavedAs([token]);
        }
      });
    }
  }

  protected async downloadAll(): Promise<void> {
    await this.working('zip', 'make the zip file', async () => {
      const made = await this.archive();
      if (made) {
        downloadBlob(made.file.name, made.file);
        this.batch.markSavedAs(made.tokens);
      }
    });
  }

  /** GM: adds the tokens to the campaign's token pictures, as Import token images (zip) does. */
  protected async addToCampaign(): Promise<void> {
    const me = this.store.me();
    if (!me) {
      return;
    }
    await this.working('campaign', `add the tokens to ${me.sessionName}`, async () => {
      const made = await this.archive();
      if (!made) {
        return;
      }
      const result = await firstValueFrom(this.adminApi.importImages(me.sessionId, made.file));
      tellTokensAdded(me.sessionId, result.images);
      const added = result.images.length;
      const existing = result.existing
        ? `; ${result.existing} ${result.existing === 1 ? 'was' : 'were'} already there`
        : '';
      const told = `Added ${added} token ${added === 1 ? 'picture' : 'pictures'} to ${me.sessionName}${existing}`;
      if (result.skipped) {
        // Which ones is not told, so none counts as saved: added again, those there already stay as they are.
        this.notices.warning(
          `${told}; ${result.skipped} could not be added. Download the tokens to keep them.`,
        );
        return;
      }
      this.batch.markSavedAs(made.tokens);
      this.notices.success(`${told}. ${this.whereToPick(added)}`);
    });
  }

  protected tokensToAdd(): readonly TokenToAdd[] {
    return this.batch.tokens().map((t) => ({ id: t.id, name: this.batch.nameOf(t) }));
  }

  protected addedToLibrary(count: number): void {
    this.toLibrary.set(null);
    if (count) {
      tellLibraryTabs();
      this.notices.success(
        `Added ${count} ${count === 1 ? 'token' : 'tokens'} to the image library.`,
      );
    }
  }

  /** A kept token as a file, by its id. */
  protected readonly makeFile = (id: number): Promise<File> =>
    this.fileOf(this.toDraw().find((t) => t.token.id === id)!);

  /** The tokens as they were drawn for the library, by their ids: what is saved once they are added. */
  private readonly drawnForLibrary = new Map<number, KeptToken>();

  protected readonly makeForLibrary = (id: number): Promise<File> => {
    const drawn = this.toDraw().find((t) => t.token.id === id)!;
    this.drawnForLibrary.set(id, drawn.token);
    return this.fileOf(drawn);
  };

  /** A token was added to the library: saved, unless it was changed while it was sent. */
  protected addedOne(id: number): void {
    this.batch.markSavedAs([this.drawnForLibrary.get(id)!]);
  }

  /** The kept tokens with all it takes to draw them, whatever is changed or removed while they are drawn. */
  private toDraw(): { token: KeptToken; picture: TokenPicture; name: string }[] {
    const pictures = new Map(this.batch.pictures().map((p) => [p.id, p]));
    return this.batch.tokens().map((token) => ({
      token,
      picture: pictures.get(token.pictureId)!,
      name: safeFileName(this.batch.nameOf(token), 'token'),
    }));
  }

  /** A token as a file, named after it and after the format it was written in. */
  private async fileOf(
    { token, picture, name }: { token: KeptToken; picture: TokenPicture; name: string },
    look = this.look(),
  ): Promise<File> {
    const blob = await this.pictures.token(picture, token, look);
    return new File([blob], `${name}.${extensionOf(blob)}`, { type: blob.type });
  }

  /**
   * The kept tokens in a zip without folders, which a campaign would take for folders of its pictures, and what they
   * were drawn from; null when the page was left meanwhile.
   */
  private async archive(): Promise<{ file: File; tokens: KeptToken[] } | null> {
    const look = this.look();
    const tokens = this.toDraw();
    const files: ZipFile[] = [];
    const names: string[] = [];
    for (const each of tokens) {
      const name = uniqueName(each.name, names);
      names.push(name);
      const file = await this.fileOf({ ...each, name }, look);
      const data = new Uint8Array(await file.arrayBuffer());
      if (this.left) {
        return null;
      }
      files.push({ path: file.name, data });
    }
    const bytes = zip(files);
    return {
      file: new File([bytes.buffer as ArrayBuffer], 'tokens.zip', { type: 'application/zip' }),
      tokens: tokens.map((t) => t.token),
    };
  }

  /** Does one thing at a time, and tells what went wrong. */
  private async working(
    what: 'reading' | 'token' | 'zip' | 'campaign',
    doing: string,
    work: () => Promise<void>,
  ): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(what);
    try {
      await work();
    } catch (e) {
      if (!this.left) {
        this.notices.error(failure(doing, e));
      }
    } finally {
      this.busy.set(null);
    }
  }

  /** Where in the campaign the tokens added are: a board that opened this tab lists the new ones by themselves. */
  private whereToPick(added: number): string {
    return added && this.besideGame
      ? "Pick them under Just added, where you choose a token's picture."
      : "Find them by name where you choose a token's picture.";
  }
}
