import { Document, isAlias, isMap, isScalar, isSeq, parseDocument, ScalarTag, visit } from 'yaml';
import { cut } from './plain-values';

/**
 * A YAML file read as a map: the document (for its comments and nodes) and its entries as plain values; or, when it
 * cannot be read as one, why.
 */
export type YamlMap =
  { ok: true; doc: Document; file: Record<string, unknown> } | { ok: false; problems: string[] };

/** How many of a file's errors are named. */
const NAMED_ERRORS = 5;

/**
 * The first errors of a document read from {@code text} with {@code prettyErrors: false}, with their places. The
 * library's own way copies the error's line for each, which takes very long for many errors on a long line.
 */
export function yamlErrors(doc: Document, text: string): string[] {
  return doc.errors.slice(0, NAMED_ERRORS).map(({ message, pos }) => {
    const said = cut(message.split('\n')[0]);
    if (pos[0] < 0) {
      return said;
    }
    const lines = text.slice(0, pos[0]).split('\n');
    return `${said} at line ${lines.length}, column ${lines.at(-1)!.length + 1}`;
  });
}

/** Why a file with very many aliases is not read. */
export const TOO_MANY_ALIASES = 'The file uses its aliases (*name) too often to be read.';
/** The most aliases a file may have: each may stand for much of the file, and finding what it does takes long. */
const MOST_ALIASES = 200;

/** Whether the document has more aliases than a file may. */
export function repeatsTooMuch(doc: Document): boolean {
  let aliases = 0;
  visit(doc, {
    Alias: () => (++aliases > MOST_ALIASES ? visit.BREAK : undefined),
  });
  return aliases > MOST_ALIASES;
}

/**
 * Reads {@code text} as a map of entries, where a key given twice keeps its last value. A file that is not YAML, or
 * not a map ({@code notAMap} says what it must give instead), is refused, and so is one the yaml library will not turn
 * into values, such as a file that uses its aliases (*name) so often that reading it could run out of memory.
 */
export function readYamlMap(text: string, notAMap: string): YamlMap {
  try {
    const doc = parseDocument(text, { uniqueKeys: false, prettyErrors: false });
    if (doc.errors.length) {
      return { ok: false, problems: yamlErrors(doc, text) };
    }
    if (repeatsTooMuch(doc)) {
      return { ok: false, problems: [TOO_MANY_ALIASES] };
    }
    if (!isMap(doc.contents)) {
      return { ok: false, problems: [notAMap] };
    }
    return { ok: true, doc, file: doc.toJS() as Record<string, unknown> };
  } catch (e) {
    // The library throws instead of reporting an error for a file that repeats its aliases too often.
    const aliases = e instanceof ReferenceError && /excessive alias/i.test(e.message);
    return {
      ok: false,
      problems: [aliases ? TOO_MANY_ALIASES : 'The file could not be read.'],
    };
  }
}

/**
 * The entry {@code key} of the document's map (of one given twice, the last) as plain values, with its numbers and
 * booleans as the text the file has: {@code syn: +2} is "+2", where YAML reads the number 2. Undefined without the key.
 */
export function entryAsWritten(doc: Document, key: string): unknown {
  if (!isMap(doc.contents)) {
    return undefined;
  }
  const pair = doc.contents.items.filter((p) => keyText(p.key) === key).at(-1);
  return pair ? asWritten(doc, pair.value) : undefined;
}

function asWritten(doc: Document, node: unknown): unknown {
  if (isAlias(node)) {
    const anchored = node.resolve(doc);
    // A map or list is not walked: it may hold the alias itself.
    return isScalar(anchored) ? asWritten(doc, anchored) : node.toJS(doc);
  }
  if (isMap(node)) {
    return Object.fromEntries(
      node.items.map((p) => [keyText(p.key), asWritten(doc, p.value)] as const),
    );
  }
  if (isSeq(node)) {
    return node.items.map((item) => asWritten(doc, item));
  }
  if (isScalar(node)) {
    return typeof node.value === 'number' || typeof node.value === 'boolean'
      ? (node.source ?? String(node.value))
      : node.value;
  }
  return node ?? null;
}

/** A map's key as plain values have it. */
function keyText(key: unknown): string {
  return String(isScalar(key) ? key.value : key);
}

/** A number written in a file as it is, without quotes: {@code +2} (see {@link WRITTEN_NUMBERS}). */
export class WrittenNumber {
  constructor(readonly text: string) {}
}

/** The tag a document needs to write {@link WrittenNumber}s. */
export const WRITTEN_NUMBERS: ScalarTag = {
  tag: 'tag:yaml.org,2002:float',
  default: true,
  identify: (value) => value instanceof WrittenNumber,
  resolve: (text) => text,
  stringify: ({ value }) => (value as WrittenNumber).text,
};
