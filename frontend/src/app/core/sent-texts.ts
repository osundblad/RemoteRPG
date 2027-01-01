/** What of a thing was typed: its fields, by name. */
type Fields = Readonly<Record<string, unknown>>;

/** A text sent that the server has not been heard to have. */
interface SentText<T> {
  readonly of: T;
  readonly edit: Fields;
  /** What each field said before, and each text sent for it since: what the server has if nobody else changed it. */
  readonly ours: Readonly<Record<string, readonly unknown[]>>;
}

/** A text that is not as it was sent on the board loaded after the connection was lost. */
export interface MissingText<T> {
  readonly key: string;
  readonly of: T;
  /** The fields that are not as they were sent; all of them when the thing is gone. */
  readonly edit: object;
  /** One of them was changed by somebody else. */
  readonly changed: boolean;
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

/** Whether the server has the field as it was sent. */
function isSaved(field: string, sent: unknown, saved: unknown): boolean {
  if (!NAME_FIELDS.has(field)) {
    return sent === (saved ?? '');
  }
  return !bare(sent) || bare(sent) === bare(saved); // an empty name gets one from the server
}

/** Whether the thing has every field of the edit as it was sent. */
export function hasTexts(thing: object, edit: object): boolean {
  return Object.entries(edit).every(([field, sent]) =>
    isSaved(field, sent, (thing as Fields)[field]),
  );
}

/**
 * The texts sent and not yet heard back. A connection may be dead for half a minute before the browser notices, and
 * what is sent meanwhile is lost without a word; so each text is kept until the server's own event has it, and
 * compared with the board once that is loaded over a new connection.
 */
export class SentTexts<T> {
  private readonly texts = new Map<string, SentText<T>>();

  /** The fields of {@code edit} are being sent for {@code thing}, as the board has it until then. */
  add(key: string, edit: object, thing: object, of: T): void {
    const before = this.texts.get(key);
    const ours = { ...before?.ours };
    for (const [field, text] of Object.entries(edit)) {
      ours[field] = [...(ours[field] ?? [(thing as Fields)[field] ?? '']), text];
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
        const changed = left.some(
          ([field]) =>
            thing && !text.ours[field].some((t) => isSaved(field, t, (thing as Fields)[field])),
        );
        const edit = Object.fromEntries(left);
        missing.push({ key, of: text.of, edit, changed, gone: !thing });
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

  private notOn(thing: object, { edit }: SentText<T>): [string, unknown][] {
    return Object.entries(edit).filter(
      ([field, sent]) => !isSaved(field, sent, (thing as Fields)[field]),
    );
  }
}
