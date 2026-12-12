/** A name to give; as given: it is kept, also when another has it. */
export interface ToName {
  name: string;
  asGiven?: boolean;
}

/** The room kept for a space and a number after a long name. */
const NUMBER_ROOM = 5;

/** A name with a number at its end, as numbered here or typed: "Orc 4". */
const NUMBERED = /^(.*\S)\s+(\d{1,4})$/;

/** The name without the number at its end: "Orc 4" is "Orc"; a name without one stays as it is. */
export function withoutNumber(name: string): string {
  return NUMBERED.exec(name.trim())?.[1] ?? name.trim();
}

/**
 * The names, numbered where several of them are the same or one is taken already: three "Orc" become "Orc 1", "Orc 2"
 * and "Orc 3", or "Orc 5" and on when "Orc 4" is the highest taken; an "Orc" without a number counts as the first. A
 * name that ends with a number, or is to be kept as given, stays. No name is longer than {@code max}.
 */
export function numberNames(
  names: readonly ToName[],
  taken: readonly string[],
  max: number,
): string[] {
  const kept = (n: ToName) => n.asGiven || NUMBERED.test(n.name.trim());
  const baseOf = (name: string) =>
    name.length > max - NUMBER_ROOM ? name.slice(0, max - NUMBER_ROOM).trim() : name;
  const highest = new Map<string, number>();
  for (const name of [...taken, ...names.filter(kept).map((n) => n.name)]) {
    const [, text, number] = NUMBERED.exec(name.trim()) ?? [null, name.trim(), '1'];
    const base = baseOf(text);
    highest.set(base, Math.max(highest.get(base) ?? 0, Number(number)));
  }
  const wanted = new Map<string, number>();
  for (const n of names.filter((name) => !kept(name))) {
    const base = baseOf(n.name.trim());
    wanted.set(base, (wanted.get(base) ?? 0) + 1);
  }
  return names.map((n) => {
    const name = n.name.trim();
    const base = baseOf(name);
    const last = highest.get(base) ?? 0;
    if (kept(n) || (last === 0 && wanted.get(base) === 1)) {
      return name.slice(0, max);
    }
    highest.set(base, last + 1);
    return `${base} ${last + 1}`;
  });
}
