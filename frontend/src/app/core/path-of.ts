/** The route's path, without its query or fragment: the page it opens. */
export function pathOf(url: string): string {
  return url.split(/[?#;]/)[0];
}
