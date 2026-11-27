import { tabParticipant } from './tab-login';

/** For the REST API's services: the URLs the browser fetches by itself, such as an image's src. */

/** Pixels asked for list thumbnails shown at 2.5rem (40 CSS pixels), sharp on high density screens too. */
export const THUMBNAIL_SIZE = 128;

export function sizeQuery(size: number | undefined): string {
  return size ? `?size=${size}` : '';
}

/**
 * The query of a URL the browser fetches by itself (an image's src, the map picture), which carries no request
 * header: the size, if any, and the tab's campaign login (see tab-login.ts), so the server answers for this tab's
 * campaign also when the browser's other tabs are in other campaigns.
 */
export function tabQuery(size: number | undefined): string {
  const params = new URLSearchParams();
  if (size) {
    params.set('size', String(size));
  }
  const participantId = tabParticipant();
  if (participantId) {
    params.set('participant', participantId);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}
