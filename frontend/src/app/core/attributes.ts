import { SheetField } from './models';

/** A number as an attribute can have it, the same as the server's: 2, +2, -1.5. */
const NUMBER = /^[+-]?[0-9]+(\.[0-9]+)?$/;

/** Whether the text is a number an attribute can have. */
export function isAttributeNumber(text: string): boolean {
  return NUMBER.test(text);
}

/** Whether the attribute's values are numbers. */
export function holdsNumbers(field: Pick<SheetField, 'type'>): boolean {
  return field.type === 'NUMBER';
}

/** Whether two values of the attribute are the same: numbers by value (2 and +2), text ignoring case. */
export function sameAttributeValue(field: Pick<SheetField, 'type'>, a: string, b: string): boolean {
  return holdsNumbers(field) && isAttributeNumber(a) && isAttributeNumber(b)
    ? Number(a) === Number(b)
    : a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * The value as the server keeps it: one of the attribute's choices, as the campaign writes it, or without choices the
 * text itself, trimmed; null for one that is no choice, no number when the attribute's values are, too long or empty.
 */
export function attributeValue(field: SheetField, value: string, maxLength: number): string | null {
  const text = value.trim();
  if (!text || text.length > maxLength || (holdsNumbers(field) && !isAttributeNumber(text))) {
    return null;
  }
  return field.choices?.length
    ? (field.choices.find((c) => sameAttributeValue(field, c, text)) ?? null)
    : text;
}
