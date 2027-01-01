import { wallLines } from '../../core/walls';
import { Container, Graphics } from 'pixi.js';
import type { Floor, Wall } from '../../core/models';
import type { RenderState } from './board-api';
import { SELECTION_COLOR, Viewer } from './board-context';
import { DrawnWith, pencilSprite } from './pencil';
import type { Rect } from '../rect';
import { sketchedWalls, wallOpenings } from './sketched-walls';
import {
  dashedLine,
  doorColor,
  doorRectangle,
  hiddenSecretColor,
  openingEnds,
  secretDoorMark,
  strokeWallRun,
  wallChains,
  wallColor,
  wallDrawnWidth,
  wallWidth,
  windowColor,
  windowMark,
  windowThickness,
} from './wall-shapes';

/** The walls, doors and windows of the map, drawn above the fog so they keep a sharp edge where it fades out. */
export class WallLayer {
  readonly layer = new Graphics();
  /**
   * What the walls were last drawn from. The board's state is never changed in place, so the same walls array means
   * the same walls: comparing it is enough, where serializing every wall on each render (as often as every 40 ms
   * while someone drags) was not cheap on a map of many walls.
   */
  private wallsDrawn: {
    walls: RenderState['walls'];
    doorThickness: number;
    mediumWallThickness: number;
    thickWallThickness: number;
    isGm: boolean;
  } | null = null;

  /** Just under the walls: a glow along those selected with the wall select tool. */
  readonly highlight = new Graphics();
  /** The walls, doors and windows selected with the wall select tool. */
  private selected: ReadonlySet<string> = new Set();

  constructor(private readonly viewer: Viewer) {
    // Under the interactive stage every visible shape catches the pointer; this only draws.
    this.layer.eventMode = 'none';
    this.highlight.eventMode = 'none';
  }

  /** The walls selected with the wall select tool, to glow; none to glow no more. */
  setSelected(ids: readonly string[]): void {
    this.selected = new Set(ids);
    this.drawHighlight();
  }

  /** The walls, doors and windows selected, of those drawn. */
  selectedWalls(): readonly Wall[] {
    return this.wallsDrawn?.walls.filter((w) => this.selected.has(w.id)) ?? [];
  }

  /** How wide a wall, door or window is drawn across its line, in board pixels. */
  drawnWidth(wall: Wall): number {
    const drawn = this.wallsDrawn;
    if (!drawn) {
      return 0;
    }
    const widths = { medium: drawn.mediumWallThickness, thick: drawn.thickWallThickness };
    return wallDrawnWidth(wall, widths, drawn.doorThickness);
  }

  /** A glow along each selected wall, door or window, a little wider than it is drawn. */
  private drawHighlight(): void {
    const g = this.highlight.clear();
    for (const wall of this.selectedWalls()) {
      const width = this.drawnWidth(wall);
      for (const { x1, y1, x2, y2 } of wallLines(wall)) {
        g.moveTo(x1, y1).lineTo(x2, y2);
      }
      // One stroke of all its lines, so they are no brighter where they meet
      g.stroke({ width: width + 12, color: SELECTION_COLOR, alpha: 0.55, cap: 'round' });
    }
  }

  /**
   * Walls, doors and secret doors in the color the GM drew them in: a wall as a solid line as thick as it is (thin,
   * medium or thick, centered on its line; see {@link wallWidth}), walls alike (color, thickness and ends) that meet end
   * to end drawn as one line round their corners, its free ends flat, round or square as the walls' ends are (see
   * {@link wallStrokeEnds}) but cut flat where a door or window ends (see {@link strokeWallRun}); a door as a
   * rectangle in that opening, a little apart from the walls
   * (filled when closed, a faint fill with a solid outline when open) and a secret door as a dashed line while
   * hidden; once revealed, as a door marked with a purple dashed outline and a center diamond. A window is a thin
   * rectangle: pale glass with a pane line when open, filled with shutter slats when closed. Walls drawn before
   * colors existed keep the old look: red for the GM and brown for players, doors orange when closed and green when
   * open, hidden secret doors purple. The game master gets all of them and can click a door to open or close it, or
   * a hidden secret door to reveal it. With fog of war on, players receive the walls they have explored and the
   * doors (also revealed secret doors) whose center they have seen; a secret door they have not found arrives as a
   * plain wall.
   *
   * Returns whether the walls were drawn anew, so what the wall eraser would take can be shown anew too.
   */
  sync(state: RenderState): boolean {
    const isGm = this.viewer.isGm;
    // The door and wall thicknesses and the viewer's role change how the walls look, so they redraw them too.
    const drawn = this.wallsDrawn;
    if (
      drawn &&
      drawn.walls === state.walls &&
      drawn.doorThickness === state.doorThickness &&
      drawn.mediumWallThickness === state.mediumWallThickness &&
      drawn.thickWallThickness === state.thickWallThickness &&
      drawn.isGm === isGm
    ) {
      return false;
    }
    this.wallsDrawn = {
      walls: state.walls,
      doorThickness: state.doorThickness,
      mediumWallThickness: state.mediumWallThickness,
      thickWallThickness: state.thickWallThickness,
      isGm,
    };
    const widths = { medium: state.mediumWallThickness, thick: state.thickWallThickness };
    const g = this.layer.clear();
    // The plain walls first, in runs of walls alike, under the doors and windows that run up to them.
    const runs = new Map<
      string,
      {
        width: number;
        color: number | string;
        alpha: number;
        cap: Wall['cap'];
        segments: number[][];
      }
    >();
    for (const wall of state.walls) {
      if (wall.kind === 'WALL') {
        const width = wallWidth(wall.thickness, widths);
        const { color, alpha } = wallColor(wall, isGm);
        const cap = wall.cap ?? 'ROUND';
        const key = `${color}/${alpha}/${width}/${cap}`;
        const run = runs.get(key) ?? { width, color, alpha, cap, segments: [] };
        run.segments.push(...wallLines(wall).map((l) => [l.x1, l.y1, l.x2, l.y2]));
        runs.set(key, run);
      }
    }
    // A wall's end at a door or window is cut flat for it, whatever the wall's ends.
    const atOpening = openingEnds(state.walls);
    for (const { width, color, alpha, cap, segments } of runs.values()) {
      if (alpha === 0) {
        continue; // wholly see-through: it blocks the view, but nothing is drawn
      }
      for (const chain of wallChains(segments)) {
        strokeWallRun(g, chain, { width, color, alpha }, cap, atOpening);
      }
    }
    for (const wall of state.walls) {
      const secret = wall.kind === 'SECRET_DOOR';
      if (wall.kind === 'WALL') {
        continue;
      } else if (secret && !wall.revealed) {
        // A hidden secret door blocks like a wall and is shown to the GM as a dashed line, as thick as the wall it
        // hides in.
        dashedLine(g, wall.x1, wall.y1, wall.x2, wall.y2);
        g.stroke({
          width: wallWidth(wall.thickness, widths),
          color: hiddenSecretColor(wall),
          alpha: 0.95,
        });
      } else if (wall.kind === 'WINDOW') {
        const thickness = windowThickness(state.doorThickness);
        windowMark(
          g,
          wall.x1,
          wall.y1,
          wall.x2,
          wall.y2,
          thickness,
          windowColor(wall),
          wall.doorOpen,
        );
      } else {
        // A door (or a revealed secret door) is a rectangle: as long as the opening, as thick as the GM chose.
        // In its own color an open door is only outlined, so open and closed still tell apart.
        const color = doorColor(wall);
        const corners = doorRectangle(wall.x1, wall.y1, wall.x2, wall.y2, state.doorThickness);
        g.poly(corners).fill({ color, alpha: wall.color && wall.doorOpen ? 0.25 : 0.9 });
        if (secret) {
          // A revealed secret door keeps the open/closed fill, but a purple dashed outline and a purple diamond
          // at its center set it apart from an ordinary door, for everybody.
          secretDoorMark(g, corners, state.doorThickness);
        } else {
          g.poly(corners).stroke({ width: 2, color, alpha: 0.95 });
        }
      }
    }
    this.drawHighlight();
    return true;
  }

  /** The rectangles of the doors and windows as drawn, in map pixels (see {@link wallOpenings}); none before walls. */
  openings(): number[][] {
    const drawn = this.wallsDrawn;
    return drawn ? wallOpenings(drawn.walls, drawn.doorThickness) : [];
  }

  /**
   * The walls, doors and windows over {@code area} as if drawn by hand in pencil (or pen, {@code drawnWith}), for a
   * picture of the board, with the
   * rock outside thin walls hatched where {@code floors} show which side is room, each wall ending as its own ends say
   * (see {@link sketchedWalls}): one sheet per color, {@code pixels} of it to a map pixel, together placed just under the
   * walls as drawn, which the picture hides. Null when there are no walls. Whoever asked for it destroys it, with its
   * children and their textures.
   */
  sketch(
    area: Rect,
    pixels: number,
    floors: readonly Floor[] = [],
    drawnWith: DrawnWith = 'pencil',
    hatchingColor: string | null = null,
  ): Container | null {
    const drawn = this.wallsDrawn;
    if (!drawn || drawn.walls.length === 0) {
      return null;
    }
    const sketch = new Container();
    const widths = { medium: drawn.mediumWallThickness, thick: drawn.thickWallThickness };
    for (const { color, lines } of sketchedWalls(
      drawn.walls,
      drawn.doorThickness,
      drawn.isGm,
      area,
      widths,
      floors,
      hatchingColor,
    )) {
      sketch.addChild(pencilSprite(lines, area, pixels, color, [], null, drawnWith));
    }
    const parent = this.layer.parent;
    parent?.addChildAt(sketch, parent.getChildIndex(this.layer));
    return sketch;
  }
}
