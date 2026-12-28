import { HEX_RADIUS, HEX_WIDTH, HexShape } from '../core/hexes';
import {
  CONIFERS,
  DESERT,
  FARMLAND,
  FOREST,
  GRASSLAND,
  HILLS,
  ICE,
  isWater,
  JUNGLE,
  LAKE,
  MARSH,
  MOUNTAINS,
  PEAKS,
  PLAIN,
  SEA,
  TUNDRA,
  UNEXPLORED,
} from './land-kinds';

/** What a tile is drawn with: a canvas's context, or a stand-in in tests. */
export type TileContext = CanvasRenderingContext2D;

const TERRAIN_COLORS: Readonly<Record<number, string>> = {
  [UNEXPLORED]: '#32343e',
  [SEA]: '#27597d',
  [LAKE]: '#3b86ad',
  [PLAIN]: '#a9b872',
  [HILLS]: '#b3a566',
  [MOUNTAINS]: '#94897b',
  [PEAKS]: '#c9c8c9',
};

/** On open ground the vegetation gives the color; hills and mountains keep some of their own under it. */
const VEGETATION_COLORS: Readonly<Record<number, string>> = {
  [GRASSLAND]: '#9dbb66',
  [FARMLAND]: '#cdbb62',
  [FOREST]: '#6b9a50',
  [CONIFERS]: '#4d7a57',
  [JUNGLE]: '#3a7a45',
  [MARSH]: '#7d9a7c',
  [DESERT]: '#dcc07c',
  [TUNDRA]: '#aab39c',
  [ICE]: '#e6f1f3',
};

/** How much of the vegetation's color a hex takes, by its terrain. */
const VEGETATION_SHARE: Readonly<Record<number, number>> = {
  [PLAIN]: 1,
  [HILLS]: 0.5,
  [MOUNTAINS]: 0.25,
  [PEAKS]: 0.15,
};

/** Room around a tile's hex, in board pixels, so tiles side by side in one picture do not run into each other. */
export const TILE_MARGIN = 3;

/** How large a tile is, in board pixels: the hex and the room around it. */
export function tileSize(shape: HexShape): { width: number; height: number } {
  const long = 2 * HEX_RADIUS + 2 * TILE_MARGIN;
  const short = HEX_WIDTH + 2 * TILE_MARGIN;
  return shape === 'HEX_FLAT' ? { width: long, height: short } : { width: short, height: long };
}

/**
 * Draws a hex of the land with its middle at (0, 0) of {@code g}: its color, and the symbols of its terrain and
 * vegetation, so the color is never all that tells two apart. The same picture is on the map and in the palette.
 */
export function drawHexTile(
  g: TileContext,
  shape: HexShape,
  terrain: number,
  vegetation: number,
): void {
  hexPath(g, shape);
  g.fillStyle = TERRAIN_COLORS[terrain];
  g.fill();
  if (terrain !== UNEXPLORED && !isWater(terrain) && VEGETATION_COLORS[vegetation]) {
    g.globalAlpha = VEGETATION_SHARE[terrain];
    g.fillStyle = VEGETATION_COLORS[vegetation];
    g.fill();
    g.globalAlpha = 1;
  }
  g.strokeStyle = terrain === UNEXPLORED ? '#ffffff14' : '#0000002e';
  g.lineWidth = 1;
  g.stroke();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  drawTerrain(g, terrain);
  if (terrain !== UNEXPLORED && !isWater(terrain)) {
    drawVegetation(g, terrain, vegetation);
  }
}

/** Draws only a hex's edges, light on dark so that they show on any picture under them. */
export function drawHexEdges(g: TileContext, shape: HexShape): void {
  hexPath(g, shape);
  g.lineWidth = 2.5;
  g.strokeStyle = '#00000060';
  g.stroke();
  g.lineWidth = 1;
  g.strokeStyle = '#ffffffb0';
  g.stroke();
}

function hexPath(g: TileContext, shape: HexShape): void {
  const turn = shape === 'HEX_FLAT' ? 0 : Math.PI / 6;
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = turn + (i * Math.PI) / 3;
    const x = HEX_RADIUS * Math.cos(angle);
    const y = HEX_RADIUS * Math.sin(angle);
    if (i) {
      g.lineTo(x, y);
    } else {
      g.moveTo(x, y);
    }
  }
  g.closePath();
}

function triangle(g: TileContext, x: number, y: number, w: number, h: number, color: string): void {
  g.beginPath();
  g.moveTo(x - w, y + h);
  g.lineTo(x, y - h);
  g.lineTo(x + w, y + h);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.strokeStyle = '#26302aa0';
  g.lineWidth = 1.5;
  g.stroke();
}

function drawTerrain(g: TileContext, terrain: number): void {
  if (isWater(terrain)) {
    g.strokeStyle = '#ffffff40';
    g.lineWidth = 1.7;
    for (const y of terrain === SEA ? [-9, 1, 11] : [-2, 8]) {
      g.beginPath();
      g.moveTo(-12, y);
      g.quadraticCurveTo(-6, y - 5, 0, y);
      g.quadraticCurveTo(6, y + 5, 12, y);
      g.stroke();
    }
  } else if (terrain === HILLS) {
    g.strokeStyle = '#5b5230';
    g.lineWidth = 2;
    for (const [x, y] of [
      [-9, 14],
      [9, 10],
    ]) {
      g.beginPath();
      g.arc(x, y + 4, 10, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
    }
  } else if (terrain === MOUNTAINS || terrain === PEAKS) {
    const size = terrain === PEAKS ? 1.25 : 1;
    triangle(g, 9, 5, 10 * size, 10 * size, '#857a6d');
    triangle(g, -5, 3, 12 * size, 14 * size, '#9c9082');
    if (terrain === PEAKS) {
      triangle(g, -5, 3 - 9 * size, 4.4 * size, 5 * size, '#ffffff'); // snow
    }
  }
}

function drawVegetation(g: TileContext, terrain: number, vegetation: number): void {
  const plain = terrain === PLAIN;
  const spots: readonly (readonly [number, number])[] = plain
    ? [
        [-12, 4],
        [0, -8],
        [12, 5],
        [-1, 14],
      ]
    : [
        [-15, -11],
        [2, -17],
        [15, -9],
      ];
  const size = plain ? 1 : 0.75;
  switch (vegetation) {
    case GRASSLAND:
      g.strokeStyle = '#55722f90';
      g.lineWidth = 1.5;
      spots.forEach(([x, y]) => {
        g.beginPath();
        g.moveTo(x - 3, y - 4);
        g.lineTo(x, y);
        g.lineTo(x + 3, y - 4);
        g.stroke();
      });
      break;
    case FARMLAND:
      g.strokeStyle = '#7f6d28b0';
      g.lineWidth = 1.7;
      (plain ? [-11, -3, 5, 13] : [-18, -11]).forEach((y) => {
        g.beginPath();
        g.moveTo(-14, y + 2);
        g.lineTo(14, y - 3);
        g.stroke();
      });
      break;
    case FOREST:
    case JUNGLE:
      spots.forEach(([x, y]) => {
        g.beginPath();
        g.arc(x, y, 7 * size, 0, 2 * Math.PI);
        g.fillStyle = vegetation === FOREST ? '#457238' : '#1f5730';
        g.fill();
        g.strokeStyle = '#264020a0';
        g.lineWidth = 1.2;
        g.stroke();
        if (vegetation === JUNGLE) {
          g.beginPath();
          g.moveTo(x - 4 * size, y - 1);
          g.quadraticCurveTo(x, y - 7 * size, x + 4 * size, y - 1);
          g.strokeStyle = '#8fd07c';
          g.lineWidth = 1.6;
          g.stroke();
        }
      });
      break;
    case CONIFERS:
      spots.forEach(([x, y]) => triangle(g, x, y, 6 * size, 9 * size, '#2f5c40'));
      break;
    case MARSH:
      g.strokeStyle = '#2f544f';
      g.lineWidth = 1.5;
      spots.forEach(([x, y]) => {
        g.beginPath();
        g.moveTo(x - 6, y);
        g.lineTo(x + 6, y);
        g.moveTo(x, y);
        g.lineTo(x, y - 7);
        g.moveTo(x - 3, y);
        g.lineTo(x - 5, y - 5);
        g.moveTo(x + 3, y);
        g.lineTo(x + 5, y - 5);
        g.stroke();
      });
      break;
    case DESERT:
      g.fillStyle = '#9a7c37';
      [...spots, [-18, -8], [18, -6]].forEach(([x, y]) => {
        g.beginPath();
        g.arc(x, y, 1.6, 0, 2 * Math.PI);
        g.fill();
      });
      break;
    case TUNDRA:
      g.strokeStyle = '#6d7560';
      g.lineWidth = 1.6;
      spots.forEach(([x, y]) => {
        g.beginPath();
        g.moveTo(x - 5, y);
        g.lineTo(x + 5, y);
        g.stroke();
      });
      break;
    case ICE:
      g.strokeStyle = '#7fb0c0';
      g.lineWidth = 1.5;
      spots.forEach(([x, y]) => {
        for (let i = 0; i < 3; i++) {
          const angle = (i * Math.PI) / 3;
          g.beginPath();
          g.moveTo(x - 5 * Math.cos(angle), y - 5 * Math.sin(angle));
          g.lineTo(x + 5 * Math.cos(angle), y + 5 * Math.sin(angle));
          g.stroke();
        }
      });
      break;
  }
}
