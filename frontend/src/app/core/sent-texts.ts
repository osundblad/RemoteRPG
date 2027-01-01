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

/** The names of things, which the server tidies: trimmed, without what does not show, and never empty. */
const NAME_FIELDS: ReadonlySet<string> = new Set(['title', 'name']);

/** A name as far as it is compared: without its spaces and what does not show, all of which the server may change. */
function bare(name: unknown): string {
  const text = typeof name === 'string' ? name : '';
  return text.replace(/[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\s\u2800]/gu, '');
}

/** Whether the thing has the field as it was sent. */
function isSaved(field: string, sent: unknown, thing: object, of: Unnamed): boolean {
  const saved = (thing as Fields)[field] ?? '';
  if (!NAME_FIELDS.has(field)) {
    return sent === saved;
  }
  return bare(sent) === bare(saved) || (!bare(sent) && bare(saved) === bare(of.unnamed(thing)));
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

  /** The fields of {@code edit} are being sent; {@code ours} is what they said before. */
  add(key: string, edit: object, ours: OwnTexts, of: T): void {
    const before = this.texts.get(key);
    ours = { ...ours, ...before?.ours };
    for (const [field, text] of Object.entries(edit)) {
      ours = { ...ours, [field]: [...(ours[field] ?? []), text] };
    }
    this.texts.set(key, { of, edit: { ...before?.edit, ...edit }, ours });
  }

  /** The server sent the thing: what it has as it was sent is saved. */
  heard(key: string, thing: object): void {
    const text = this.texts.get(key);
    if (!text) {
      return;
    }
    const left = this.notOn(thing, text);
    if (left.length) {
      this.texts.set(key, {
        of: text.of,
        edit: Object.fromEntries(left),
        ours: Object.fromEntries(left.map(([field]) => [field, text.ours[field]])),
      });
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
      if (left.length) {
        const edit = Object.fromEntries(left);
        missing.push({ key, of: text.of, edit, ours: text.ours, gone: !thing });
      }
    }
    this.texts.clear();
    return missing;
  }

  delete(key: string): void {
    this.texts.delete(key);
  }

  clear(): void {
    this.texts.clear();
  }

  private notOn(thing: object, { edit, of }: SentText<T>): [string, unknown][] {
    return Object.entries(edit).filter(([field, sent]) => !isSaved(field, sent, thing, of));
  }
}
