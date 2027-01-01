import type { KnownWall, Wall } from './models';

/**
 * What a wall, door or window is and does by its kind and state: whether it stops tokens, blocks the view, is drawn as
 * an opening, and so on. The same rules as the server's where it has them.
 */

/**
 * Whether a wall stops a dragged token, as the server has it: walls, closed doors, secret doors not found or closed,
 * and windows, open or not.
 */
export function stopsTokens(wall: Wall): boolean {
  switch (wall.kind) {
    case 'DOOR':
      return !wall.doorOpen;
    case 'SECRET_DOOR':
      return !(wall.revealed && wall.doorOpen);
    default:
      return true;
  }
}

/**
 * Whether a wall is one a player means to stop at rather than go round: a closed door, or a secret door found and
 * closed. A token dragged at it stops there, so it can be opened.
 */
export function isClosedDoor(wall: Wall): boolean {
  return (
    (wall.kind === 'DOOR' || (wall.kind === 'SECRET_DOOR' && !!wall.revealed)) && !wall.doorOpen
  );
}

/** Whether a wall blocks the view, as the server has it: open doors and windows do not. */
export function blocksView(wall: Wall): boolean {
  return wall.kind === 'WALL' || wall.kind === 'SECRET_DOOR' || !wall.doorOpen;
}

/**
 * Whether a wall is drawn as an opening in the walls: a door, a window or a revealed secret door. Any other (a plain
 * wall, or a hidden secret door, which looks like one) is drawn as a plain wall.
 */
export function isOpening(wall: Wall): boolean {
  return (
    wall.kind === 'DOOR' ||
    wall.kind === 'WINDOW' ||
    (wall.kind === 'SECRET_DOOR' && !!wall.revealed)
  );
}

/** Whether the wall is drawn as a thin line: a thin plain wall, or a hidden secret door, which looks like one. */
export function isThinWall(wall: Wall): boolean {
  const thin = !wall.thickness || wall.thickness === 'THIN';
  return thin && !isOpening(wall);
}

/** Whether the wall is a secret door the GM has revealed, which Ctrl/Cmd+click hides again. */
export function isFoundSecretDoor(wall: Wall): boolean {
  return wall.kind === 'SECRET_DOOR' && !!wall.revealed;
}

/** A wall's points from one end to the other, x0, y0, x1, y1, ...: two, and its bends between them. */
export function wallPoints(wall: Pick<Wall, 'x1' | 'y1' | 'x2' | 'y2' | 'bends'>): number[] {
  return [wall.x1, wall.y1, ...(wall.bends ?? []), wall.x2, wall.y2];
}

/**
 * The straight lines a wall is made of, each as a wall of its own that looks and blocks as it does and has its id: the
 * wall itself when it is straight, and without its gaps.
 */
export function wallLines(wall: Wall): Wall[] {
  if (!wall.bends?.length) {
    return [wall];
  }
  const points = wallPoints(wall);
  const lines: Wall[] = [];
  for (let i = 0; 2 * i + 3 < points.length; i++) {
    if (!wall.gaps?.includes(i)) {
      const [x1, y1, x2, y2] = points.slice(2 * i, 2 * i + 4);
      lines.push({ ...wall, x1, y1, x2, y2, bends: null, gaps: null });
    }
  }
  return lines;
}

/** The lines of walls that bend, kept by the array of walls: a state's walls are never changed in place. */
const linesOf = new WeakMap<readonly Wall[], readonly Wall[]>();

/**
 * The walls with each that bends as its straight lines ({@link wallLines}), for what works on straight walls. The same
 * array for the same walls, and the very one given when none bends.
 */
export function straightWalls(walls: readonly Wall[]): readonly Wall[] {
  if (!walls.some((wall) => wall.bends?.length)) {
    return walls;
  }
  let lines = linesOf.get(walls);
  if (!lines) {
    lines = walls.flatMap(wallLines);
    linesOf.set(walls, lines);
  }
  return lines;
}

/** Of these walls, those the players know of, each as far as they have seen it; {@code known} as the GM's fog has it. */
export function knownStretches(walls: readonly Wall[], known: readonly KnownWall[]): Wall[] {
  const parts = new Map<string, KnownWall[]>();
  for (const part of known) {
    parts.set(part.id, [...(parts.get(part.id) ?? []), part]);
  }
  return walls.flatMap((wall) =>
    (parts.get(wall.id) ?? []).flatMap(({ from, to }) => wallStretch(wall, from, to)),
  );
}

/**
 * The stretch of the wall from {@code from} to {@code to}, parts (0 to 1) of its length along its bends, as straight
 * walls.
 */
export function wallStretch(wall: Wall, from: number, to: number): Wall[] {
  const lines = wallLines(wall);
  const lengths = lines.map((line) => Math.hypot(line.x2 - line.x1, line.y2 - line.y1));
  const whole = lengths.reduce((sum, length) => sum + length, 0);
  let start = 0;
  return lines.flatMap((line, i) => {
    const length = lengths[i];
    // A straight wall's own parts as they are, with no sums that could put them a hair off
    const a = lines.length === 1 ? from : Math.max(0, (from * whole - start) / length);
    const b = lines.length === 1 ? to : Math.min(1, (to * whole - start) / length);
    start += length;
    return a < b || lines.length === 1 ? [partOf(line, a, b)] : [];
  });
}

function partOf(wall: Wall, from: number, to: number): Wall {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  return {
    ...wall,
    x1: wall.x1 + dx * from,
    y1: wall.y1 + dy * from,
    x2: wall.x1 + dx * to,
    y2: wall.y1 + dy * to,
  };
}
