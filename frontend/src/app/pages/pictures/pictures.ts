import { CampaignPicture, ImageInfo, ImageType, PictureUse } from '../../core/models';
import { listed } from '../../core/words';
import { LARGE_BYTES, LARGE_MAP_BYTES } from '../../uploads/picture-uploads.service';
import { HEAVY_TOKEN_BYTES } from '../../tokens/shrink-picture';
import { NUMBERED_ORDER } from '../../core/name-order';

/** The kinds of pictures, each a tab of the Pictures page, in the order of the tabs. */
export const PICTURE_TYPES: readonly {
  type: ImageType;
  label: string;
  /** What the pictures of the kind are called in a sentence ("12 token pictures"). */
  plural: string;
  singular: string;
}[] = [
  { type: 'BACKGROUND', label: 'Backgrounds', plural: 'backgrounds', singular: 'background' },
  { type: 'TOKEN', label: 'Tokens', plural: 'token pictures', singular: 'token picture' },
  { type: 'OBJECT', label: 'Objects', plural: 'object pictures', singular: 'object picture' },
  { type: 'FLOOR', label: 'Floors', plural: 'floor textures', singular: 'floor texture' },
  { type: 'HANDOUT', label: 'Handouts', plural: 'handout pictures', singular: 'handout picture' },
];

/** The orders the pictures can be shown in: by name, the newest first, or the largest file first. */
export type PictureSort = 'name' | 'newest' | 'largest';

/**
 * Whether nothing of the campaign shows the picture: a picture that may go. The floor textures that come with the app
 * are never unused, as they are never deleted.
 */
export function isUnused(picture: CampaignPicture): boolean {
  return !picture.builtin && picture.uses.length === 0;
}

/**
 * The pictures of the kind that pass the filter: every word of the search in their folder or name (case left aside),
 * and only the unused ones when asked.
 */
export function filterPictures(
  pictures: readonly CampaignPicture[],
  type: ImageType,
  search: string,
  unusedOnly: boolean,
): CampaignPicture[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return pictures.filter((picture) => {
    if (picture.type !== type || (unusedOnly && !isUnused(picture))) {
      return false;
    }
    const text = `${picture.folder ?? ''} ${picture.name}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** The pictures in the order asked for; ties by name, then by id, so the order never jumps. */
export function sortPictures(
  pictures: readonly CampaignPicture[],
  sort: PictureSort,
): CampaignPicture[] {
  const byName = (a: CampaignPicture, b: CampaignPicture) =>
    NUMBERED_ORDER.compare(a.name, b.name) || a.id.localeCompare(b.id);
  const compare =
    sort === 'newest'
      ? (a: CampaignPicture, b: CampaignPicture) =>
          b.createdAt.localeCompare(a.createdAt) || byName(a, b)
      : sort === 'largest'
        ? (a: CampaignPicture, b: CampaignPicture) => (b.size ?? 0) - (a.size ?? 0) || byName(a, b)
        : byName;
  return [...pictures].sort(compare);
}

/** The images by folder, the images in no folder first and the folders in alphabetical order. */
export function byFolder<T extends ImageInfo>(
  images: readonly T[],
): { name: string; images: T[] }[] {
  const folders = new Map<string, T[]>();
  for (const image of images) {
    const name = image.folder ?? '';
    const list = folders.get(name);
    if (list) {
      list.push(image);
    } else {
      folders.set(name, [image]);
    }
  }
  return [...folders]
    .map(([name, list]) => ({ name, images: list }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * How many pictures a merge of duplicates takes away: of each set that is the same picture more than once (the same
 * bytes, name and type, as the server merges them), all but one.
 */
export function duplicates(images: readonly ImageInfo[]): number {
  const sets = new Set<string>();
  let known = 0;
  for (const image of images) {
    if (image.dataId) {
      known++;
      sets.add(JSON.stringify([image.dataId, image.name, image.type]));
    }
  }
  return known - sets.size;
}

/** How many other pictures of the campaign show the same file as this one (which the campaign stores once). */
export function sameFileAs(picture: ImageInfo, all: readonly ImageInfo[]): number {
  return picture.dataId ? all.filter((other) => other.dataId === picture.dataId).length - 1 : 0;
}

/**
 * The bytes deleting these pictures frees: their files, each once, but not those that a picture left shows too. A
 * file whose size is not known counts nothing.
 */
export function freedBytes(deleting: readonly ImageInfo[], all: readonly ImageInfo[]): number {
  const going = new Set(deleting.map((picture) => picture.id));
  const staying = new Set(
    all.filter((picture) => !going.has(picture.id)).map((picture) => picture.dataId),
  );
  const freed = new Map<string, number>();
  for (const picture of deleting) {
    if (picture.dataId && !staying.has(picture.dataId)) {
      freed.set(picture.dataId, picture.size ?? 0);
    }
  }
  return [...freed.values()].reduce((sum, size) => sum + size, 0);
}

/** The bytes the pictures take up, each file once (several pictures may show one file). */
export function storedBytes(pictures: readonly ImageInfo[]): number {
  return freedBytes(pictures, pictures);
}

/** The kind of file the picture is, as people know it: PNG, JPEG, GIF or WebP; else what the server called it. */
export function fileType(contentType: string): string {
  const kinds: Record<string, string> = {
    'image/png': 'PNG',
    'image/jpeg': 'JPEG',
    'image/gif': 'GIF',
    'image/webp': 'WebP',
  };
  return kinds[contentType] ?? contentType;
}

/** "3 tokens", "1 map": a count with its word, in the plural unless it is one. */
function counted(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * What shows a picture in words, as the server says it when it refuses to delete one: "Used by 2 tokens and 1 map",
 * "Used as the campaign's picture"; an object that shows it also over the tokens counts once.
 */
export function usedBy(uses: readonly PictureUse[]): string {
  const count = (kind: PictureUse['kind']) => uses.filter((use) => use.kind === kind).length;
  const objects = new Set(
    uses.filter((use) => use.kind === 'OBJECT' || use.kind === 'OVERHEAD').map((use) => use.id),
  ).size;
  const parts = [
    [count('BACKGROUND'), 'map'],
    [count('TOKEN'), 'token'],
    [objects, 'object'],
    [count('FLOOR'), 'floor'],
    [count('HANDOUT'), 'handout'],
    [count('CREATURE'), 'campaign creature'],
    [count('PARTY') + count('PAINTED_OVER'), 'travel map'],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, word]) => counted(n as number, word as string));
  const campaign = count('CAMPAIGN') > 0;
  if (parts.length === 0) {
    return campaign ? "Used as the campaign's picture" : 'Unused';
  }
  return `Used by ${listed(campaign ? [...parts, "as the campaign's picture"] : parts)}`;
}

/**
 * Why a used picture cannot be deleted yet, as the server says it: "Used by 2 tokens and 1 map: change or delete them
 * first", "Used as the campaign's picture: choose another first".
 */
export function whyKept(uses: readonly PictureUse[]): string {
  const things =
    uses.filter((use) => use.kind !== 'OBJECT' && use.kind !== 'OVERHEAD').length +
    new Set(
      uses.filter((use) => use.kind === 'OBJECT' || use.kind === 'OVERHEAD').map((use) => use.id),
    ).size;
  if (uses.every((use) => use.kind === 'CAMPAIGN')) {
    return "Used as the campaign's picture: choose another first";
  }
  return `${usedBy(uses)}: change or delete ${things === 1 ? 'it' : 'them'} first`;
}

/** Names shown of a kind of thing on a map before "and 9 more". */
const NAMES_SHOWN = 3;

/**
 * One group of what shows a picture: a map (with whether the players have not seen it), the handouts, the library's
 * creatures, or the campaign.
 */
export interface UseGroup {
  title: string;
  hidden: boolean;
  lines: string[];
}

/**
 * What shows a picture, grouped for the details pane: each map in turn with its lines ("Its background", "3 tokens:
 * Orc 1, Orc 2, Orc 3 and 9 more"), then the handouts, the library's creatures and the campaign's picture.
 */
export function useGroups(uses: readonly PictureUse[]): UseGroup[] {
  const groups: UseGroup[] = [];
  const maps = new Map<string, PictureUse[]>();
  const elsewhere: PictureUse[] = [];
  for (const use of uses) {
    if (use.mapId) {
      const list = maps.get(use.mapId);
      if (list) {
        list.push(use);
      } else {
        maps.set(use.mapId, [use]);
      }
    } else if (use.kind !== 'HANDOUT' && use.kind !== 'CREATURE' && use.kind !== 'CAMPAIGN') {
      elsewhere.push(use);
    }
  }
  for (const onMap of maps.values()) {
    const first = onMap[0];
    groups.push({
      title: first.mapName ?? 'A map',
      hidden: first.mapHidden,
      lines: mapLines(onMap),
    });
  }
  if (elsewhere.length > 0) {
    groups.push({ title: 'No map', hidden: false, lines: mapLines(elsewhere) });
  }
  const handouts = uses.filter((use) => use.kind === 'HANDOUT');
  if (handouts.length > 0) {
    groups.push({
      title: handouts.length === 1 ? 'Handout' : 'Handouts',
      hidden: false,
      lines: [names(handouts)],
    });
  }
  const creatures = uses.filter((use) => use.kind === 'CREATURE');
  if (creatures.length > 0) {
    groups.push({
      title: creatures.length === 1 ? 'Campaign creature' : 'Campaign creatures',
      hidden: false,
      lines: [names(creatures)],
    });
  }
  if (uses.some((use) => use.kind === 'CAMPAIGN')) {
    groups.push({ title: "The campaign's picture", hidden: false, lines: [] });
  }
  return groups;
}

/** The lines of one map: its background, then its tokens, objects, pictures over the tokens and floors. */
function mapLines(uses: readonly PictureUse[]): string[] {
  const of = (kind: PictureUse['kind']) => uses.filter((use) => use.kind === kind);
  const lines: string[] = [];
  if (of('BACKGROUND').length > 0) {
    lines.push('Its background');
  }
  if (of('PARTY').length > 0) {
    lines.push('The party on it');
  }
  if (of('PAINTED_OVER').length > 0) {
    lines.push('Painted over by the GM, who alone sees it there');
  }
  for (const [kind, word] of [
    ['TOKEN', 'token'],
    ['OBJECT', 'object'],
    ['FLOOR', 'floor'],
  ] as const) {
    const things = of(kind);
    if (things.length > 0) {
      lines.push(`${counted(things.length, word)}: ${names(things)}`);
    }
  }
  const overhead = of('OVERHEAD');
  if (overhead.length > 0) {
    lines.push(`Over the tokens: ${names(overhead)}`);
  }
  return lines;
}

/** The things' names, the first few and how many more. */
function names(uses: readonly PictureUse[]): string {
  const all = uses.map((use) => use.name || 'Unnamed');
  if (all.length <= NAMES_SHOWN + 1) {
    return listed(all);
  }
  return `${all.slice(0, NAMES_SHOWN).join(', ')} and ${all.length - NAMES_SHOWN} more`;
}

/** What shows a picture as a token does, no larger than one. */
const OF_TOKENS: ReadonlySet<PictureUse['kind']> = new Set(['TOKEN', 'CREATURE', 'PARTY']);

/**
 * How the picture would be made smaller: to a token's size, or with the pixels it has when its file is larger than
 * {@code large} bytes. What shows it decides, not only its kind: a map's picture keeps its pixels, as what was lined up
 * with it would no longer be, and so does a token's that is a handout too, which may be read.
 */
export function shrinkingOf(picture: CampaignPicture): { large: number } | 'TOKEN' {
  if (picture.type === 'TOKEN' && picture.uses.every((u) => OF_TOKENS.has(u.kind))) {
    return 'TOKEN';
  }
  const isMap = picture.uses.some((u) => u.kind === 'BACKGROUND' || u.kind === 'PAINTED_OVER');
  const mayBeMap =
    picture.type === 'BACKGROUND' && !picture.uses.some((u) => u.kind === 'CAMPAIGN');
  return { large: isMap || mayBeMap ? LARGE_MAP_BYTES : LARGE_BYTES };
}

/** Whether the picture is the original of one made smaller: nothing shows it, and its name says so. */
function isOriginal(picture: CampaignPicture): boolean {
  return isUnused(picture) && picture.name.endsWith(' (original)');
}

/**
 * Whether the picture is larger than it would be uploaded today: its file, or a token's pixels ({@code tokenSize}). A
 * GIF, which mostly moves, the app's own textures, and the original of one made smaller are left as they are.
 */
export function isLarge(picture: CampaignPicture, tokenSize: number): boolean {
  const { size = 0, width, height } = picture;
  if (picture.builtin || picture.contentType === 'image/gif' || isOriginal(picture)) {
    return false;
  }
  const how = shrinkingOf(picture);
  if (how !== 'TOKEN') {
    return size > how.large;
  }
  return (
    size > HEAVY_TOKEN_BYTES ||
    (width !== null && height !== null && Math.min(width, height) > tokenSize)
  );
}
