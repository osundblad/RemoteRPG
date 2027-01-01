import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { UnsavedWhy } from '../core/board.store';
import { LimitsService } from '../core/limits';
import { MarkdownPipe } from '../core/markdown.pipe';
import { SiteType, TravelSite } from '../core/models';
import type { SiteTexts } from '../core/commands/travel-commands';
import type { SiteEdit } from '../pages/board/board-travel';
import { checkedOf, valueOf } from '../ui/dom-events';
import { FloatingWindow } from '../ui/floating-window';
import { Icon } from '../ui/icon';
import { seedTexts, Settled, UnsavedText } from '../ui/unsaved-text';
import { SITE_KINDS, siteKind, siteName } from './site-kinds';
import { WhoComes } from './who-comes';

/**
 * A floating window for one site of a travel map. The GM edits it there: its name, what kind of place it is, whether
 * it is hidden, its texts and its own map. Everybody else reads its name and the players' text.
 */
@Component({
  selector: 'app-site-window',
  imports: [FloatingWindow, Icon, MarkdownPipe, UnsavedText, WhoComes],
  template: `
    <app-floating-window
      class="text-window"
      [name]="nameOf(editable() ? { type: site().type, name: name() } : site())"
      closeLabel="Close site"
      [startX]="startX()"
      [startY]="startY()"
      [zIndex]="zIndex()"
      (pointerdown)="focused.emit()"
      (closed)="closed.emit()"
    >
      @if (editable()) {
        <div class="content">
          <label class="field">
            <span>Name (players see it)</span>
            <input
              #nameInput
              type="text"
              [attr.maxlength]="limits().titleLength"
              [placeholder]="kindOf(site().type).name"
              [value]="name()"
              (input)="name.set(valueOf($event)); typed.emit({ name: name() })"
            />
          </label>
          <div class="kinds" role="group" aria-label="What kind of place it is">
            @for (kind of kinds; track kind.type) {
              <button
                type="button"
                class="icon"
                [class.active]="site().type === kind.type"
                [attr.aria-pressed]="site().type === kind.type"
                [attr.aria-label]="kind.name"
                [title]="kind.name"
                (click)="setKind(kind.type)"
              >
                <app-icon [name]="kind.icon" />
              </button>
            }
          </div>
          <label class="check" [title]="showTitle()">
            <input
              type="checkbox"
              [checked]="site().hidden"
              [disabled]="!!unsaved() && site().hidden"
              (change)="hiddenChanged.emit(checkedOf($event))"
            />
            <span>Hidden from players, even when the hex is explored</span>
          </label>
          <label class="field">
            <span>Text for players</span>
            <textarea
              rows="4"
              [attr.maxlength]="limits().noteTextLength"
              [title]="formatting"
              [value]="playerText()"
              (input)="playerText.set(valueOf($event)); typed.emit({ playerText: playerText() })"
            ></textarea>
          </label>
          <label class="field">
            <span>Only for you (GM)</span>
            <textarea
              rows="4"
              [attr.maxlength]="limits().noteTextLength"
              [title]="formatting"
              [value]="gmText()"
              (input)="gmText.set(valueOf($event)); typed.emit({ gmText: gmText() })"
            ></textarea>
          </label>
          <label class="field">
            <span>Its own map</span>
            <select (change)="changed.emit({ localMapId: valueOf($event) || null })">
              <option value="" [selected]="!site().localMapId">None</option>
              @for (map of maps(); track map.id) {
                <option [value]="map.id" [selected]="map.id === site().localMapId">
                  {{ map.name }}
                </option>
              }
            </select>
          </label>
          <div class="buttons">
            @if (site().localMapId; as mapId) {
              <button type="button" class="small" (click)="mapRequested.emit(mapId)">
                Go to map
              </button>
              <app-who-comes #who [mapId]="mapId" [hex]="site().hex" />
              <button
                type="button"
                class="small"
                title="Show the site's map to the players and move everybody there"
                (click)="everyoneRequested.emit({ mapId, tokenIds: who.tokenIds() })"
              >
                Take everyone there
              </button>
            }
            <button
              type="button"
              class="small"
              title="Move the site: then click where it goes, in the middle of a hex or at a corner"
              (click)="moveRequested.emit()"
            >
              Move
            </button>
            <button
              type="button"
              class="trash delete"
              aria-label="Delete site"
              title="Delete site"
              (click)="deleteRequested.emit()"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          </div>
          @if (unsaved()) {
            <app-unsaved-text
              [maySave]="maySave()"
              [why]="why()"
              [thing]="site()"
              [typed]="unsaved()"
              (settled)="settled.emit($event)"
            />
          }
        </div>
      } @else {
        <div class="content">
          <p class="kind">
            <app-icon [name]="kindOf(site().type).icon" /> {{ kindOf(site().type).name }}
          </p>
          @if (site().playerText.trim()) {
            <div class="md" [innerHTML]="site().playerText | markdown"></div>
          }
          @if (site().gmText?.trim()) {
            <span class="caps-label">Only for you (GM)</span>
            <div class="md" [innerHTML]="site().gmText | markdown"></div>
          }
        </div>
      }
    </app-floating-window>
  `,
  styles: `
    .window {
      width: 320px;
      max-height: 80vh;
    }
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-sm);
      overflow-y: auto;
    }
    .field input,
    .field select,
    .field textarea {
      width: 100%;
    }
    .kinds {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: var(--space-xs);
    }
    .kinds button {
      display: flex;
      align-items: center;
      justify-content: center;
      padding-inline: 0;
    }
    .buttons {
      flex-wrap: wrap;
    }
    .check,
    .buttons,
    .kind {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      font-size: var(--text-sm);
    }
    .kind {
      margin: 0;
      color: var(--muted);
    }
    .delete {
      margin-left: auto;
    }
    .md :first-child {
      margin-top: 0;
    }
    .md :last-child {
      margin-bottom: 0;
    }
    .md img {
      max-width: 100%;
    }
  `,
})
export class SiteWindow {
  /** How the text may be formatted (Markdown), told as the fields' tooltip rather than in their labels. */
  protected readonly formatting =
    'Formatting: **bold**, *italic*, # heading, - list item, [link](https://...)';

  readonly site = input.required<TravelSite>();
  /** Whether the viewer edits it. */
  readonly editable = input.required<boolean>();
  /** The campaign's other maps, one of which may be the site's own. */
  readonly maps = input<readonly { readonly id: string; readonly name: string }[]>([]);
  readonly startX = input(120);
  readonly startY = input(120);
  readonly zIndex = input(50);
  /** Put the cursor in the name when the window opens, for a site just made. */
  readonly focusName = input(false);

  /** What was typed in it and could not be saved, and whether it can be now. */
  readonly unsaved = input<SiteTexts | null>(null);
  /** What was typed in it that is not saved yet. */
  readonly held = input<SiteTexts | null>(null);
  readonly maySave = input(false);
  /** Why it is not saved. */
  readonly why = input<UnsavedWhy>('away');
  /** The GM saves or discards what was not saved. */
  readonly settled = output<Settled>();

  /** The GM types: what the fields typed in say now. */
  readonly typed = output<SiteTexts>();
  readonly changed = output<SiteEdit>();
  /** Whether the players are not to know of it. */
  readonly hiddenChanged = output<boolean>();
  readonly mapRequested = output<string>();
  /** Everyone is to go to the site's own map, where the tokens of those who come along are added. */
  readonly everyoneRequested = output<{ mapId: string; tokenIds: readonly string[] }>();
  readonly moveRequested = output<void>();
  readonly deleteRequested = output<void>();
  readonly closed = output<void>();
  /** The window was pressed somewhere, so it should come to the front. */
  readonly focused = output<void>();

  protected readonly kinds = SITE_KINDS;
  protected readonly kindOf = siteKind;
  protected readonly nameOf = siteName;
  protected readonly limits = inject(LimitsService).limits;
  protected readonly valueOf = valueOf;
  protected readonly checkedOf = checkedOf;

  /** Why it cannot be shown to (more) players now: they would get another text than the window has. */
  protected readonly showTitle = computed(() =>
    this.unsaved() ? 'Save or discard what you typed first' : '',
  );

  // What is typed: an echo of the server does not undo it (see seedTexts).
  protected readonly name = signal('');
  protected readonly playerText = signal('');
  protected readonly gmText = signal('');
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  /**
   * Makes it another kind of place. One the GM has not named is called by its kind (the server gives it that name), so
   * its name goes with the old kind.
   */
  protected setKind(type: SiteType): void {
    const { type: before, name } = this.site();
    const isNamed = (text: string) => text.trim() && text !== siteKind(before).name;
    // Also when it is emptied here and not saved yet: another GM may have named it since
    if (isNamed(this.name()) || isNamed(name)) {
      this.changed.emit({ type });
      return;
    }
    this.name.set('');
    this.changed.emit({ type, name: '' });
  }

  constructor() {
    seedTexts(
      this.site,
      this.unsaved,
      this.held,
      {
        name: this.name,
        playerText: this.playerText,
        gmText: this.gmText,
      },
      (site) => siteKind(site.type).name,
    );
    effect(() => {
      const input = this.nameInput()?.nativeElement;
      if (input && this.focusName()) {
        // Wait for the click that placed the site to finish, or its mousedown takes the focus straight back.
        setTimeout(() => input.focus());
      }
    });
  }
}
