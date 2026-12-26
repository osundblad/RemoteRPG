import {
  Document,
  isAlias,
  isCollection,
  isMap,
  isScalar,
  isSeq,
  Lexer,
  Node,
  parseDocument,
  ScalarTag,
  SchemaOptions,
  visit,
} from 'yaml';
import { leftOut } from './left-out';
import { cut, isRecord, LONGEST_NAME, tooLongName } from './plain-values';

/**
 * A YAML file read as a map: the document (for its comments and nodes) and its entries as plain values, without
 * those whose names are too long ({@code ignored} names them); or, when it cannot be read as one, why.
 */
export type YamlMap =
  | { ok: true; doc: Document; file: Record<string, unknown>; ignored: string[] }
  | { ok: false; problems: string[] };

/** How many of a file's errors are named. */
const NAMED_ERRORS = 5;

/**
 * The first errors of a document read from {@code text} with {@code prettyErrors: false}, with their places. The
 * library's own way copies the error's line for each, which takes very long for many errors on a long line.
 */
function yamlErrors(doc: Document, text: string): string[] {
  return doc.errors.slice(0, NAMED_ERRORS).map(({ message, pos }) => {
    const said = cut(message.split('\n')[0]);
    if (pos[0] < 0) {
      return said;
    }
    return `${said} ${placeIn(text, pos[0])}`;
  });
}

/** Where in the text a character is, as a message says it. */
function placeIn(text: string, at: number): string {
  const lines = text.slice(0, at).split('\n');
  return `at line ${lines.length}, column ${lines.at(-1)!.length + 1}`;
}

/** Why a file is not read whose maps and lists are very deep within each other. */
export const TOO_DEEP = 'The file has maps or lists too deep within each other to be read.';
/** How many maps and lists may be within each other. */
const MOST_NESTED = 50;

/**
 * The document of a YAML text, with its errors in it; null when its maps and lists are more than {@link MOST_NESTED}
 * deep within each other, which takes the library very long to read, or fails. A key given twice is no error, and the
 * errors have no line copied into them ({@link yamlProblems} says where they are).
 */
export function yamlDocument(
  text: string,
  customTags?: SchemaOptions['customTags'],
): Document | null {
  try {
    if (nestsBrackets(text)) {
      return null;
    }
    const doc = parseDocument(text, { uniqueKeys: false, prettyErrors: false, customTags });
    let deep = false;
    visit(doc, {
      Collection: (_, __, path) => {
        deep = path.filter(isCollection).length >= MOST_NESTED;
        return deep ? visit.BREAK : undefined;
      },
    });
    return deep ? null : doc;
  } catch {
    return null;
  }
}

/** Whether the text's lists and maps in brackets are too deep, told without reading what they hold. */
function nestsBrackets(text: string): boolean {
  let depth = 0;
  let isText = false; // the lexer gives a sign before a text, which may be a bracket or the sign itself
  for (const piece of new Lexer().lex(text)) {
    if (isText) {
      isText = false;
    } else if (piece === '\x1f') {
      isText = true;
    } else if (piece === '[' || piece === '{') {
      if (++depth > MOST_NESTED) {
        return true;
      }
    } else if (piece === ']' || piece === '}') {
      depth = Math.max(0, depth - 1);
    }
  }
  return false;
}

/** Why a file with very many aliases is not read. */
const TOO_MANY_ALIASES = 'The file uses its aliases (*name) too often to be read.';
/** The most aliases a file may have: each may stand for much of the file, and finding what it does takes long. */
const MOST_ALIASES = 200;

/** Whether the document has more aliases than a file may. */
function repeatsTooMuch(doc: Document): boolean {
  let aliases = 0;
  visit(doc, {
    Alias: () => (++aliases > MOST_ALIASES ? visit.BREAK : undefined),
  });
  return aliases > MOST_ALIASES;
}

/** Why a file is not read whose aliases repeat what has aliases of its own. */
const ALIASES_IN_ALIASES = 'The file repeats with an alias (*name) what has aliases itself.';
/** Why a file is not read whose aliases repeat very much. */
const ALIASES_OF_MUCH = 'The file repeats too much with its aliases (*name) to be read.';
/** Why a file is not read with an alias of nothing. */
const ALIAS_OF_NOTHING = 'The file has an alias (*name) of nothing before it.';
/** How many maps, lists, names and values all of a file's aliases may stand for together. */
const MOST_REPEATED = 50_000;

/**
 * Why the document's aliases cannot be read: one stands for a map or list that has aliases of its own (or is within
 * it) or for nothing, or together they stand for too much. Null when they can.
 */
function aliasProblem(doc: Document): string | null {
  const anchored = new Map<string, Node>();
  const repeating = new Set<unknown>();
  let repeated = 0;
  let problem: string | null = null;
  visit(doc, (_, node, path) => {
    if (isAlias(node)) {
      path.filter(isCollection).forEach((within) => repeating.add(within));
      const target = anchored.get(node.source);
      if (!target) {
        problem = ALIAS_OF_NOTHING;
      } else if (repeating.has(target)) {
        problem = ALIASES_IN_ALIASES;
      } else {
        visit(target, () => (++repeated > MOST_REPEATED ? visit.BREAK : undefined));
        problem = repeated > MOST_REPEATED ? ALIASES_OF_MUCH : null;
      }
      return problem ? visit.BREAK : undefined;
    }
    if ((isCollection(node) || isScalar(node)) && node.anchor) {
      anchored.set(node.anchor, node); // given again, it stands for the later one from there on
    }
    return undefined;
  });
  return problem;
}

/**
 * Whether the key puts the entries of other maps into its map, rather than being a name: {@code <<} without quotes in a
 * file of YAML 1.1, or a key tagged so.
 */
function mergesMaps(doc: Document, key: unknown): boolean {
  if (!isScalar(key)) {
    return false;
  }
  const merges = doc.schema.tags.some((t) => t.tag === 'tag:yaml.org,2002:merge' && t.default);
  return (
    typeof key.value === 'symbol' ||
    (merges && key.value === '<<' && (key.type ?? 'PLAIN') === 'PLAIN')
  );
}

/**
 * Why a document read from {@code text} with {@code prettyErrors: false} cannot be used: its errors, too many aliases
 * or aliases of too much, or a map or list given as a name, which is always a text. Null when it can.
 */
export function yamlProblems(doc: Document, text: string): string[] | null {
  if (doc.errors.length) {
    return yamlErrors(doc, text);
  }
  if (repeatsTooMuch(doc)) {
    return [TOO_MANY_ALIASES];
  }
  const aliases = aliasProblem(doc);
  if (aliases) {
    return [aliases];
  }
  let problem: string | null = null;
  visit(doc, {
    Pair: (_, { key }) => {
      if (isCollection(key)) {
        problem = `A map or list is given as a name ${placeIn(text, key.range?.[0] ?? 0)}`;
      } else if (mergesMaps(doc, key)) {
        problem = 'The file puts one map into another with <<, which is not read.';
      } else if (isScalar(key) && typeof key.value === 'object' && key.value !== null) {
        problem = `Something else than text is given as a name ${placeIn(text, key.range?.[0] ?? 0)}`;
      }
      return problem ? visit.BREAK : undefined;
    },
  });
  return problem ? [problem] : null;
}

/**
 * Takes the entries whose names are longer than {@link LONGEST_NAME} out of {@code value} and all it holds, and names
 * them in {@code ignored}. What aliases repeat is gone through once.
 */
export function withoutLongNames<T>(
  value: T,
  ignored: string[] = [],
  seen = new Set<unknown>(),
): T {
  if (typeof value !== 'object' || value === null || seen.has(value)) {
    return value;
  }
  seen.add(value);
  const map = isRecord(value) ? value : null;
  for (const [name, entry] of Object.entries(value)) {
    if (map && name.length > LONGEST_NAME) {
      ignored.push(tooLongName(name.trim()));
      delete map[name];
    } else {
      withoutLongNames(entry, ignored, seen);
    }
  }
  return value;
}

/**
 * Reads {@code text} as a map of entries, where a key given twice keeps its last value. A file that is not YAML, or
 * not a map ({@code notAMap} says what it must give instead), is refused, and so is one the yaml library will not turn
 * into values, such as a file that uses its aliases (*name) so often that reading it could run out of memory. Entries
 * with names longer than {@link LONGEST_NAME} are left out.
 */
export function readYamlMap(text: string, notAMap: string): YamlMap {
  try {
    const doc = yamlDocument(text);
    const problems = doc ? yamlProblems(doc, text) : [TOO_DEEP];
    if (!doc || problems) {
      return { ok: false, problems: problems ?? [TOO_DEEP] };
    }
    if (!isMap(doc.contents)) {
      return { ok: false, problems: [notAMap] };
    }
    const ignored = leftOut();
    const file = withoutLongNames(doc.toJS() as Record<string, unknown>, ignored);
    return { ok: true, doc, file, ignored };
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
  return pair ? withoutLongNames(asWritten(doc, pair.value)) : undefined;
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

/** A map's key as plain values have it; empty for a pair without one, and only a sign for a map or list. */
export function keyText(key: unknown): string {
  if (isCollection(key)) {
    return isMap(key) ? '{...}' : '[...]';
  }
  return String(isScalar(key) ? key.value : (key ?? ''));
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
