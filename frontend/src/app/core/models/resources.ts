import type { CharacterSheet } from './sheet';

/** The most a resource can hold, and the highest number a maximum can be. */
export const MOST_OF_A_RESOURCE = 999;
/** The most resources a campaign can have, as the server allows. */
export const MAX_RESOURCES = 20;
export const MAX_RESOURCE_NAME = 40;
export const MAX_RESOURCE_FORMULA = 200;
/** The most rests a campaign can have, as the server allows. */
export const MAX_RESTS = 5;
export const MAX_REST_NAME = 30;

/**
 * Something a character spends and gets back, which the campaign defines for its sheets: magic points, spell slots,
 * arrows, luck, or a meta-currency the GM hands out (Bennies, Inspiration). Its maximum is one of: a number
 * ({@code max}), a formula reading the sheet's stats and attributes ({@code formula}, e.g. {@code $POW}), each
 * character's own ({@code ownMax}: a sheet without one does not have the resource), or none (all three missing: a
 * counter, such as arrows). A new resource has no id until it is saved.
 */
export interface Resource {
  id: string | null;
  name: string;
  max: number | null;
  formula: string | null;
  ownMax: boolean;
  /** Only PCs have it, NPCs not. */
  pcsOnly: boolean;
  /** The name of the campaign's rest that brings it back; null when nothing does. */
  rest: string | null;
  /** A rest empties it rather than filling it, and it starts empty: something that counts up (failed death saves). */
  restEmpties: boolean;
  /** Everybody sees how much each PC has, and its changes go in the Dice log. */
  everyone: boolean;
}

/** One of the campaign's rests, e.g. a Short and a Long rest; {@code heals} also brings back all hit points. */
export interface Rest {
  name: string;
  heals: boolean;
}

/** The rests of a campaign that has named none. */
export const DEFAULT_RESTS: readonly Rest[] = [{ name: 'Rest', heals: false }];

/**
 * How much of one of the campaign's resources a character has, worked out by the server: {@code max} is null for a
 * counter without one, and also when its formula failed, with the {@code error} (missing: none).
 */
export interface ResourceAmount {
  id: string;
  name: string;
  current: number;
  max: number | null;
  error?: string | null;
}

/** The GM's new list of resources and rests. */
export interface ResourcesRequest {
  resources: Resource[];
  rests: Rest[];
}

/** A change to a character's resource: to a {@code value}, or by {@code add}; {@code undo} takes back a Dice log line. */
export interface SetResourceRequest {
  resourceId: string;
  value?: number | null;
  add?: number | null;
  undo?: string | null;
}

/**
 * The sheet after a resource changed. A change everybody sees went in the Dice log on the {@code line} (null: none),
 * where it changed from {@code from}, which taking it back puts back.
 */
export interface ResourceChanged {
  sheet: CharacterSheet;
  line: string | null;
  from: number | null;
}

/**
 * A rest the GM gave: its name, the PCs who rested (by name), what taking it back is asked with, and from when to when
 * it moved the in-game time on (null or missing: it did not).
 */
export interface RestDone {
  undoId: string;
  rest: string;
  names: string[];
  from?: number | null;
  to?: number | null;
}
