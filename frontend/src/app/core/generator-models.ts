/**
 * The shapes of the random-table generator as the server sends and takes them (see generator.ts): projects, their
 * tables and forms, a roll's result, an upload's outcome.
 */

/** A table project; {@code mine} when the caller owns it, otherwise it is public and read only to them. */
export interface GeneratorProject {
  id: string;
  name: string;
  description: string;
  isPublic: boolean;
  ownerName: string;
  mine: boolean;
  tableCount: number;
  formCount: number;
  updatedAt: string;
}

/** {@code canOwn} is false for a game master who is not signed in: they can only use public projects. */
export interface GeneratorProjects {
  canOwn: boolean;
  projects: GeneratorProject[];
}

export interface GeneratorProjectInput {
  name: string;
  description: string;
  isPublic: boolean;
}

export interface GeneratorTableSummary {
  name: string;
  updatedAt: string;
  /** Why the table cannot be used yet (it was uploaded broken, to be fixed in the Raw tab); null when it can. */
  problem: string | null;
}

/**
 * One row. Without a weight it weighs 1; in a range table it has a {@code range} instead (see {@link parseRange}).
 * {@code $n} in the result and attributes is the n:th expression's value, {@code ${expression}} is evaluated, {@code $$} is a $;
 * {@code parameters} are set when the row is rolled, and {@code weightMods} change its weight while a parameter is
 * set, or while a condition key {@code ${$sty < 13}} (read with the roll's variables) is true. {@code limit} caps how often the row comes up in one roll; {@code limits} share a cap between rows ("a" or
 * "t:a" in the table, "g:a" across all tables). A {@code fallback} row (at most one, in a weight table) is not drawn:
 * it comes up only when the other rows weigh nothing in the roll, so it has no weight, weight mods or limits.
 */
export interface TableEntry {
  weight?: number;
  range?: string;
  result?: string;
  attributes?: Record<string, string[]>;
  weightMods?: Record<string, string>;
  parameters?: string[];
  expressions?: string[];
  limit?: number;
  limits?: Record<string, number>;
  fallback?: boolean;
  /** The forms filled in when the row is rolled: by name, an expression for how many times. */
  forms?: Record<string, string>;
}

/** How a table picks its row: by weight (the default), or the row whose range holds the table's {@code value}. */
export type TableType = 'weight' | 'range';

/**
 * {@code parameters} are set whenever the table is rolled, before its row is picked; {@code attributes} are added to
 * every result of it. Neither needs a row of its own.
 */
export interface RandomTable {
  name: string;
  /** What the table is (Fällor, Skatter), for finding it among the project's tables and forms; only a project's own tables have them. */
  labels?: string[];
  type?: TableType;
  /** The name of the variable a range table looks up, e.g. {@code STO} ({@code $STO} reads the same; missing: {@code value}). */
  value?: string;
  parameters?: string[];
  attributes?: Record<string, string[]>;
  entries?: TableEntry[];
  subTables?: RandomTable[];
}

/**
 * A table of a project, with what may not work when it is rolled (for example a {@code $[name]} no table answers to).
 * One uploaded broken, to be fixed in the Raw tab, has no {@code table} but the uploaded text in {@code raw} and why it
 * cannot be used in {@code problem}.
 */
export interface GeneratorTable {
  name: string;
  table: RandomTable | null;
  warnings: string[];
  updatedAt: string;
  raw?: string | null;
  problem?: string | null;
}

export interface GeneratorRollResult {
  result: string;
  attributes: Record<string, string[]>;
  /** The forms that the rows rolled had filled in, in order. */
  made?: FilledForm[];
}

/** A form that was filled in: its name, and its text. */
export interface FilledForm {
  form: string;
  text: string;
}

/**
 * A variable a table, or one it rolls, reads. {@code required}: no roll works without it; {@code text}: it is compared
 * with texts, so a value is written in quotes.
 */
export interface TableVariable {
  name: string;
  required: boolean;
  text: boolean;
}

/** A set of sample tables that comes with the app, named after its system (see the source's systems/ folder). */
export interface SampleSet {
  name: string;
  tables: number;
  forms: number;
}

export interface GeneratorUploadResult {
  added: string[];
  replaced: string[];
  conflicts: string[];
  errors: string[];
  /**
   * .json/.json5 files that may be a table or a form. When there are any, nothing was saved: the upload is to be sent
   * again saying which each of them is.
   */
  undecided: UndecidedFile[];
  /** Tables added as uploaded although they cannot be used yet, each with why: to be fixed in the Raw tab. */
  toFix: string[];
}

/** An uploaded file that may be a table or a form, and why it is not clearly a table. */
export interface UndecidedFile {
  file: string;
  reason: string;
}

/** What the uploader says an undecided file is; SKIP leaves it out of the upload. */
export type UploadFileKind = 'TABLE' | 'FORM' | 'SKIP';

export interface GeneratorFormSummary {
  name: string;
  updatedAt: string;
}

/**
 * The texts a project's tables and forms are found by in its search on the Tables page, by name: what a table gives
 * (its rows' results and attributes, its sub-tables' names and theirs, one a line) and a form's own text.
 */
export interface GeneratorSearchTexts {
  tables: Record<string, string>;
  forms: Record<string, string>;
  /** The labels of the tables that have some (a form's are in its text). */
  tableLabels?: Record<string, string[]>;
}

/**
 * A form: text (YAML, JSON, plain text...) whose tags are filled in when it is rolled. {@code $[table]} or
 * {@code $[table.result]} is a roll's result, {@code $[table.attribute]} its attribute's values; parameters follow a
 * space ({@code $[table race:elf, magic]}); {@code name=expression} among them sets a variable for the roll
 * ({@code $[skadebonus value=$sto+$sty]}). Tables read the form's variables. The tags of a table share one roll,
 * {@code $[table#2]} is another one.
 * <code>${expression}</code> is evaluated at every tag; {@code $$[} and <code>$${</code> are literal.
 * {@code warnings} are tags that will not roll as they are.
 */
export interface GeneratorForm {
  name: string;
  content: string;
  warnings: string[];
  updatedAt: string;
}
