import { isRecord } from '../core/plain-values';
import { readJson, writeJson } from '../core/storage';
import type { LineCap } from './pixi/pencil';

/** What a hand-drawn picture of the map shows, as chosen before it is drawn. */
export interface SketchOptions {
  /** The grid only inside the rooms (under the floors), as on many hand-drawn dungeon maps; else everywhere. */
  gridInRooms: boolean;
  /** The rock outside thin walls hatched, as on Dyson Logos's maps (see {@code hatching}). */
  hatching: boolean;
  /** How the walls' ends are drawn. */
  wallCaps: LineCap;
}

/** The options before any were chosen in this browser: as the picture was drawn before there were any. */
export const DEFAULT_SKETCH_OPTIONS: SketchOptions = {
  gridInRooms: false,
  hatching: true,
  wallCaps: 'round',
};

/** Where this browser keeps the options chosen last. */
const STORAGE_KEY = 'rrpg.sketchOptions';

const CAPS: readonly LineCap[] = ['butt', 'round', 'square'];

/** The options chosen last in this browser, each one not kept (or kept wrong) its default. */
export function rememberedSketchOptions(): SketchOptions {
  const kept = readJson(STORAGE_KEY, isRecord, {});
  return {
    gridInRooms:
      typeof kept['gridInRooms'] === 'boolean'
        ? kept['gridInRooms']
        : DEFAULT_SKETCH_OPTIONS.gridInRooms,
    hatching:
      typeof kept['hatching'] === 'boolean' ? kept['hatching'] : DEFAULT_SKETCH_OPTIONS.hatching,
    wallCaps: CAPS.includes(kept['wallCaps'] as LineCap)
      ? (kept['wallCaps'] as LineCap)
      : DEFAULT_SKETCH_OPTIONS.wallCaps,
  };
}

/** Keeps the options in this browser, for the next picture (a convenience: without storage they are not kept). */
export function rememberSketchOptions(options: SketchOptions): void {
  writeJson(STORAGE_KEY, options);
}
