/** The units of {@link fileSize}, each 1024 of the one before. */
const UNITS = ['B', 'KB', 'MB', 'GB'];

/**
 * A size in bytes as people read it: "512 B", "48 KB", "1.2 MB". Kilobytes are 1024 bytes, as file managers count
 * them; under 10 of a unit it keeps one decimal, which a whole number drops ("2 MB", not "2.0 MB").
 */
export function fileSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (Math.round(value) >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const shown = unit === 0 || value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${shown} ${UNITS[unit]}`;
}
