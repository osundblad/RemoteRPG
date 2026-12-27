import { cut, cutName, unknownKeys } from './plain-values';

/** How many of the things left out are named. */
const MOST_NAMED = 1000;

/**
 * A list for the names of what is left out of a file: each is cut as it comes, as a message shows it, and after the
 * first thousand comes "..." for all the rest.
 */
class LeftOut extends Array<string> {
  /** What is made of the list (by filter, map) is an ordinary one. */
  static override get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  override push(...names: string[]): number {
    for (const name of names) {
      if (this.length >= MOST_NAMED) {
        if (this.length === MOST_NAMED) {
          super.push('...');
        }
        break;
      }
      super.push(cut(name));
    }
    return this.length;
  }
}

/** A list for the names of what is left out of a file (see {@link LeftOut}), beginning with {@code names}. */
export function leftOut(names: readonly string[] = []): string[] {
  const list = new LeftOut();
  for (const name of names) {
    list.push(name);
  }
  return list;
}

/**
 * Names the keys of {@code record} that are not among {@code known} in {@code ignored}, after the name of what they
 * belong to. They are added one at a time, so that the list can cut each before the next is made.
 */
export function leaveOutUnknown(
  ignored: string[],
  record: Record<string, unknown>,
  known: readonly string[],
  owner: string,
): void {
  const name = cutName(owner);
  for (const key of unknownKeys(record, known)) {
    ignored.push(`${name} ${key}`);
  }
}
