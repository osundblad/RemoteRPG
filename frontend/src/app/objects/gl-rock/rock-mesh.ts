/**
 * @license
 * Ported from gl-rock (https://github.com/Erkaman/gl-rock), example/rock.js, scrape.js and sphere.js: the generation of
 * a rock's mesh.
 *
 * This software is released under the MIT license:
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
 *
 * gl-rock is by Eric Arnebäck.
 */

import { perlin3, random, Random } from '../noise';

/**
 * A rock as gl-rock makes one: a sphere with parts of it scraped flat (each spot's neighbourhood projected onto a disk
 * a little inside the surface, which makes flat faces and, where disks meet, edges and hollows), then distorted a
 * little by noise, and stretched along its axes. y is up.
 *
 * Changes from the original: the seeded random numbers and the noise are this project's; the noise moves each point
 * out from the middle, where gl-rock moved it along (1, 1, 1); and the sphere is made once and copied.
 */

export type Vec3 = [number, number, number];

/** What shapes a rock: gl-rock's mesh settings, with its bounds. */
export interface RockShape {
  /** How fine the noise that distorts the rock is (0.5 to 5). */
  noiseScale: number;
  /** How far the noise moves the surface (0 to 0.5). */
  noiseStrength: number;
  /** How many spots are scraped flat (0 to 15). */
  scrapeCount: number;
  /** How far apart the scraped spots are at least (0.1 to 1), where that can be had. */
  scrapeMinDist: number;
  /** How deep each scrape cuts (0.1 to 0.6). */
  scrapeStrength: number;
  /** How wide each scrape is (0.1 to 0.5). */
  scrapeRadius: number;
  /** The stretch along x, y (up) and z (1 to 2 each). */
  scale: Vec3;
}

/** gl-rock's defaults. */
export const DEFAULT_SHAPE: RockShape = {
  noiseScale: 2,
  noiseStrength: 0.2,
  scrapeCount: 7,
  scrapeMinDist: 0.8,
  scrapeStrength: 0.2,
  scrapeRadius: 0.3,
  scale: [1, 1, 1],
};

export interface RockMesh {
  positions: Vec3[];
  /** Triangles, as three indexes into the positions each. */
  cells: [number, number, number][];
  /** Each position's normal: the faces round it, weighted by their area. */
  normals: Vec3[];
}

/** The sphere's resolution, as in gl-rock. */
const STACKS = 20;
const SLICES = 20;

interface Sphere {
  positions: Vec3[];
  cells: [number, number, number][];
  normals: Vec3[];
  /** Each position's neighbours along the faces. */
  neighbours: number[][];
}

/** A UV sphere of radius 1: quads between the poles' fans, as gl-rock's sphere.js makes it. */
function makeSphere(): Sphere {
  const positions: Vec3[] = [];
  const normals: Vec3[] = [];
  const cells: [number, number, number][] = [];
  let index = 0;
  for (let i = 1; i < STACKS; i++) {
    const phi = (i / STACKS) * Math.PI;
    const stackBase = index;
    for (let j = 0; j < SLICES; j++) {
      const theta = (j / SLICES) * Math.PI * 2;
      const p: Vec3 = [
        Math.cos(theta) * Math.sin(phi),
        Math.cos(phi),
        Math.sin(theta) * Math.sin(phi),
      ];
      positions.push(p);
      normals.push([...p]);
      if (i + 1 !== STACKS) {
        const last = j + 1 === SLICES;
        const i1 = index;
        const i2 = last ? stackBase : index + 1;
        const i3 = index + SLICES;
        const i4 = last ? stackBase + SLICES : index + SLICES + 1;
        cells.push([i1, i2, i3], [i4, i3, i2]);
      }
      index++;
    }
  }
  const top = index++;
  positions.push([0, 1, 0]);
  normals.push([0, 1, 0]);
  const bottom = index;
  positions.push([0, -1, 0]);
  normals.push([0, -1, 0]);
  for (let i = 0; i < SLICES; i++) {
    cells.push([(i + 1) % SLICES, i, top]);
    cells.push([bottom, bottom - 1 - SLICES + i, bottom - 1 - SLICES + ((i + 1) % SLICES)]);
  }
  const neighbours = positions.map(() => new Set<number>());
  for (const cell of cells) {
    for (let k = 0; k < 3; k++) {
      neighbours[cell[k]].add(cell[(k + 2) % 3]).add(cell[(k + 1) % 3]);
    }
  }
  return { positions, cells, normals, neighbours: neighbours.map((s) => [...s]) };
}

let sphere: Sphere | null = null;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const distanceSq = (a: Vec3, b: Vec3) => dot(sub(a, b), sub(a, b));

/** The point projected onto the plane through r0 with the normal n. */
function project(n: Vec3, r0: Vec3, p: Vec3): Vec3 {
  const t = dot(n, sub(r0, p)) / dot(n, n);
  return [p[0] + n[0] * t, p[1] + n[1] * t, p[2] + n[2] * t];
}

/**
 * Scrapes the rock at the position {@code at}: from there out, over its neighbours, every position is projected onto
 * the plane {@code strength} inside it, as long as it lands within the scrape's reach of the plane's centre. (As in
 * gl-rock, the squared distance is compared with the radius.)
 */
function scrape(
  at: number,
  positions: Vec3[],
  normals: Vec3[],
  neighbours: number[][],
  strength: number,
  radius: number,
): void {
  const done = new Array<boolean>(positions.length).fill(false);
  const n = normals[at];
  const centre = positions[at];
  const r0: Vec3 = [
    centre[0] - n[0] * strength,
    centre[1] - n[1] * strength,
    centre[2] - n[2] * strength,
  ];
  const stack = [at];
  while (stack.length > 0) {
    const i = stack.pop()!;
    if (done[i]) {
      continue;
    }
    done[i] = true;
    const projected = project(n, r0, positions[i]);
    if (distanceSq(projected, r0) >= radius) {
      continue;
    }
    positions[i] = projected;
    normals[i] = n;
    stack.push(...neighbours[i]);
  }
}

/** Each position's normal, from the faces round it, weighted by their area (the larger, the more). */
export function vertexNormals(positions: Vec3[], cells: [number, number, number][]): Vec3[] {
  const normals: Vec3[] = positions.map(() => [0, 0, 0]);
  for (const [a, b, c] of cells) {
    const u = sub(positions[b], positions[a]);
    const v = sub(positions[c], positions[a]);
    const face: Vec3 = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    for (const i of [a, b, c]) {
      normals[i][0] += face[0];
      normals[i][1] += face[1];
      normals[i][2] += face[2];
    }
  }
  return normals.map((n) => {
    const length = Math.hypot(n[0], n[1], n[2]) || 1;
    return [n[0] / length, n[1] / length, n[2] / length];
  });
}

/** Makes a rock of the shape: the same shape and seed always make the same rock. */
export function makeRock(shape: RockShape, seed: number): RockMesh {
  sphere ??= makeSphere();
  const rand: Random = random(seed);
  const positions = sphere.positions.map((p): Vec3 => [...p]);
  const normals = sphere.normals.map((n): Vec3 => [...n]);

  // The spots to scrape, apart from each other where that can be found in a hundred tries.
  const spots: number[] = [];
  for (let i = 0; i < Math.round(shape.scrapeCount); i++) {
    for (let attempt = 1; ; attempt++) {
      const spot = Math.floor(positions.length * rand());
      const near = spots.some(
        (s) => Math.sqrt(distanceSq(positions[s], positions[spot])) < shape.scrapeMinDist,
      );
      if (!near || attempt >= 100) {
        spots.push(spot);
        break;
      }
    }
  }
  for (const spot of spots) {
    scrape(spot, positions, normals, sphere.neighbours, shape.scrapeStrength, shape.scrapeRadius);
  }

  // Distorted a little by noise, out from the middle or in towards it, then stretched.
  const noiseSeed = Math.floor(rand() * 2 ** 31);
  const distorted = positions.map((p): Vec3 => {
    const noise =
      shape.noiseStrength *
      perlin3(shape.noiseScale * p[0], shape.noiseScale * p[1], shape.noiseScale * p[2], noiseSeed);
    const length = Math.hypot(p[0], p[1], p[2]) || 1;
    const k = 1 + noise / length;
    return [p[0] * k * shape.scale[0], p[1] * k * shape.scale[1], p[2] * k * shape.scale[2]];
  });
  return {
    positions: distorted,
    cells: sphere.cells,
    normals: vertexNormals(distorted, sphere.cells),
  };
}
