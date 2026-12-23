/** Offers {@code blob} for download as {@code fileName}. */
export function downloadBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Downloads what the server gives at {@code url}, under the name the server gives it. */
export function downloadUrl(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  link.click();
}

/** Offers {@code text} for download as {@code fileName}: a YAML file unless another type is given. */
export function downloadText(fileName: string, text: string, type = 'application/yaml'): void {
  downloadBlob(fileName, new Blob([text], { type }));
}

/** The browser's Save dialog (Chrome, Edge), which TypeScript's DOM types do not have yet. */
interface SavePicker {
  showSaveFilePicker(options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }): Promise<FileSystemFileHandle>;
}

/**
 * Saves {@code text} as a YAML file through the browser's Save dialog, where the user picks the folder and the name
 * ({@code fileName} offered); where the browser has no such dialog (Firefox, Safari) or refuses to open it, it is
 * downloaded as by {@link downloadText} instead. Canceling the dialog saves nothing. Call it from a click before
 * anything is awaited: the dialog only opens in answer to one. It fails when the chosen file cannot be written.
 */
export async function saveYaml(fileName: string, text: string): Promise<void> {
  const picker = (window as unknown as Partial<SavePicker>).showSaveFilePicker;
  if (!picker) {
    downloadText(fileName, text);
    return;
  }
  let file: FileSystemFileHandle;
  try {
    file = await picker.call(window, {
      suggestedName: fileName,
      types: [{ description: 'YAML file', accept: { 'application/yaml': ['.yaml', '.yml'] } }],
    });
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError')) {
      downloadText(fileName, text);
    }
    return;
  }
  const writable = await file.createWritable();
  await writable.write(text);
  await writable.close();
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
