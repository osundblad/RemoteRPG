import { hash, unitHash } from './noise';

/*
 * Voronoi noise, ported to TypeScript from Material Maker's Voronoi node
 * (https://github.com/RodZill4/material-maker, addons/material_maker/nodes/voronoi.mmg), itself based on Inigo Quilez's
 * "Voronoi - distances" (https://www.shadertoy.com/view/ldl3W8). Its cells are not tiled here, and each cell's point
 * comes from this project's hash.
 *
 * The MIT License
 * Copyright © 2013 Inigo Quilez
 *
 * MIT License
 * Copyright (c) 2018-present Rodolphe Suescun and contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
 * rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of
 * the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
 * WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 * OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

/** Where a point lies among Voronoi cells, measured in cells. */
export interface VoronoiPoint {
  /** How far the point is from its cell's border (the line halfway to the nearest other cell's point). */
  border: number;
  /** How far the point is from its own cell's point. */
  centre: number;
  /** Its cell's own number, from 0 to 1, the same all over the cell. */
  cell: number;
}

/** A cell's point: somewhere within its square, by as much as {@code randomness} lets it stray from the corner. */
function pointOf(cx: number, cy: number, seed: number, randomness: number): [number, number] {
  return [
    (randomness * hash(cx, cy, seed)) / 4294967296,
    (randomness * hash(cx, cy, seed + 1)) / 4294967296,
  ];
}

/**
 * Voronoi noise at (x, y), in cells of size 1, each with a point placed at random in its square (from its corner, by
 * {@code randomness} from 0, a grid, to 1): which cell's point is nearest, how far it is, and how far the nearest border
 * is. Two passes as Inigo Quilez's: the nearest point among the 3 × 3 squares around, then the nearest border among the
 * 5 × 5 around that point's square, measured exactly (along the line between the two points, not just their distance).
 */
export function voronoi(x: number, y: number, seed: number, randomness = 1): VoronoiPoint {
  const nx = Math.floor(x);
  const ny = Math.floor(y);
  const fx = x - nx;
  const fy = y - ny;
  let nearest = 8;
  let rx = 0;
  let ry = 0;
  let gx = 0;
  let gy = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const [ox, oy] = pointOf(nx + i, ny + j, seed, randomness);
      const dx = i + ox - fx;
      const dy = j + oy - fy;
      const d = dx * dx + dy * dy;
      if (d < nearest) {
        nearest = d;
        rx = dx;
        ry = dy;
        gx = i;
        gy = j;
      }
    }
  }
  let border = 8;
  for (let j = -2; j <= 2; j++) {
    for (let i = -2; i <= 2; i++) {
      const cx = gx + i;
      const cy = gy + j;
      const [ox, oy] = pointOf(nx + cx, ny + cy, seed, randomness);
      const dx = cx + ox - fx;
      const dy = cy + oy - fy;
      // Halfway between the two points, along the line from the nearest one to this one.
      const lx = dx - rx;
      const ly = dy - ry;
      const l2 = lx * lx + ly * ly;
      if (l2 > 0.00001) {
        border = Math.min(border, (0.5 * (rx + dx) * lx + 0.5 * (ry + dy) * ly) / Math.sqrt(l2));
      }
    }
  }
  return {
    border,
    centre: Math.sqrt(nearest),
    cell: unitHash(nx + gx, ny + gy, seed + 2),
  };
}
