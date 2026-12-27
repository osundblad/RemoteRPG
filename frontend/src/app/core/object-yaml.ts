import { leftOut } from './left-out';
import { LONGEST_NAME, shown, tooLongName, unknownKeys } from './plain-values';
import { readYamlMap } from './yaml-map';

/** The smallest size of an object, in squares. */
export const MIN_OBJECT_SIZE = 0.1;
/** The largest size of an object, in squares. */
export const MAX_OBJECT_SIZE = 50;

/** An object to make, as a file describes it. */
export interface ObjectDraft {
  name: string | null;
  /** Markdown, or null for none. */
  description: string | null;
  /** In squares; of a round object the diameter, and {@link height} the same. */
  width: number;
  height: number;
  round: boolean;
  /** As #rrggbb or #rrggbbaa, or null for the color new objects get. */
  color: string | null;
}

/** An object file read, with the entries left out because they could not be used; or, when it is none, why. */
export type ObjectFile =
  { ok: true; object: ObjectDraft; ignored: string[] } | { ok: false; problems: string[] };

const KEYS = ['type', 'name', 'description', 'width', 'height', 'round', 'color'];

/**
 * Reads an object file, e.g.
 *
 * <pre>
 * type: Object
 * name: Oak chest
 * description: Locked, *heavy*
 * width: 2
 * height: 1
 * color: "#8b4513"
 * </pre>
 *
 * A size not given is one square, and {@code round: true} makes a disc {@code width} squares across. What cannot be
 * used (unknown entries, a size out of range) is left out; only a file that is not YAML, or not a list of entries, is
 * refused.
 */
export function objectFromYaml(text: string): ObjectFile {
  const read = readYamlMap(text, 'The file must list type, name, description, width and height.');
  if (!read.ok) {
    return read;
  }
  const { file } = read;
  const ignored = leftOut([...read.ignored, ...unknownKeys(file, KEYS)]);
  const given = (key: string): unknown => file[key] ?? null;

  const textOf = (key: string): string | null => {
    const value = given(key);
    if (value === null) {
      return null;
    }
    if (!['string', 'number', 'boolean'].includes(typeof value)) {
      ignored.push(key);
      return null;
    }
    return String(value).trim() || null;
  };
  const sizeOf = (key: string): number => {
    const value = given(key);
    if (value === null) {
      return 1;
    }
    const size = typeof value === 'number' ? Math.round(value * 100) / 100 : NaN;
    if (!(size >= MIN_OBJECT_SIZE && size <= MAX_OBJECT_SIZE)) {
      ignored.push(`${key} ${shown(value)}`);
      return 1;
    }
    return size;
  };

  let name = textOf('name');
  if (name && name.length > LONGEST_NAME) {
    ignored.push(`name ${tooLongName(name)}`);
    name = null;
  }
  const description = textOf('description');
  const width = sizeOf('width');
  const height = sizeOf('height');
  const round = given('round');
  if (round !== null && typeof round !== 'boolean') {
    ignored.push(`round ${shown(round)}`);
  }
  let color = textOf('color');
  if (color && !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color)) {
    ignored.push(`color ${color}`);
    color = null;
  }
  const object: ObjectDraft = {
    name,
    description,
    width,
    height: round === true ? width : height,
    round: round === true,
    color: color?.toLowerCase() ?? null,
  };
  return { ok: true, object, ignored };
}
