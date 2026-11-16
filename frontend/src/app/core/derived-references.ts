import { SheetValue } from './models';

/** {@code {name}} not preceded by {@code $}, so the generator's <code>${…}</code> is left alone. */
const REFERENCE = /(?<!\$)\{([^{}\r\n]+)\}/g;

/**
 * The text as a sheet shows it: each {@code {name}} of one of the sheet's derived values, e.g. "1T8+2{skadebonus}",
 * is replaced by its current value ("1T8+2+T4"; nothing for an empty value). Names match trimmed and ignoring case.
 * A name the sheet has no value for, or whose value could not be worked out, is left as written. The text stored,
 * edited and exported keeps the references; this is for showing only. The server's
 * {@code DerivedValues.fillIn} does the same for the copies tokens keep.
 */
export function fillDerived(
  text: string | null | undefined,
  values: readonly SheetValue[] | null | undefined,
): string {
  if (!text) {
    return text ?? '';
  }
  if (!values?.length || !text.includes('{')) {
    return text;
  }
  return text.replace(REFERENCE, (reference: string, name: string) => {
    const key = name.trim().toLowerCase();
    const found = values.find((v) => v.name.trim().toLowerCase() === key);
    return found && found.value !== null ? found.value : reference;
  });
}
