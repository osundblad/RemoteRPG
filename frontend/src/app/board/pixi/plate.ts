import { Circle, Container, FederatedPointerEvent, Graphics, Text } from 'pixi.js';
import type { DistanceLabel } from '../distances';

const PLATE_COLOR = 0x111827;
const PLATE_PADDING_X = 7;
const PLATE_PADDING_Y = 4;
/** How wide the plate's buttons (the eye, the ×) are, in screen pixels. */
const BUTTON_SIZE = 20;

/** What a plate shows on its right: a button to show a GM's measure, a mark that it is the GMs' only, or nothing. */
export type EyeLook = 'button' | 'hidden' | 'shown' | 'none';

/** What of a plate the pointer is on: one of its buttons (the eye, the ×), or the rest of it. */
export type PlatePart = 'button' | 'plate';

/** What a plate says, beside the length: another's name, the eye, a line under the length, and whether it has a ×. */
export interface PlateExtras {
  /** Another's name, under the rest; empty on the viewer's own. */
  name: string;
  eye: EyeLook;
  /** A line under the length ("2 PCs · 1 NPC"); empty for none. */
  detail?: string;
  /** Whether the × that takes it away shows. */
  close?: boolean;
}

/**
 * The label beside a measure or an area template, or above a token being dragged: the length ("10.5 m") with the
 * squares beside it in smaller letters, a line under them (what an area template catches), another's name, the eye
 * that shows a GM's own to the players, and the × that takes it away. They are drawn in screen space.
 */
export class Plate {
  readonly container = new Container();
  private readonly background = new Graphics();
  private readonly length = plateText(15, '700', 0xffffff);
  private readonly squares = plateText(12, '500', 0xcbd5e1);
  private readonly detail = plateText(12, '600', 0xe2e8f0);
  private readonly name = plateText(11, '600', 0xffffff);
  /** The eye, to press on the viewer's own (a GM's) to show it to the players. */
  readonly eye = new Container();
  private readonly eyeIcon = new Graphics();
  private eyeLook: EyeLook = 'none';
  /** The ×, to press to take it away. */
  readonly close = new Container();

  /**
   * @param show shows the viewer's own to the players, when the eye is pressed (null: the eye only marks)
   * @param close takes it away, when the × is pressed (null: no ×)
   * @param solid whether the plate takes the pointer, as a popover does: a press on it is its own and starts nothing
   *     on the board under it (false: presses go through it, for one that follows a token being dragged)
   */
  constructor(
    show: (() => void) | null,
    close: (() => void) | null = null,
    private readonly solid = true,
  ) {
    this.container.eventMode = 'passive';
    // Under the board's stage every shape drawn catches the pointer: the words are left out, so that a press on them
    // is the plate's (the background's), or goes through a see-through one.
    for (const words of [this.length, this.squares, this.detail, this.name]) {
      words.eventMode = 'none';
    }
    this.background.eventMode = solid ? 'static' : 'none';
    if (solid) {
      this.background.on('pointerdown', (e: FederatedPointerEvent) => e.stopPropagation());
    }
    this.container.addChild(
      this.background,
      this.length,
      this.squares,
      this.detail,
      this.name,
      this.eye,
      this.close,
    );
    this.eye.addChild(this.eyeIcon);
    this.eye.visible = false;
    this.eye.eventMode = 'none';
    if (show) {
      button(this.eye, () => {
        if (this.eyeLook === 'button') {
          show();
        }
      });
    }
    this.close.visible = false;
    this.close.eventMode = 'none';
    if (close) {
      this.close.addChild(drawClose(new Graphics()));
      button(this.close, close);
    }
  }

  /**
   * What of the plate the pointer is on: one of its buttons (a press there is the button's to answer), the rest of a
   * solid plate, or none of it.
   */
  partOf(target: unknown): PlatePart | null {
    if ([this.eye, this.close].some((part) => part === target && part.eventMode === 'static')) {
      return 'button';
    }
    return this.solid && target === this.background ? 'plate' : null;
  }

  /** Writes the plate anew (only what changed), and lays it out. */
  update(label: DistanceLabel, extras: PlateExtras): void {
    const { name, eye, detail = '', close = false } = extras;
    this.length.text = label.length;
    this.squares.text = label.squares ?? '';
    this.squares.visible = !!label.squares;
    this.detail.text = detail;
    this.detail.visible = !!detail;
    this.name.text = name;
    this.name.visible = !!name;
    if (eye !== this.eyeLook) {
      this.eyeLook = eye;
      drawEye(this.eyeIcon, eye);
      this.eye.visible = eye !== 'none';
      this.eye.eventMode = eye === 'button' ? 'static' : 'none';
    }
    const closes = close && this.close.children.length > 0;
    this.close.visible = closes;
    this.close.eventMode = closes ? 'static' : 'none';
    this.layout();
  }

  /** Puts the plate's {@code anchor} (0 to 1 across and down it) at a point on the screen. */
  placeAt(x: number, y: number, anchorX: number, anchorY: number): void {
    const { width, height } = this.size();
    this.container.position.set(Math.round(x - width * anchorX), Math.round(y - height * anchorY));
  }

  /** How large the plate is, in screen pixels. */
  size(): { width: number; height: number } {
    const bounds = this.background.getLocalBounds();
    return { width: bounds.width, height: bounds.height };
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private layout(): void {
    const { length, squares, detail, name, eye, close } = this;
    let x = PLATE_PADDING_X;
    const rowHeight = Math.max(length.height, eye.visible || close.visible ? BUTTON_SIZE : 0);
    length.position.set(x, PLATE_PADDING_Y + (rowHeight - length.height) / 2);
    x += length.width;
    if (squares.visible) {
      x += 6;
      // On the line of the length's letters, which are larger.
      squares.position.set(x, length.y + length.height - squares.height - 1);
      x += squares.width;
    }
    for (const part of [eye, close]) {
      if (part.visible) {
        x += 6;
        part.position.set(x, PLATE_PADDING_Y + (rowHeight - BUTTON_SIZE) / 2);
        x += BUTTON_SIZE;
      }
    }
    let width = x + PLATE_PADDING_X;
    let height = PLATE_PADDING_Y * 2 + rowHeight;
    for (const line of [detail, name]) {
      if (line.visible) {
        line.position.set(PLATE_PADDING_X, height - PLATE_PADDING_Y);
        width = Math.max(width, line.width + PLATE_PADDING_X * 2);
        height += line.height;
      }
    }
    this.background
      .clear()
      .roundRect(0, 0, width, height, 6)
      .fill({ color: PLATE_COLOR, alpha: 0.88 })
      .stroke({ width: 1, color: 0xffffff, alpha: 0.18 });
  }
}

/**
 * The eye of a measure's or template's plate: the viewer's own, a GM's ({@code private}), let go of and not shown yet,
 * has the button to show it; a GM's not shown to the players is marked so for the GMs who see it; one shown has the
 * open eye once its GM showed it.
 */
export function eyeOf(
  mine: boolean,
  view: { shown: boolean; ended: boolean },
  isPrivate: boolean,
): EyeLook {
  if (mine && !isPrivate) {
    return 'none'; // a player's: everybody sees it anyway
  }
  if (view.shown) {
    return mine ? 'shown' : 'none';
  }
  return mine && view.ended ? 'button' : 'hidden';
}

/**
 * Makes a part of the plate a round button: a press on it starts no measure, pan or ping beneath it. The board's
 * pointer gives it a hand as the pointer comes onto it (BoardPointer.updateCursor).
 */
function button(part: Container, pressed: () => void): void {
  part.hitArea = new Circle(BUTTON_SIZE / 2, BUTTON_SIZE / 2, BUTTON_SIZE / 2 + 2);
  part.on('pointerdown', (e: FederatedPointerEvent) => e.stopPropagation());
  part.on('pointertap', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    pressed();
  });
}

function plateText(size: number, weight: '500' | '600' | '700', fill: number): Text {
  return new Text({
    text: '',
    style: { fontFamily: 'system-ui, sans-serif', fontSize: size, fontWeight: weight, fill },
  });
}

/** The eye on a plate: crossed out while a GM's measure is theirs only, open once shown, a button to show it. */
function drawEye(icon: Graphics, look: EyeLook): void {
  icon.clear();
  if (look === 'none') {
    return;
  }
  const c = BUTTON_SIZE / 2;
  if (look === 'button') {
    icon.circle(c, c, c).fill({ color: 0xffffff, alpha: 0.16 });
  }
  const alpha = look === 'button' ? 1 : 0.75;
  icon
    .moveTo(3, c)
    .quadraticCurveTo(c, 3, BUTTON_SIZE - 3, c)
    .quadraticCurveTo(c, BUTTON_SIZE - 3, 3, c)
    .stroke({ width: 1.6, color: 0xffffff, alpha })
    .circle(c, c, 2.4)
    .fill({ color: 0xffffff, alpha });
  if (look !== 'shown') {
    icon
      .moveTo(4, BUTTON_SIZE - 4)
      .lineTo(BUTTON_SIZE - 4, 4)
      .stroke({ width: 1.6, color: 0xffffff, alpha });
  }
}

/** The × on a plate, on a faint disc as the eye's button is. */
function drawClose(icon: Graphics): Graphics {
  const c = BUTTON_SIZE / 2;
  return icon
    .circle(c, c, c)
    .fill({ color: 0xffffff, alpha: 0.16 })
    .moveTo(6, 6)
    .lineTo(BUTTON_SIZE - 6, BUTTON_SIZE - 6)
    .moveTo(BUTTON_SIZE - 6, 6)
    .lineTo(6, BUTTON_SIZE - 6)
    .stroke({ width: 1.8, color: 0xffffff, cap: 'round' });
}
