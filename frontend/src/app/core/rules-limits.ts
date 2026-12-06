/**
 * The server's limits on a campaign's settings, as the settings files' readers (campaign-settings-yaml.ts,
 * gear-yaml.ts, hit-location-yaml.ts) check them: what is past them is left out and named among the ignored.
 */

/** Stats, skills (and their entries, groups included), abbreviations, states and the length of a name. */
export const MAX_STATS = 24;
export const MAX_SKILLS = 100;
export const MAX_SKILL_ENTRIES = 150;
export const MAX_ABBREVIATION = 8;
export const MAX_STATES = 24;
export const MAX_NAME = 40;

/** Pieces of gear and weapons. */
export const MAX_GEAR = 100;

/** Derived values, with names of at most this many characters. */
export const MAX_DERIVED = 20;
export const MAX_DERIVED_NAME = 40;

/**
 * Hit location tables, their locations and the numbers they are rolled with, the ways a table is rolled on, and the
 * dice rolled.
 */
export const MAX_TABLES = 12;
export const MAX_HIT_ROLLS = 6;
export const MAX_LOCATIONS = 24;
export const MAX_LOCATION_NUMBER = 999;
export const MIN_DIE = 2;
export const MAX_DIE = 100;
export const DEFAULT_DIE = 20;

/**
 * Initiative: the longest formula, the most tie-breakers, and the most turns a round and cards drawn a PC/NPC may
 * have (more are taken as these).
 */
export const MAX_INITIATIVE_FORMULA = 500;
export const MAX_INITIATIVE_TIES = 3;
export const MAX_INITIATIVE_TURNS = 10;
export const MAX_INITIATIVE_CARDS_DRAWN = 5;
