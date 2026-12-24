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

/** Of these walls, those the players know of, each as far as they have seen it; {@code known} as the GM's fog has it. */
export function knownStretches(walls: readonly Wall[], known: readonly KnownWall[]): Wall[] {
  const parts = new Map(known.map((part) => [part.id, part]));
  return walls.flatMap((wall) => {
    const part = parts.get(wall.id);
    return part ? [stretchOf(wall, part)] : [];
  });
}

/** The stretch of the wall the players know. */
function stretchOf(wall: Wall, { from, to }: KnownWall): Wall {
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
