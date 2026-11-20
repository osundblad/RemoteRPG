import { Document, isMap, parseDocument } from 'yaml';

/**
 * A YAML file read as a map: the document (for its comments and nodes) and its entries as plain values; or, when it
 * cannot be read as one, why.
 */
export type YamlMap =
  { ok: true; doc: Document; file: Record<string, unknown> } | { ok: false; problems: string[] };

/**
 * Reads {@code text} as a map of entries, where a key given twice keeps its last value. A file that is not YAML, or
 * not a map ({@code notAMap} says what it must give instead), is refused, and so is one the yaml library will not turn
 * into values, such as a file that uses its aliases (*name) so often that reading it could run out of memory.
 */
export function readYamlMap(text: string, notAMap: string): YamlMap {
  try {
    const doc = parseDocument(text, { uniqueKeys: false });
    if (doc.errors.length) {
      return { ok: false, problems: doc.errors.map((e) => e.message.split('\n')[0]) };
    }
    if (!isMap(doc.contents)) {
      return { ok: false, problems: [notAMap] };
    }
    return { ok: true, doc, file: doc.toJS() as Record<string, unknown> };
  } catch (e) {
    // The library throws instead of reporting an error for a file that repeats its aliases too often.
    const aliases = e instanceof ReferenceError && /alias/i.test(e.message);
    return {
      ok: false,
      problems: [
        aliases
          ? 'The file uses its aliases (*name) too often to be read.'
          : 'The file could not be read.',
      ],
    };
  }
}
