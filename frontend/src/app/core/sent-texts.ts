/** What of a thing was typed: its fields, by name. */
type Fields = Readonly<Record<string, unknown>>;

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
  /** The count of the last of them. */
  readonly sentAs: number;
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
export function sameText(field: string, one: unknown, other: unknown): boolean {
  return tidied(field, one) === tidied(field, other);
}

/** Whether the field is a name that is empty, for which the server puts one. */
export function isEmptyName(field: string, text: unknown): boolean {
  return field in TIDIED && !tidied(field, text);
}

/** Whether the thing has the field as it was sent. */
function isSaved(field: string, sent: unknown, thing: object, of: Unnamed): boolean {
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

/**
 * The texts sent and not yet heard back. A connection may be dead for half a minute before the browser notices, and
 * what is sent meanwhile is lost without a word; so each text is kept until the server's own event has it, and
 * compared with the board once that is loaded over a new connection.
 */
export class SentTexts<T extends Unnamed> {
  private readonly texts = new Map<string, SentText<T>>();
  /** What the server refused, which the windows still show, to be shortened say. */
  private readonly notTaken = new Map<string, Fields>();
  /** How many times texts were sent, and how many of those a refusal may have been about. */
  private count = 0;
  private refusedOf = 0;

  /** The fields of {@code edit} are being sent; {@code ours} is what they said before. */
  add(key: string, edit: object, ours: OwnTexts, of: T): void {
    const before = this.texts.get(key);
    const notTaken = Object.entries(this.notTaken.get(key) ?? {});
    this.keepNotTaken(key, Object.fromEntries(notTaken.filter(([field]) => !(field in edit))));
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
    const all = { ...before?.edit, ...edit };
    this.texts.set(key, { of, edit: all, ours, unheard, sentAs: ++this.count, deleted: false });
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
      Object.entries(text.unheard)
        .map(([field, sent]): [string, readonly unknown[]] => {
          const at = sent.findIndex((one) => isSaved(field, one, thing, text.of));
          return [field, sent.slice(at + 1)];
        })
        .filter(([, sent]) => sent.length),
    );
    const only = <V>(all: Readonly<Record<string, V>>) =>
      Object.fromEntries(Object.entries(all).filter(([field]) => field in unheard));
    if (Object.keys(unheard).length) {
      const edit = only(text.edit as Fields);
      this.texts.set(key, { ...text, edit, ours: only(text.ours), unheard });
    } else {
      this.texts.delete(key);
    }
  }

  /** Lets go of every text, and gives those that are not as they were sent; {@code on} finds the thing of each. */
  takeMissing(on: (of: T) => object | undefined): MissingText<T>[] {
    const missing: MissingText<T>[] = [];
    for (const [key, text] of this.texts) {
      const thing = on(text.of);
      const left = thing ? this.notOn(thing, text) : Object.entries(text.edit);
      if (left.length && (thing || !text.deleted)) {
        const edit = Object.fromEntries(left);
        missing.push({ key, of: text.of, edit, ours: text.ours, gone: !thing });
      }
    }
    this.texts.clear();
    return missing;
  }

  /** The thing is being deleted here: that it is gone is no news, unless it is there again. */
  deleting(key: string): void {
    const text = this.texts.get(key);
    if (text) {
      this.texts.set(key, { ...text, deleted: true });
    }
  }

  /** The server refused something, maybe one of the texts sent so far, and said so. */
  refused(): void {
    this.refusedOf = this.count;
  }

  /** The board is loaded after a refusal: what was sent before it is there, or was told to be refused. */
  dropRefused(on: (of: T) => object | undefined): void {
    for (const [key, text] of this.texts) {
      if (text.sentAs <= this.refusedOf) {
        const thing = on(text.of);
        const left = thing ? Object.fromEntries(this.notOn(thing, text)) : {};
        this.keepNotTaken(key, { ...this.notTaken.get(key), ...left });
        this.texts.delete(key);
      }
    }
  }

  /** The texts sent that the board may not have, or not for long, by the keys of their things. */
  held(): Map<string, Fields> {
    const held = new Map(this.notTaken);
    for (const [key, { edit }] of this.texts) {
      held.set(key, { ...held.get(key), ...edit });
    }
    return held;
  }

  get size(): number {
    return this.texts.size;
  }

  clear(): void {
    this.texts.clear();
    this.notTaken.clear();
  }

  private keepNotTaken(key: string, texts: Fields): void {
    if (Object.keys(texts).length) {
      this.notTaken.set(key, texts);
    } else {
      this.notTaken.delete(key);
    }
  }

  private notOn(thing: object, { edit, of }: SentText<T>): [string, unknown][] {
    return Object.entries(edit).filter(([field, sent]) => !isSaved(field, sent, thing, of));
  }
}
