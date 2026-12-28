import { Injectable, signal } from '@angular/core';
import type { TravelPicture } from '../core/models';
import { readJson, writeJson } from '../core/storage';
import { LandGrid } from './land-grid';
import type { HexShape } from '../core/hexes';

/** Where this browser keeps how much of the picture shows through the land painted over it, in percent. */
const KEY = 'rrpg.travel.pictureThrough';
/** At most this much, in percent, so that what is painted can still be told. */
export const MOST_THROUGH = 90;

/** The limits of a picture painted over; the server has the same. */
export const MIN_PICTURE_PERCENT = 1;
export const MAX_PICTURE_PERCENT = 10_000;

/** How many pixels a picture is wide and high. */
export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

/** How much of the picture a GM paints a travel map over shows through the land painted, as they left it last. */
@Injectable({ providedIn: 'root' })
export class PictureThrough {
  private readonly kept = signal(readJson(KEY, isPercent, 35));
  /** In percent: with 0 the land is solid everywhere, as the players see it. */
  readonly percent = this.kept.asReadonly();

  set(percent: number): void {
    if (isPercent(percent)) {
      this.kept.set(percent);
      writeJson(KEY, percent);
    }
  }
}

function isPercent(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= MOST_THROUGH;
}

/** The picture as large as fits on the board of a travel map, in the middle of it. */
export function pictureOver(
  grid: LandGrid,
  imageId: string | null,
  picture: PictureSize,
): TravelPicture {
  const fit = Math.min(grid.width / picture.width, grid.height / picture.height);
  const scale = Math.max(
    MIN_PICTURE_PERCENT / 100,
    Math.min(MAX_PICTURE_PERCENT / 100, Math.round(fit * 1e4) / 1e4),
  );
  return {
    imageId,
    scale,
    x: middle(grid.width, picture.width * scale),
    y: middle(grid.height, picture.height * scale),
  };
}

/** Where what is {@code length} long begins, to lie in the middle of what is {@code all} long. */
function middle(all: number, length: number): number {
  return Math.round((all - length) / 2) || 0; // never -0
}

/** How many rows of hexes, {@code columns} across, come nearest to a picture's proportions; at least one. */
export function rowsFor(shape: HexShape, columns: number, picture: PictureSize): number {
  const wanted = (new LandGrid(shape, columns, 2).width * picture.height) / picture.width;
  const two = new LandGrid(shape, columns, 2).height;
  const each = new LandGrid(shape, columns, 3).height - two;
  return Math.max(1, Math.round(2 + (wanted - two) / each));
}
