/** The pictures a map's background takes. */
export const PICTURE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';
/** A map exported from RemoteRPG. */
export const RRPG_MAP_ACCEPT = '.rrpgmap.zip,.zip,application/zip';
/** A map in the Universal VTT format: .dd2vtt, .df2vtt, .uvtt, or a zip with one. */
export const VTT_MAP_ACCEPT = '.dd2vtt,.df2vtt,.uvtt,.zip,application/zip';
/** What a map's Upload... takes: a picture, or a map file of either kind. */
export const MAP_UPLOAD_ACCEPT = `${PICTURE_ACCEPT},.rrpgmap.zip,.dd2vtt,.df2vtt,.uvtt,.zip,application/zip`;

/** What an uploaded file is to a map: its picture, a RemoteRPG map, or a Universal VTT map. */
export type MapFileKind = 'picture' | 'rrpg' | 'vtt';

/**
 * Tells by its name what a file chosen for a map is. A RemoteRPG map is named *.rrpgmap.zip when exported; a second
 * download of it may be renamed "name.rrpgmap (1).zip", so the ".rrpgmap" anywhere counts. Any other zip is taken
 * for a Universal VTT map in a zip (the import says so when it holds none); everything else is a picture, which the
 * upload checks as it does now.
 */
export function mapFileKind(file: File): MapFileKind {
  const name = file.name.toLowerCase();
  if (name.includes('.rrpgmap')) {
    return 'rrpg';
  }
  if (/\.(dd2vtt|df2vtt|uvtt|zip)$/.test(name) || file.type === 'application/zip') {
    return 'vtt';
  }
  return 'picture';
}
