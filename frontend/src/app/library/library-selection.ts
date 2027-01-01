import { addsToSelection } from '../board/selection-keys';
import { LibraryImage } from '../core/models';

/**
 * The pictures selected in the image library, and the one clicked last, from which Shift selects a run.
 */
export interface LibrarySelection {
  readonly ids: ReadonlySet<string>;
  readonly anchor: string | null;
}

/** Nothing selected. */
export const NOTHING_SELECTED: LibrarySelection = { ids: new Set(), anchor: null };

/**
 * What a click on a picture does: selects just it, adds it or takes it away (Ctrl or Cmd), or selects the run of
 * pictures from the one clicked last (Shift).
 */
export type SelectionClick = 'only' | 'toggle' | 'run';

/** The click a picture got, by the keys held: Shift for a run, Ctrl or Cmd to add or take away, else just it. */
export function clickOnPicture(event: MouseEvent): SelectionClick {
  if (event.shiftKey) {
    return 'run';
  }
  return addsToSelection(event) ? 'toggle' : 'only';
}

/** The click a picture's check box got: Shift for a run, else adding or taking away, as a check box does. */
export function clickOnCheckBox(event: MouseEvent): SelectionClick {
  return event.shiftKey ? 'run' : 'toggle';
}

/**
 * The selection after a click on the picture {@code id}, among the pictures {@code shown} in their order. A run adds
 * every picture from the one clicked last to this one (both included) to what is selected, and keeps the one clicked
 * last, so that another Shift+click runs from it again; with none clicked last among those shown, it adds just this
 * one.
 */
export function selectPicture(
  selection: LibrarySelection,
  shown: readonly string[],
  id: string,
  click: SelectionClick,
): LibrarySelection {
  if (click === 'only') {
    return { ids: new Set([id]), anchor: id };
  }
  const ids = new Set(selection.ids);
  const from = selection.anchor === null ? -1 : shown.indexOf(selection.anchor);
  const to = shown.indexOf(id);
  if (click === 'run' && from >= 0 && to >= 0) {
    const [first, last] = from < to ? [from, to] : [to, from];
    shown.slice(first, last + 1).forEach((s) => ids.add(s));
    return { ids, anchor: selection.anchor };
  }
  if (click === 'toggle' && ids.has(id)) {
    ids.delete(id);
  } else {
    ids.add(id);
  }
  return { ids, anchor: id };
}

/**
 * The selection kept when other pictures are shown (another search): those still shown; the one clicked last only if
 * it is still shown too. How many were let go, to say so.
 */
export function keepShown(
  selection: LibrarySelection,
  shown: readonly string[],
): { selection: LibrarySelection; dropped: number } {
  const still = new Set(shown);
  const ids = new Set([...selection.ids].filter((id) => still.has(id)));
  const anchor = selection.anchor !== null && still.has(selection.anchor) ? selection.anchor : null;
  return { selection: { ids, anchor }, dropped: selection.ids.size - ids.size };
}

/** A label that some of the selected pictures carry, but not all: how many do. */
export interface PartialLabel {
  readonly id: string;
  readonly name: string;
  readonly count: number;
}

/**
 * The labels of the selected pictures: those every one of them carries, and those only some carry (with how many),
 * each A to Z.
 */
export function labelsOf(images: readonly Pick<LibraryImage, 'labels'>[]): {
  common: { id: string; name: string }[];
  partial: PartialLabel[];
} {
  const counts = new Map<string, PartialLabel>();
  for (const image of images) {
    for (const label of image.labels) {
      const seen = counts.get(label.id);
      counts.set(label.id, { id: label.id, name: label.name, count: (seen?.count ?? 0) + 1 });
    }
  }
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  const all = [...counts.values()].sort(byName);
  return {
    common: all.filter((l) => l.count === images.length).map(({ id, name }) => ({ id, name })),
    partial: all.filter((l) => l.count < images.length),
  };
}

/** "1 picture", "5 pictures". */
export function picturesText(count: number): string {
  return `${count} picture${count === 1 ? '' : 's'}`;
}

/** A content type as people know it: "PNG" for image/png, "JPEG", "GIF", "WebP". */
export function typeName(contentType: string): string {
  const sub = contentType.replace(/^image\//, '');
  return sub === 'webp' ? 'WebP' : sub.toUpperCase();
}

/** A picture's size in pixels, "400 × 300", or a dash when the server could not measure it. */
export function sizeText(image: Pick<LibraryImage, 'width' | 'height'>): string {
  return image.width && image.height ? `${image.width} × ${image.height}` : '—';
}

/** How many whole days a picture has left in the trash before it is deleted for good (at least 0). */
export function daysLeft(trashedAt: string, now: number, trashDays: number): number {
  const left = Date.parse(trashedAt) + trashDays * 86_400_000 - now;
  return Math.max(0, Math.ceil(left / 86_400_000));
}

/** The day a picture was added, as 2026-12-21, in the browser's time zone. */
export function dayText(at: string): string {
  const day = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}
