import { ImageType } from '../core/models';

/** What a picture can be added to a campaign as, in the order they are offered, and where it is found then. */
export const PICTURE_USES: readonly {
  readonly type: ImageType;
  readonly label: string;
  /** What the campaign has of them, in a sentence. */
  readonly among: string;
  /** Where one is chosen; its name comes before, as "Search for Cave". */
  readonly where: string;
}[] = [
  {
    type: 'BACKGROUND',
    label: 'Map or background',
    among: 'backgrounds',
    where: "where you choose a map's picture",
  },
  {
    type: 'TOKEN',
    label: 'Token',
    among: 'token pictures',
    where: "where you choose a token's picture",
  },
  {
    type: 'OBJECT',
    label: 'Object',
    among: 'object pictures',
    where: "where you choose an object's picture",
  },
  {
    type: 'FLOOR',
    label: 'Floor texture',
    among: 'floor textures',
    where: 'among the textures of the floors',
  },
  {
    type: 'HANDOUT',
    label: 'Handout',
    among: 'handout pictures',
    where: "where you choose a handout's picture",
  },
];

/** The name's first {@code most} characters, and no half of one. */
export function cutTo(name: string, most: number): string {
  return name.slice(0, most).replace(/\p{Surrogate}$/u, '');
}

/** The name after one that is taken, {@code most} characters at most: "cave" gives "cave 2", and that "cave 3". */
export function nextName(name: string, most: number): string {
  const numbered = /^(.*\S) (\d{1,6})$/.exec(name);
  const [base, number] = numbered ? [numbered[1], Number(numbered[2]) + 1] : [name, 2];
  return `${cutTo(base, most - ` ${number}`.length)} ${number}`;
}
