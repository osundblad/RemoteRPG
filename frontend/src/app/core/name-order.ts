/**
 * Names in alphabetical order as the browser's language sorts them (in Swedish å, ä and ö after z), ignoring case,
 * with numbers by value (Orc 2 before Orc 10). The lists of tables, forms and creatures all sort by it, rather than
 * by the order the server's database gives, which depends on how that database was set up.
 */
export const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
