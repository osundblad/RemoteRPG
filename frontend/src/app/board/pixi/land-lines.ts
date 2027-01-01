import { Container, Mesh, MeshGeometry, Texture } from 'pixi.js';
import type { TravelSite } from '../../core/models';
import type { HexLand } from '../../travel/land';
import { DIRECTIONS, LandGrid } from '../../travel/land-grid';
import { lineShapes } from '../../travel/line-shapes';
import { Bridge, Piece, roadLines, siteRoad } from '../../travel/road-lines';
import { lineBetween } from '../../travel/line-between';

const RIVER_COLOR = 0x2f7fae;
export const ROAD_COLOR = 0xd9b77a;
const ROAD_EDGE_COLOR = 0x5a4526;
const BRIDGE_COLOR = 0xf3e4c0;
/** How long and wide a bridge is, in board pixels. */
const BRIDGE_LENGTH = 14;
const BRIDGE_WIDTH = 11;
/** How many hexes across and down the lines are drawn together. */
export const PART = 20;

/** The lines of some hexes: the rivers, the roads and the planks of the bridges. */
type Lines = Record<'rivers' | 'roads' | 'planks', Piece[]>;

/** What is drawn of the lines, from the bottom up: all of one on the whole map before the next. */
const COATS: readonly { of: keyof Lines; width: number; color: number; round: boolean }[] = [
  { of: 'rivers', width: 6, color: RIVER_COLOR, round: true },
  { of: 'roads', width: 7, color: ROAD_EDGE_COLOR, round: true },
  { of: 'planks', width: BRIDGE_WIDTH, color: ROAD_EDGE_COLOR, round: false },
  { of: 'planks', width: BRIDGE_WIDTH - 4, color: BRIDGE_COLOR, round: false },
  { of: 'roads', width: 3.5, color: ROAD_COLOR, round: true },
];

/** Where a site is, for the road to it. */
type Place = Pick<TravelSite, 'hex' | 'place'>;

/**
 * The rivers and roads of a travel map, drawn in parts of {@link PART} x {@link PART} hexes, so that a change draws anew
 * only the parts it is in.
 */
export class LandLines {
  readonly layer = new Container();
  private readonly coats = COATS.map(() => this.layer.addChild(new Container()));
  /** What is drawn of each part, by its number. */
  private readonly drawn = new Map<number, Mesh[]>();

  /** Draws the lines at the hexes {@code changed} anew, or all of them. */
  draw(
    grid: LandGrid,
    at: (index: number) => HexLand,
    sites: readonly Place[],
    changed: Iterable<number> | 'all',
  ): void {
    for (const [part, hexes] of parts(grid, changed)) {
      this.erase(part);
      const lines = linesOf(grid, at, sites, hexes);
      const meshes: Mesh[] = [];
      COATS.forEach(({ of, width, color, round }, i) => {
        if (lines[of].length) {
          const mesh = new Mesh({
            geometry: new MeshGeometry(lineShapes(lines[of], width, round)),
            texture: Texture.WHITE,
            tint: color,
          });
          this.coats[i].addChild(mesh);
          meshes.push(mesh);
        }
      });
      if (meshes.length) {
        this.drawn.set(part, meshes);
      }
    }
  }

  clear(): void {
    [...this.drawn.keys()].forEach((part) => this.erase(part));
  }

  private erase(part: number): void {
    this.drawn.get(part)?.forEach((mesh) => {
      const { geometry } = mesh;
      mesh.destroy();
      geometry.destroy(true); // which does not go with the mesh
    });
    this.drawn.delete(part);
  }
}

/** The parts of the map with a hex whose lines may look different after the change, and all the hexes of each. */
function parts(grid: LandGrid, changed: Iterable<number> | 'all'): Map<number, number[]> {
  const across = Math.ceil(grid.columns / PART);
  const partOf = (hex: number) =>
    Math.floor((hex % grid.columns) / PART) + across * Math.floor(hex / grid.columns / PART);
  const wanted = new Set<number>();
  if (changed !== 'all') {
    for (const hex of changed) {
      // What a hex's own lines look like depends on those of the hexes next to it.
      grid.around(hex, 1).forEach((near) => wanted.add(partOf(near)));
    }
  }
  const hexes = new Map<number, number[]>();
  if (changed === 'all' || wanted.size) {
    for (let hex = 0; hex < grid.size; hex++) {
      const part = partOf(hex);
      if (changed === 'all' || wanted.has(part)) {
        const others = hexes.get(part);
        if (others) {
          others.push(hex);
        } else {
          hexes.set(part, [hex]);
        }
      }
    }
  }
  return hexes;
}

function linesOf(
  grid: LandGrid,
  at: (index: number) => HexLand,
  sites: readonly Place[],
  hexes: readonly number[],
): Lines {
  const rivers = hexes.flatMap((hex) =>
    DIRECTIONS.flatMap((_, direction): Piece[] =>
      at(hex).lines & (1 << direction)
        ? [lineBetween(grid, hex, grid.next(hex, direction), 'river')]
        : [],
    ),
  );
  const { pieces, bridges } = roadLines(grid, at, hexes);
  const here = new Set(hexes);
  const toSites = sites
    .filter((site) => here.has(site.hex))
    .map((site) => siteRoad(grid, at, site))
    .filter((piece) => piece !== null);
  return { rivers, roads: [...pieces, ...toSites], planks: bridges.map(plank) };
}

function plank({ at: { x, y }, along }: Bridge): Piece {
  const half = BRIDGE_LENGTH / 2;
  return [
    { x: x - along.x * half, y: y - along.y * half },
    { x: x + along.x * half, y: y + along.y * half },
  ];
}
