/**
 * Names in alphabetical order as the browser's language sorts them (in Swedish å, ä and ö after z), ignoring case,
 * with numbers by value (Orc 2 before Orc 10). The lists of tables, forms and creatures all sort by it, rather than
 * by the order the server's database gives, which depends on how that database was set up.
 */
export const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * Labels in the order of the browser's language with numbers by value (Orc 2 before Orc 10), as
 * {@code a.localeCompare(b, undefined, { numeric: true })} has them: the order of the PCs and NPCs in their lists.
 * Made once: asked with its options each time, {@code localeCompare} makes a collator for every two labels it
 * compares, some twenty times the work of a sort.
 */
export const NUMBERED_ORDER = new Intl.Collator(undefined, { numeric: true });
