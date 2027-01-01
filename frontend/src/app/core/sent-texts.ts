/** What of a thing was typed: its fields, by name. */
type Fields = Readonly<Record<string, unknown>>;

/** What the server calls a note, and a handout, that is given no title. */
export const UNNAMED_NOTE = 'Note';
export const UNNAMED_HANDOUT = 'Handout';

/** What a handout is called until the GM names it: the title it was made with ("Handout 2"), or the server's. */
export function unnamedHandout(title: string): string {
  return /^Handout( \d+)?$/.test(title) ? title : UNNAMED_HANDOUT;
}

/** What the server calls a thing that is given no name. */
export interface Unnamed {
  readonly unnamed: (thing: object) => string;
}

/** What each field said before it was typed in, and each text sent for it since: what is there if nobody else changed it. */
export type OwnTexts = Readonly<Record<string, readonly unknown[]>>;

/** A text sent that the server has not been heard to have. */
interface SentText<T> {
  readonly of: T;
  readonly edit: Fields;
  readonly ours: OwnTexts;
  /** What was sent of each field and not heard back, the oldest first. */
  readonly unheard: OwnTexts;
  /** The count of when each field was sent last. */
  readonly sentAs: Readonly<Record<string, number>>;
  /** The GM deleted the thing after that. */
  readonly deleted: boolean;
}

/** A text that is not as it was sent on the board loaded after the connection was lost. */
export interface MissingText<T> {
  readonly key: string;
  readonly of: T;
  /** The fields that are not as they were sent; all of them when the thing is gone. */
  readonly edit: object;
  readonly ours: OwnTexts;
  /** The thing is no longer on the board. */
  readonly gone: boolean;
}

/** At most this many of the last texts of a field are kept, besides the first. */
const MOST_KEPT = 20;

/** The names of things, as the server tidies them, which makes none empty. */
const TIDIED: Readonly<Record<string, (name: string) => string>> = {
  /** A note's or a handout's is trimmed. */
  title: (title) => title.replace(/^[\p{Cc} ]+|[\p{Cc} ]+$/gu, ''),
  /** A site's has one space for each run of blanks, and nothing that does not show. */
  name: (name) =>
    name
      .normalize('NFC')
      .replace(/[\p{Z}\s\u2800]+/gu, ' ')
      .replace(/[\p{C}\p{Default_Ignorable_Code_Point}]/gu, '')
      .replace(/ +/g, ' ')
      .trim(),
};

function tidied(field: string, text: unknown): string {
  const plain = typeof text === 'string' ? text : '';
  return TIDIED[field]?.(plain) ?? plain;
}

/** Whether the server makes the same of both texts of a field. */
function sameText(field: string, one: unknown, other: unknown): boolean {
  return tidied(field, one) === tidied(field, other);
}

/** Whether the field is a name that is empty, for which the server puts one. */
function isEmptyName(field: string, text: unknown): boolean {
  return field in TIDIED && !tidied(field, text);
}

/** Whether the thing has the field as it was sent: as it is, tidied, or with the name the server puts for none. */
export function isSaved(field: string, sent: unknown, thing: object, of: Unnamed): boolean {
  const saved = (thing as Fields)[field];
  return (
    sameText(field, sent, saved) ||
    (isEmptyName(field, sent) && sameText(field, saved, of.unnamed(thing)))
  );
}

/** What the fields of {@code edit} say in the thing, as the first of their {@link OwnTexts}; those known stay. */
export function ownTexts(edit: object, thing: object | undefined, known: OwnTexts = {}): OwnTexts {
  const before = Object.keys(edit).map((field) => [field, [(thing as Fields)?.[field] ?? '']]);
  return { ...(thing ? (Object.fromEntries(before) as OwnTexts) : {}), ...known };
}

/** Whether somebody else changed a field of the edit: the thing has neither what was typed nor one of our texts. */
export function changedByOthers(edit: object, ours: OwnTexts, thing: object, of: Unnamed): boolean {
  return Object.entries(edit).some(
    ([field, typed]) =>
      field in ours && ![typed, ...ours[field]].some((text) => isSaved(field, text, thing, of)),
  );
}

/** The edit without a name left empty here that somebody else has given since: no name gives way to theirs. */
export function withoutEmptied<E extends object>(
  edit: E,
  ours: OwnTexts,
  thing: object,
  of: Unnamed,
): E {
  const isGivenSince = ([field, text]: [string, unknown]) =>
    isSaved(field, '', { ...thing, [field]: text }, of) &&
    field in TIDIED &&
    changedByOthers({ [field]: text }, ours, thing, of);
  return Object.fromEntries(Object.entries(edit).filter((entry) => !isGivenSince(entry))) as E;
}

/**
 * The texts sent and not yet heard back. A connection may be dead for half a minute before the browser notices, and
 * what is sent meanwhile is lost without a word; so each text is kept until the server's own event has it, and
 * compared with the board once that is loaded over a new connection.
 */
export class SentTexts<T extends Unnamed> {
  private readonly texts = new Map<string, SentText<T>>();
  /** How many times texts were sent, and how many of those a refusal may have been about. */
  private count = 0;
  private refusedOf = 0;

  /** The fields of {@code edit} are being sent; {@code ours} is what they said before. */
  add(key: string, edit: object, ours: OwnTexts, of: T): void {
    const before = this.texts.get(key);
    ours = { ...ours, ...before?.ours };
    let unheard = before?.unheard ?? {};
    for (const [field, text] of Object.entries(edit)) {
      const [first, ...later] = [...(ours[field] ?? []), text];
      ours = { ...ours, [field]: [first, ...later.slice(-MOST_KEPT)] };
      const waiting = unheard[field] ?? [];
      if (!waiting.length || waiting.at(-1) !== text) {
        unheard = { ...unheard, [field]: [...waiting, text].slice(-MOST_KEPT) };
      }
    }
    this.count++;
    const now = Object.fromEntries(Object.keys(edit).map((field) => [field, this.count]));
    const sentAs = { ...before?.sentAs, ...now };
    const all = { ...before?.edit, ...edit };
    this.texts.set(key, { of, edit: all, ours, unheard, sentAs, deleted: false });
  }

  /**
   * The server sent the thing: a field that has what was sent last is saved. The texts come back in the order they were
   * sent, so the same text sent twice, with another between, is first heard for the first of them.
   */
  heard(key: string, thing: object): void {
    const text = this.texts.get(key);
    if (!text) {
      return;
    }
    const unheard = Object.fromEntries(
      Object.entries(text.unheard).map(([field, sent]) => {
        const at = sent.findIndex((one) => isSaved(field, one, thing, text.of));
        return [field, sent.slice(at + 1)];
      }),
    );
    this.keep(key, { ...text, unheard }, (field) => unheard[field].length > 0);
  }

  /** Keeps those fields of the text, and lets go of it when there are none. */
  private keep(key: string, text: SentText<T>, which: (field: string) => boolean): void {
    const only = <V>(all: Readonly<Record<string, V>>) =>
      Object.fromEntries(Object.entries(all).filter(([field]) => which(field)));
    const edit = only(text.edit);
    if (Object.keys(edit).length) {
      const [ours, unheard, sentAs] = [only(text.ours), only(text.unheard), only(text.sentAs)];
      this.texts.set(key, { ...text, edit, ours, unheard, sentAs });
    } else {
      this.texts.delete(key);
    }
  }

  /** Lets go of every text, and gives those that are not as they were sent; {@code on} finds the thing of each. */
  takeMissing(on: (of: T) => object | undefined): MissingText<T>[] {
    return this.take(on, this.count);
  }

  /** Lets go of the fields sent last up to that count. */
  private take(
    on: (of: T) => object | undefined,
    count: number,
    wait: (key: string) => boolean = () => false,
  ): MissingText<T>[] {
    const missing: MissingText<T>[] = [];
    for (const [key, text] of [...this.texts]) {
      const thing = on(text.of);
      const missed = thing ? this.notOn(thing, text) : Object.entries(text.edit);
      const isTaken = ([field]: [string, unknown]) => text.sentAs[field] <= count;
      const upTo = missed.some(isTaken) && wait(key) ? this.count : count;
      const left = missed.filter(([field]) => text.sentAs[field] <= upTo);
      if (left.length && (thing || !text.deleted)) {
        const edit = Object.fromEntries(left);
        missing.push({ key, of: text.of, edit, ours: text.ours, gone: !thing });
      }
      this.keep(key, text, (field) => text.sentAs[field] > upTo);
    }
    return missing;
  }

  /** The thing is being deleted here: that it is gone is no news, unless it is there again. */
  deleting(key: string): void {
    const text = this.texts.get(key);
    if (text) {
      this.texts.set(key, { ...text, deleted: true });
    }
  }

  /** What was sent of a thing and not heard back, and what was there before, with those texts of ours. */
  withOurs(key: string, ours: OwnTexts): OwnTexts {
    const sent = Object.entries(this.texts.get(key)?.ours ?? {});
    return {
      ...ours,
      ...Object.fromEntries(sent.map(([f, all]) => [f, [...all, ...(ours[f] ?? [])]])),
    };
  }

  /** Whether a refusal may have been about a text of the thing; known once the board is loaded after it. */
  isDoubted(key: string): boolean {
    return Object.values(this.texts.get(key)?.sentAs ?? {}).some((at) => at <= this.refusedOf);
  }

  /** The server refused something, maybe one of the texts sent so far, and said so. */
  refused(): void {
    this.refusedOf = this.count;
  }

  /**
   * The board is loaded after a refusal: lets go of the texts sent before it, and gives those that are not there, which
   * were refused, or are on their way still when the refusal was about something else. With a refused one go those of its
   * thing that {@code wait} to be sent.
   */
  takeRefused(
    on: (of: T) => object | undefined,
    wait: (key: string) => boolean = () => false,
  ): MissingText<T>[] {
    return this.take(on, this.refusedOf, wait);
  }

  /** The texts sent that the board may not have, or not for long, by the keys of their things. */
  held(): Map<string, Fields> {
    return new Map([...this.texts].map(([key, { edit }]) => [key, edit]));
  }

  get size(): number {
    return this.texts.size;
  }

  clear(): void {
    this.texts.clear();
  }

  private notOn(thing: object, { edit, of }: SentText<T>): [string, unknown][] {
    return Object.entries(edit).filter(([field, sent]) => !isSaved(field, sent, thing, of));
  }
}
