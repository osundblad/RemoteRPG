import { Limits } from '../core/limits';
import { LibraryLabel } from '../core/models';
import { UploadPicture } from './upload-files';

/** A label that pictures to upload came with: how many of them, and whether the library lacks it yet. */
export interface OfferedLabel {
  /** Its name here, when the library has it in other letters. */
  readonly name: string;
  readonly pictures: number;
  readonly isNew: boolean;
}

/** The labels pictures to upload came with, A to Z, and those that cannot be labels here. */
export interface OfferedLabels {
  readonly offered: readonly OfferedLabel[];
  /** Longer than a label may be. */
  readonly tooLong: readonly string[];
  /** Past the number of labels the library can have, the least used first to go. */
  readonly noRoom: readonly string[];
  /** How many more labels the library can have. */
  readonly room: number;
}

/** How labels are compared: the library has no two that differ only in case. */
export const labelKey = (name: string) => name.toLowerCase();

/** The labels the pictures came with, as the library, which has {@code existing}, can take them within its limits. */
export function offeredLabels(
  pictures: readonly UploadPicture[],
  existing: readonly LibraryLabel[],
  limits: Limits,
): OfferedLabels {
  const here = new Map(existing.map((l) => [labelKey(l.name), l.name]));
  const counts = new Map<string, { name: string; pictures: number }>();
  for (const picture of pictures) {
    for (const [key, name] of new Map(picture.labels.map((l) => [labelKey(l), l]))) {
      const counted = counts.get(key) ?? { name: here.get(key) ?? name, pictures: 0 };
      counted.pictures++;
      counts.set(key, counted);
    }
  }
  const all = [...counts].map(([key, label]) => ({ ...label, isNew: !here.has(key) }));
  const fits = (l: OfferedLabel) => !l.isNew || l.name.length <= limits.labelLength;
  const fitting = all.filter(fits);
  const room = Math.max(0, limits.labelsInLibrary - existing.length);
  const byUse = fitting.filter((l) => l.isNew).sort((a, b) => b.pictures - a.pictures);
  const noRoom = new Set(byUse.slice(room));
  const collator = new Intl.Collator(undefined, { sensitivity: 'base' });
  const byName = (a: OfferedLabel, b: OfferedLabel) => collator.compare(a.name, b.name);
  const names = (labels: readonly OfferedLabel[]) => [...labels].sort(byName).map((l) => l.name);
  return {
    offered: fitting.filter((l) => !noRoom.has(l)).sort(byName),
    tooLong: names(all.filter((l) => !fits(l))),
    noRoom: names([...noRoom]),
    room,
  };
}
