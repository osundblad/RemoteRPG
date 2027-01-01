import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { errorText } from '../../core/api-error';
import { TimeCommands } from '../../core/commands/time-commands';
import { burntOut, lightState, timeRunning } from '../../core/game-time';
import {
  DEFAULT_VISION_RADIUS,
  GameTime,
  MAX_VISION_RADIUS,
  Participant,
  Token,
} from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { keyLabel, SettingsService } from '../../core/settings.service';
import { sizeOf } from '../../core/token-size';
import { lengthText } from '../distances';
import {
  elevationDescription,
  elevationOf,
  keepsOnTheGround,
  MAX_ELEVATION,
  rangeText,
} from '../elevation';
import { NO_SCALE, tokenSizeChoices } from '../token-size-choices';
import { readNumberField } from '../../core/number-field';
import { isHexes } from '../../core/hexes';
import { BoardActions } from '../../pages/board/board-actions';
import { DescriptionView } from '../description-view';
import { ImageColorSelector } from '../image-color-selector';
import { LightFields } from '../light-fields';
import { StairsButtons } from '../stairs-buttons';
import { valueOf } from '../../ui/dom-events';
import { Icon } from '../../ui/icon';
import { SegmentedControl } from '../../ui/segmented-control';
import { CARD_CORNER_STYLES, closeOnEscape } from './card-corner-styles';
import { LimitsService } from '../../core/limits';

/**
 * The selected token's name and type, with its character's formatted description, unless the sheet shows them; or, while
 * {@link editing}, its editor: name, color, picture and size, and for the GM the controlling player and vision of a PC. On
 * dark maps also the light it carries.
 * Players only edit tokens they control. The description is the character's, not the map's: it is edited in the sheet.
 * The pencil on the card, or a double-click (or F2) on its name, opens the editor; every field is saved as it changes,
 * and Done in the same corner, or Escape, closes it.
 */
@Component({
  selector: 'app-selected-token-panel',
  imports: [
    DescriptionView,
    ImageColorSelector,
    Icon,
    LightFields,
    SegmentedControl,
    StairsButtons,
  ],
  host: { '(keydown.escape)': 'close($event)' },
  template: `
    @if (token(); as t) {
      @if (actions.stairsWaysOf(t); as ways) {
        @if (ways.length) {
          <app-stairs-buttons [ways]="ways" (taken)="actions.takeStairs(t, $event)" />
        }
      }
      @if (!editing()) {
        @if (showDescription()) {
          <fieldset class="view">
            @if (canEdit()) {
              <legend
                class="ellipsis editable"
                tabindex="0"
                [title]="t.label + ' (' + t.type + '): double-click to edit'"
                (dblclick)="editRequested.emit()"
                (keydown.f2)="editRequested.emit()"
              >
                {{ t.label }} ({{ t.type }})
              </legend>
              <button
                type="button"
                class="corner icon"
                [attr.aria-label]="'Edit ' + t.label"
                [title]="'Edit this ' + t.type"
                (click)="editRequested.emit()"
              >
                <app-icon name="edit" [size]="14" />
              </button>
            } @else {
              <legend class="ellipsis" [title]="t.label + ' (' + t.type + ')'">
                {{ t.label }} ({{ t.type }})
              </legend>
            }
            <app-description-view [text]="t.description" />
            @if (
              elevationDescription(elevationOf(t), actions.square(), actions.gridShape());
              as height
            ) {
              <p class="height">{{ height }}</p>
            }
            @if (dark() && lightText(t); as light) {
              <p class="light-left">
                Light: {{ light }}
                @if (canEdit() && burntOut(t.light)) {
                  <button type="button" class="small" (click)="relight(t)">Light a new one</button>
                }
              </p>
            }
          </fieldset>
        }
      } @else {
        <fieldset class="editor">
          <legend class="ellipsis" [title]="'Edit ' + t.label + ' (' + t.type + ')'">
            Edit {{ t.label }} ({{ t.type }})
          </legend>
          <button
            type="button"
            class="corner small"
            title="Close the editor; changes are saved as you go"
            (click)="done.emit()"
          >
            Done
          </button>
          <label class="field"
            >Name
            <input
              [attr.maxlength]="limits().tokenNameLength"
              [value]="name()"
              (focus)="typing = true"
              (blur)="typing = false"
              (change)="onName($event)"
            />
          </label>
          @if (isGm() && t.type === 'PC') {
            <label class="field"
              >Controlled by
              <select (change)="actions.assignOwner(t.id, ownerOf($event))">
                <option value="" [selected]="!t.ownerParticipantId">Nobody (GM only)</option>
                @for (p of players(); track p.id) {
                  <option [value]="p.id" [selected]="t.ownerParticipantId === p.id">
                    {{ p.displayName }}
                  </option>
                }
              </select>
            </label>
            @if (!t.ownerParticipantId) {
              <p class="hint">No player can move this token yet.</p>
            }
          }
          <app-image-color-selector
            imageType="TOKEN"
            colorTitle="Shown with the initials when the token has no image"
            [loadImages]="actions.loadTokenImages"
            [imageUrl]="actions.imageUrl"
            [currentImageId]="t.imageId"
            [resetKey]="t.id"
            [clearable]="!!t.imageId"
            [color]="t.color"
            (fileChosen)="actions.setTokenPicture(t.id, $event)"
            (imageChosen)="actions.setTokenImage(t.id, $event.id)"
            (cleared)="actions.clearTokenPicture(t.id)"
            (colorChange)="actions.setTokenColor(t.id, $event)"
          />
          <!-- Where it stands and what it sees: not while the GM has paused the players' moves. -->
          <fieldset class="placement" [disabled]="paused()">
            @if (paused()) {
              <p class="hint">
                {{
                  inParty()
                    ? "The GM has paused the players' moves: the size waits until then."
                    : "The GM has paused the players' moves: size, height and light wait until then."
                }}
              </p>
            }
            <div
              class="field"
              title="How many squares across it is. It grows to the right and down, keeping its top left corner."
            >
              <span
                >Size ({{ cells() }})
                @if (!inParty() && lengthText(sizeOf(t), actions.square()); as length) {
                  <span class="length">· {{ length }}</span>
                }
              </span>
              <app-segmented-control
                label="Token size"
                [options]="sizeChoices()"
                [value]="sizeOf(t)"
                (picked)="actions.setTokenSize(t.id, $event)"
              />
            </div>
            <!-- The GM may type any height; players only where the map gives room. -->
            @if (!inParty() && (isGm() || !keepsOnTheGround(actions.elevationRange()))) {
              <div class="elevation">
                <label class="field" [title]="elevationTitle()">
                  <span
                    >Above the ground ({{ cells() }})
                    @if (elevationLength(t); as length) {
                      <span class="length">· {{ length }}</span>
                    }
                  </span>
                  <input
                    type="number"
                    name="elevation"
                    step="1"
                    [min]="elevationLimits(t).min"
                    [max]="elevationLimits(t).max"
                    [value]="elevationOf(t)"
                    (change)="onElevation($event)"
                  />
                </label>
                @if (elevationOf(t) !== 0) {
                  <button
                    type="button"
                    class="icon"
                    aria-label="Back to the ground"
                    title="Back to the ground"
                    (click)="actions.setTokenElevation(t.id, 0)"
                  >
                    <app-icon name="land" [size]="14" />
                  </button>
                }
              </div>
            }
            @if (dark()) {
              <app-light-fields
                label="Carries a light"
                title="Lights what is around it on dark maps"
                [light]="t.light ?? null"
                [square]="actions.square()"
                [hexes]="cells() === 'hexes'"
                [burns]="isGm() && timeKept()"
                (lightChange)="actions.setTokenLight(t.id, $event)"
              />
            }
          </fieldset>
          @if (isGm() && t.type === 'PC') {
            @if (fogEnabled()) {
              <label class="field">
                <span
                  >Vision ({{ cells() }})
                  @if (lengthText(t.visionRadius, actions.square()); as length) {
                    <span class="length">· {{ length }}</span>
                  }
                </span>
                <input
                  type="number"
                  min="0"
                  [max]="maxVision"
                  [value]="t.visionRadius"
                  (change)="onVision($event)"
                />
              </label>
              @if (dark()) {
                <label
                  class="field"
                  title="How far of its vision it sees without light; the rest must be lit"
                >
                  <span
                    >Dark sight ({{ cells() }})
                    @if (lengthText(t.darkSight ?? 0, actions.square()); as length) {
                      <span class="length">· {{ length }}</span>
                    }
                  </span>
                  <input
                    type="number"
                    name="darkSight"
                    min="0"
                    [max]="maxVision"
                    [value]="t.darkSight ?? 0"
                    (change)="onDarkSight(t, $event)"
                  />
                </label>
              }
              @if (t.visionRadius === 0) {
                <p class="hint">
                  Vision is inactive while the radius is 0.
                  @switch (actions.visionPlace(t.id)) {
                    @case ('PARTY') {
                      Activating it brings {{ t.label }} to the party.
                    }
                    @case ('CORNER') {
                      Drag {{ t.label }} to the start first, or the players explore the corner.
                    }
                  }
                </p>
                <button type="button" (click)="actions.activateVision([t.id])">
                  Activate vision ({{ defaultVision() }} squares)
                </button>
              }
            }
          }
        </fieldset>
      }
    } @else {
      <p class="hint">Click a token to select it.</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    p {
      margin: 0;
    }
    .height {
      margin-top: var(--space-xs);
      font-size: var(--text-sm);
    }
    /* "· 12 m" after a field's name goes to the next line as one. */
    .length {
      white-space: nowrap;
    }
    /* Only groups what a pause holds back: no frame of its own. */
    .placement {
      display: contents;
    }
    .elevation {
      display: flex;
      align-items: flex-end;
      gap: var(--space-xs);
    }
    .elevation .field {
      flex: 1;
    }
    .light-left {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs) var(--space-sm);
      margin-top: var(--space-xs);
      font-size: var(--text-sm);
    }
    ${CARD_CORNER_STYLES}
  `,
})
export class SelectedTokenPanel {
  protected readonly limits = inject(LimitsService).limits;
  readonly token = input.required<Token | null>();
  readonly players = input.required<readonly Participant[]>();
  /** The GM edits every field; a player only ever edits a token they control, and not its owner or vision. */
  readonly isGm = input(false);
  /** Shows the editor instead of the name and description. */
  readonly editing = input(false);
  /** It is in a party of a travel map, where it stands nowhere: no height, light or vision, and no map's scale. */
  readonly inParty = input(false);
  /** Shows the name and description; off when the sheet below shows them. */
  readonly showDescription = input(true);
  /** Whether the editor may be opened from the card: the GM's tokens and a player's own PCs. */
  readonly canEdit = input(false);
  /** A player whose moves the GM has paused: the token's size, height and light cannot be changed meanwhile. */
  readonly paused = input(false);
  /** The pencil on the card, or a double-click or F2 on its name: open the editor. */
  readonly editRequested = output<void>();
  /** Done, or Escape in the editor: back to the name and description. */
  readonly done = output<void>();
  /** Vision only matters under fog of war, so it is set only on maps that have it. */
  readonly fogEnabled = input(false);
  /** Light and dark sight only matter on dark maps, so they are set only on those. */
  readonly dark = input(false);
  /** The vision, in squares, the map gives a PC when its vision is activated. */
  readonly defaultVision = input(DEFAULT_VISION_RADIUS);
  /** The campaign's in-game time: while it is kept, lights burn down, and the card tells how long they have left. */
  readonly time = input<GameTime | null>(null);
  protected readonly timeKept = computed(() => timeRunning(this.time()));
  protected readonly burntOut = burntOut;
  /**
   * Renames the token and changes its color, owner and vision, and its picture: a new one to upload, an existing token
   * image to reuse (searched here), or none.
   */
  protected readonly actions = inject(BoardActions);
  /** What heights are counted in: squares, or hexes on a hex map. */
  protected readonly cells = computed(() =>
    isHexes(this.actions.gridShape()) && !this.inParty() ? 'hexes' : 'squares',
  );
  private readonly settings = inject(SettingsService);
  protected readonly lengthText = lengthText;
  protected readonly sizeOf = sizeOf;
  /** The sizes to pick from, with how wide each is on this map. */
  protected readonly sizeChoices = computed(() =>
    this.inParty()
      ? tokenSizeChoices(NO_SCALE)
      : tokenSizeChoices(this.actions.square(), this.actions.gridShape()),
  );

  /** Set while a text field has focus, so values echoed back by the server do not overwrite what is typed. */
  protected typing = false;
  protected readonly name = signal('');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The token whose editor is open, if any. */
  private readonly editedId = computed(() => (this.editing() ? (this.token()?.id ?? null) : null));
  private readonly injector = inject(Injector);

  constructor() {
    // Follow the selected token (and server edits), but never yank text away while it is being edited.
    effect(() => {
      const t = this.token();
      if (!this.typing) {
        this.name.set(t?.label ?? '');
      }
    });
    // An opened editor takes the focus, on its name, so that Escape closes it right away; once, not on each server echo.
    effect(() => {
      if (this.editedId()) {
        untracked(() =>
          afterNextRender(
            () => this.host.nativeElement.querySelector<HTMLInputElement>('.editor input')?.focus(),
            { injector: this.injector },
          ),
        );
      }
    });
  }

  /** Escape in the editor: saves the field being typed in and closes the editor. */
  protected close(event: Event): void {
    if (!this.editing()) {
      return;
    }
    closeOnEscape(event as KeyboardEvent, () => this.done.emit());
  }

  protected readonly maxVision = MAX_VISION_RADIUS;
  protected readonly elevationOf = elevationOf;
  protected readonly elevationDescription = elevationDescription;

  protected readonly keepsOnTheGround = keepsOnTheGround;

  /** The field's tip, naming the keys as the user has them and how far the map lets PCs/NPCs go. */
  protected readonly elevationTitle = computed(() => {
    const shortcuts = this.settings.shortcuts();
    const keys = `${keyLabel(shortcuts.raise)}/${keyLabel(shortcuts.lower)}`;
    const mac =
      shortcuts.raise === 'pageup' && shortcuts.lower === 'pagedown' ? ' (Fn+↑/↓ on a Mac)' : '';
    const range = this.actions.elevationRange();
    const map = !this.isGm()
      ? `This map: ${rangeText(range, this.actions.gridShape())}, as the GM set it.`
      : keepsOnTheGround(range)
        ? 'This map keeps everybody on the ground until Map › Scale gives it room; you may type any height here.'
        : `This map: ${rangeText(range, this.actions.gridShape())}, as Map › Scale sets it; you may type any height here.`;
    return (
      'How high it is: flying, on a roof, levitating; below 0 under the ground. ' +
      `${keys}${mac} change it within the map's limits, Shift by 5; the ruler counts it. ${map}`
    );
  });

  /**
   * How high and low the field goes: anywhere for the GM; for a player within the map's limits, or as far out as the
   * PC/NPC is now, where the GM put it.
   */
  protected elevationLimits(token: Token): { min: number; max: number } {
    if (this.isGm()) {
      return { min: -MAX_ELEVATION, max: MAX_ELEVATION };
    }
    const { deepest, highest } = this.actions.elevationRange();
    const now = elevationOf(token);
    return { min: Math.min(0 - deepest, now), max: Math.max(highest, now) };
  }

  /** How far above the ground the height typed is in the map's unit, "9 m"; below it "3 m below"; none on it. */
  protected elevationLength(token: Token): string | null {
    const squares = elevationOf(token);
    const length = squares ? lengthText(Math.abs(squares), this.actions.square()) : null;
    return length && squares < 0 ? `${length} below` : length;
  }

  /** What the token's light has left ("40 min left", "burnt out"), while it burns down; null else. */
  protected lightText(token: Token): string | null {
    const time = this.time();
    return lightState(token.light, timeRunning(time) ? time.now : null);
  }

  /** Lights a new light in place of the token's burnt out one. */
  protected async relight(token: Token): Promise<void> {
    try {
      // Got when needed, so the card needs no HTTP until a light is lit anew.
      await this.injector.get(TimeCommands).relight(token.id);
    } catch (e) {
      this.injector
        .get(NoticeService)
        .error(errorText(e, `Could not light a new one for ${token.label}.`));
    }
  }

  /** Sends the new name, unless nothing changed; a blank name puts the token's name back. */
  protected onName(event: Event): void {
    const field = event.target as HTMLInputElement;
    const token = this.token();
    const label = field.value.trim();
    if (!token) {
      return;
    }
    if (!label) {
      field.value = token.label;
      this.name.set(token.label);
      return;
    }
    this.name.set(label);
    if (label !== token.label) {
      this.actions.editToken(token.id, label);
    }
  }

  /**
   * Puts the PC/NPC as high as typed, in whole squares, below the ground too: anywhere for the GM, within the map's
   * limits for a player. A cleared field puts its height back.
   */
  protected onElevation(event: Event): void {
    const token = this.token();
    if (!token) {
      return;
    }
    const elevation = readNumberField(event.target as HTMLInputElement, {
      current: elevationOf(token),
      ...this.elevationLimits(token),
      decimals: 0,
    });
    if (elevation !== null) {
      this.actions.setTokenElevation(token.id, elevation);
    }
  }

  /**
   * Sends the vision typed, within 0 (off) to the most there is. A cleared field (or one that is not a number) puts the
   * token's vision back rather than turning it off: 0 is typed when that is meant.
   */
  protected onVision(event: Event): void {
    const token = this.token();
    if (!token) {
      return;
    }
    const visionRadius = readNumberField(event.target as HTMLInputElement, {
      current: token.visionRadius,
      min: 0,
      max: MAX_VISION_RADIUS,
      decimals: 0,
    });
    if (visionRadius !== null) {
      this.actions.setVision(token.id, visionRadius);
    }
  }

  protected onDarkSight(token: Token, event: Event): void {
    const darkSight = readNumberField(event.target as HTMLInputElement, {
      current: token.darkSight ?? 0,
      min: 0,
      max: MAX_VISION_RADIUS,
      decimals: 0,
    });
    if (darkSight !== null) {
      this.actions.setDarkSight(token, darkSight);
    }
  }

  protected ownerOf(event: Event): string | null {
    return valueOf(event) || null;
  }
}
