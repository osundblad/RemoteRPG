import { MOST_OF_A_RESOURCE, Resource, ResourceAmount } from './models';

/** The most pips a resource shows; one with a higher maximum shows how much of it, as 7/20. */
export const MAX_PIPS = 10;

/**
 * Whether a resource shows as pips, filled for what is left: it has a maximum of at most {@link MAX_PIPS} and holds
 * no more than it (the GM may have given more).
 */
export function showsPips(amount: ResourceAmount): boolean {
  return amount.max !== null && amount.max <= MAX_PIPS && amount.current <= amount.max;
}

/** How much a character has, as a sheet shows it: 3/5, or 12 without a maximum. */
export function amountText(amount: ResourceAmount): string {
  return amount.max === null ? String(amount.current) : `${amount.current}/${amount.max}`;
}

/** Whether it holds more than its maximum: the GM gave more, or its formula's maximum went down. */
export function isOverMax(amount: ResourceAmount): boolean {
  return amount.max !== null && amount.current > amount.max;
}

/**
 * The amount a click on a pip leaves: filled up to it, or, on the last filled one, one less, so that a click takes
 * back what the last click did.
 */
export function afterPip(current: number, index: number): number {
  return current === index + 1 ? index : index + 1;
}

/**
 * The most a change can bring a resource to: the GM up to 999, a player up to its maximum, or what it holds when the
 * GM gave more than that.
 */
export function highestFor(amount: ResourceAmount, gm: boolean): number {
  return gm || amount.max === null ? MOST_OF_A_RESOURCE : Math.max(amount.max, amount.current);
}

/** A change as typed: "7" sets it to 7, "-2" and "+3" (also with a true minus) take 2 away and add 3. */
export type TypedChange = { value: number } | { add: number };

/** The change typed; null for anything else, such as an empty field or a word. */
export function typedChange(text: string): TypedChange | null {
  const typed = text.trim().replace('−', '-');
  const match = /^([+-]?)\s*(\d{1,4})$/.exec(typed);
  if (!match) {
    return null;
  }
  const number = Number(match[2]);
  return match[1] === '' ? { value: number } : { add: match[1] === '-' ? -number : number };
}

/** The campaign's resource an amount is of, by id. */
export function resourceOf(
  resources: readonly Resource[] | undefined,
  amount: { id: string },
): Resource | undefined {
  return resources?.find((r) => r.id === amount.id);
}
