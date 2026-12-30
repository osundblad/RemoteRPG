import { SheetValue } from './models';

/** {@code {name}} not preceded by {@code $}, so the generator's <code>${…}</code> is left alone. */
const REFERENCE = /(?<!\$)\{([^{}\r\n]+)\}/g;

/** How many characters the values may put into one text, all together: a short text can name a long value many times. */
const MAX_FILLED_IN = 20_000;

/**
 * The text as a sheet shows it: each {@code {name}} of one of the sheet's derived values, e.g. "1T8+2{skadebonus}",
 * is replaced by its current value ("1T8+2+T4"; nothing for an empty value). Names match trimmed and ignoring case.
 * A name the sheet has no value for, or whose value could not be worked out or would make the text longer than
 * {@link MAX_FILLED_IN} lets it, is left as written. The text stored,
 * edited and exported keeps the references; this is for showing only. The server's
 * {@code DerivedValues.fillIn} does the same for the copies tokens keep.
 *
 * @param longest the longest value that is filled in, for a text that shows many times, such as a skill's name
 */
export function fillDerived(
  text: string | null | undefined,
  values: readonly SheetValue[] | null | undefined,
  longest = MAX_FILLED_IN,
): string {
  if (!text) {
    return text ?? '';
  }
  if (!values?.length || !text.includes('{')) {
    return text;
  }
  let filledIn = 0;
  return text.replace(REFERENCE, (reference: string, name: string) => {
    const key = name.trim().toLowerCase();
    const found = values.find((v) => v.name.trim().toLowerCase() === key);
    if (!found || found.value === null || found.value.length > longest) {
      return reference;
    }
    if (filledIn + found.value.length > MAX_FILLED_IN) {
      return reference;
    }
    filledIn += found.value.length;
    return found.value;
  });
}
