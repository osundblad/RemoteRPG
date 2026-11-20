/** What a number field allows, and what it shows until a new value is taken. */
export interface NumberFieldLimits {
  /** The value the field stands for now: put back when what was typed is not a number. */
  current: number;
  /** The lowest value allowed; a lower one is raised to it. */
  min?: number;
  /** The highest value allowed; a higher one is lowered to it. */
  max?: number;
  /** How many decimals are kept, 0 for a whole number; all of them when left out. */
  decimals?: number;
}

/**
 * Reads the number typed in a field when it is changed: rounded to the decimals allowed and moved within the limits,
 * and shown in the field like that. Gives that number when it differs from {@link NumberFieldLimits.current}, and
 * null when there is nothing to send: the value is the same, or the field was cleared or holds no number, which puts
 * the current value back in the field.
 */
export function readNumberField(field: HTMLInputElement, limits: NumberFieldLimits): number | null {
  const typed = Number(field.value);
  if (!field.value.trim() || !Number.isFinite(typed)) {
    field.value = String(limits.current);
    return null;
  }
  const scale = 10 ** (limits.decimals ?? 0);
  const rounded = limits.decimals === undefined ? typed : Math.round(typed * scale) / scale;
  const value = Math.max(limits.min ?? -Infinity, Math.min(limits.max ?? Infinity, rounded));
  field.value = String(value);
  return value === limits.current ? null : value;
}
