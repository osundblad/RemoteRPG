/** Offers {@code blob} for download as {@code fileName}. */
export function downloadBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Offers {@code text} for download as {@code fileName}: a YAML file unless another type is given. */
export function downloadText(fileName: string, text: string, type = 'application/yaml'): void {
  downloadBlob(fileName, new Blob([text], { type }));
}

/**
 * {@code name} made safe as a file name: letters, digits, spaces, underscores and hyphens kept, every run of anything
 * else one underscore; {@code fallback} when nothing is left.
 */
export function safeFileName(name: string, fallback: string): string {
  const safe = name.replace(/[^\p{L}\p{N} _-]+/gu, '_').trim();
  return safe || fallback;
}

/** A file name for a character's sheet file. */
export function sheetFileName(name: string): string {
  return `${safeFileName(name, 'character')}.yaml`;
}
