import { describe, expect, it } from 'vitest';
import { CampaignPicture, ImageInfo, PictureUse } from '../../core/models';
import { picture, pictureUse as use } from '../../../testing/pictures';
import {
  byFolder,
  duplicates,
  fileType,
  filterPictures,
  freedBytes,
  isLarge,
  isUnused,
  sameFileAs,
  sortPictures,
  storedBytes,
  useGroups,
  usedBy,
  whyKept,
} from './pictures';

describe('isUnused', () => {
  it('is a picture nothing shows, never a texture that comes with the app', () => {
    expect(isUnused(picture('a', 'Orc'))).toBe(true);
    expect(isUnused(picture('b', 'Orc', { uses: [use('TOKEN', 'Orc 1', 'Cave')] }))).toBe(false);
    expect(isUnused(picture('c', 'Planks', { builtin: 'planks@1' }))).toBe(false);
  });
});

describe('filterPictures', () => {
  const all = [
    picture('a', 'Orc', { folder: 'Monsters/Green' }),
    picture('b', 'Goblin', { folder: 'Monsters/Green', uses: [use('TOKEN', 'G', 'Cave')] }),
    picture('c', 'Cave', { type: 'BACKGROUND' }),
    picture('d', 'Troll'),
  ];

  it('keeps the kind of the tab only', () => {
    expect(filterPictures(all, 'BACKGROUND', '', false).map((p) => p.id)).toEqual(['c']);
  });

  it('finds every word of the search in the folder or the name, whatever the case', () => {
    expect(filterPictures(all, 'TOKEN', 'green orc', false).map((p) => p.id)).toEqual(['a']);
    expect(filterPictures(all, 'TOKEN', 'MONSTERS', false).map((p) => p.id)).toEqual(['a', 'b']);
    expect(filterPictures(all, 'TOKEN', '  ', false)).toHaveLength(3);
  });

  it('keeps only the unused when asked', () => {
    expect(filterPictures(all, 'TOKEN', '', true).map((p) => p.id)).toEqual(['a', 'd']);
  });
});

describe('sortPictures', () => {
  const all = [
    picture('a', 'Orc 10', { createdAt: '2026-12-03T00:00:00Z', size: 10 }),
    picture('b', 'Orc 2', { createdAt: '2026-12-01T00:00:00Z', size: 30 }),
    picture('c', 'Bat', { createdAt: '2026-12-02T00:00:00Z', size: 30 }),
  ];

  it('orders by name, numbers as numbers', () => {
    expect(sortPictures(all, 'name').map((p) => p.name)).toEqual(['Bat', 'Orc 2', 'Orc 10']);
  });

  it('orders the newest first', () => {
    expect(sortPictures(all, 'newest').map((p) => p.id)).toEqual(['a', 'c', 'b']);
  });

  it('orders the largest first, ties by name', () => {
    expect(sortPictures(all, 'largest').map((p) => p.id)).toEqual(['c', 'b', 'a']);
  });

  it('leaves the list it was given as it was', () => {
    sortPictures(all, 'name');
    expect(all.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('byFolder', () => {
  it('puts the images in no folder first, then the folders in alphabetical order', () => {
    const groups = byFolder([
      picture('1', 'Zombie', { folder: 'Undead' }),
      picture('2', 'Bat'),
      picture('3', 'Orc', { folder: 'Monsters' }),
      picture('4', 'Ghoul', { folder: 'Undead' }),
    ]);
    expect(groups.map((g) => [g.name, g.images.map((i) => i.name)])).toEqual([
      ['', ['Bat']],
      ['Monsters', ['Orc']],
      ['Undead', ['Zombie', 'Ghoul']],
    ]);
  });
});

describe('duplicates', () => {
  it('counts, of each set with the same file, name and type, all but one', () => {
    const images: ImageInfo[] = [
      picture('1', 'Orc', { dataId: 'x' }),
      picture('2', 'Orc', { dataId: 'x' }),
      picture('3', 'Orc', { dataId: 'x' }),
      picture('4', 'Orc', { dataId: 'x', type: 'OBJECT' }),
      picture('5', 'Big orc', { dataId: 'x' }),
      picture('6', 'Orc', { dataId: undefined }),
    ];
    expect(duplicates(images)).toBe(2);
  });
});

describe('bytes', () => {
  const all = [
    picture('1', 'Orc', { dataId: 'x', size: 100 }),
    picture('2', 'Orc statue', { dataId: 'x', size: 100, type: 'OBJECT' }),
    picture('3', 'Troll', { dataId: 'y', size: 50 }),
    picture('4', 'Bat', { dataId: 'z', size: undefined }),
  ];

  it('counts each file the pictures show once', () => {
    expect(storedBytes(all)).toBe(150);
  });

  it('frees a file only when no picture left shows it', () => {
    expect(freedBytes([all[0], all[2]], all)).toBe(50);
    expect(freedBytes([all[0], all[1]], all)).toBe(100);
    expect(freedBytes([all[3]], all)).toBe(0);
  });

  it('tells how many other pictures show the same file', () => {
    expect(sameFileAs(all[0], all)).toBe(1);
    expect(sameFileAs(all[2], all)).toBe(0);
    expect(sameFileAs(picture('5', 'New', { dataId: undefined }), all)).toBe(0);
  });
});

describe('fileType', () => {
  it('names the kinds of file as people know them', () => {
    expect(
      ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'].map(fileType),
    ).toEqual(['PNG', 'JPEG', 'GIF', 'WebP', 'image/bmp']);
  });
});

describe('usedBy and whyKept', () => {
  it('count what shows the picture, an object that shows it twice once', () => {
    const uses = [
      use('BACKGROUND', 'Cave', 'Cave'),
      use('TOKEN', 'Orc 1', 'Cave'),
      use('TOKEN', 'Orc 2', 'Cave'),
      use('OBJECT', 'Oak', 'Cave', { id: 'oak' }),
      use('OVERHEAD', 'Oak', 'Cave', { id: 'oak' }),
      use('FLOOR', 'Boards', 'Cave'),
      use('HANDOUT', 'Letter'),
      use('CREATURE', 'Orc'),
      use('CREATURE', 'Troll'),
    ];
    expect(usedBy(uses)).toBe(
      'Used by 1 map, 2 tokens, 1 object, 1 floor, 1 handout and 2 campaign creatures',
    );
    expect(whyKept(uses)).toBe(
      'Used by 1 map, 2 tokens, 1 object, 1 floor, 1 handout and 2 campaign creatures: change or delete them first',
    );
  });

  it('say "it" for one thing, and name the campaign picture as the server does', () => {
    expect(whyKept([use('TOKEN', 'Orc', 'Cave')])).toBe(
      'Used by 1 token: change or delete it first',
    );
    expect(whyKept([use('CAMPAIGN', null)])).toBe(
      "Used as the campaign's picture: choose another first",
    );
    expect(whyKept([use('TOKEN', 'Orc', 'Cave'), use('CAMPAIGN', null)])).toBe(
      "Used by 1 token and as the campaign's picture: change or delete them first",
    );
    expect(usedBy([])).toBe('Unused');
  });
});

describe('the picture of the party on a travel map', () => {
  it('is used by the map', () => {
    const uses = [use('PARTY', 'The Few', 'North')];
    expect(whyKept(uses)).toBe('Used by 1 travel map: change or delete it first');
    expect(useGroups(uses)).toEqual([
      { title: 'North', hidden: false, lines: ['The party on it'] },
    ]);
  });
});

describe('useGroups', () => {
  it('groups by map in the order given, then the handouts, the creatures and the campaign', () => {
    const groups = useGroups([
      use('BACKGROUND', 'Cave', 'Cave'),
      use('TOKEN', 'Orc 1', 'Cave'),
      use('OVERHEAD', 'Oak', 'Cave'),
      use('OBJECT', 'Oak', 'Cave'),
      use('TOKEN', 'Orc 2', 'Crypt', { mapHidden: true }),
      use('FLOOR', 'Boards', 'Crypt', { mapHidden: true }),
      use('HANDOUT', 'Letter'),
      use('HANDOUT', 'Map scrap'),
      use('CREATURE', 'Orc'),
      use('CAMPAIGN', null),
    ]);
    expect(groups).toEqual([
      {
        title: 'Cave',
        hidden: false,
        lines: ['Its background', '1 token: Orc 1', '1 object: Oak', 'Over the tokens: Oak'],
      },
      { title: 'Crypt', hidden: true, lines: ['1 token: Orc 2', '1 floor: Boards'] },
      { title: 'Handouts', hidden: false, lines: ['Letter and Map scrap'] },
      { title: 'Campaign creature', hidden: false, lines: ['Orc'] },
      { title: "The campaign's picture", hidden: false, lines: [] },
    ]);
  });

  it('names the first few things and counts the rest', () => {
    const orcs = Array.from({ length: 12 }, (_, i) => use('TOKEN', `Orc ${i + 1}`, 'Cave'));
    expect(useGroups(orcs)[0].lines).toEqual(['12 tokens: Orc 1, Orc 2, Orc 3 and 9 more']);
    expect(useGroups(orcs.slice(0, 4))[0].lines).toEqual([
      '4 tokens: Orc 1, Orc 2, Orc 3 and Orc 4',
    ]);
  });

  it('puts things of no known map together, and names the unnamed', () => {
    expect(useGroups([use('TOKEN', '', undefined), use('HANDOUT', 'Letter')])).toEqual([
      { title: 'No map', hidden: false, lines: ['1 token: Unnamed'] },
      { title: 'Handout', hidden: false, lines: ['Letter'] },
    ]);
  });
});

describe('isLarge', () => {
  const MB = 1024 * 1024;
  const shown = (kind: PictureUse['kind']) => ({ uses: [use(kind, 'It', 'Cave')] });

  it.each([
    ["a token's pixels", { width: 900, height: 300 }, true],
    ["a token's pixels within the size", { width: 900, height: 256 }, false],
    ["a token's file", { size: 400_000 }, true],
    [
      'a token under a map, by its pixels',
      { width: 900, height: 900, ...shown('BACKGROUND') },
      false,
    ],
    ['a token painted over, by its file', { size: 6 * MB, ...shown('PAINTED_OVER') }, true],
    [
      'a token that is a handout too, by its pixels',
      { width: 900, height: 900, ...shown('HANDOUT') },
      false,
    ],
    ['a creature of the campaign', { width: 900, height: 900, ...shown('CREATURE') }, true],
    ['the original of one made smaller', { name: 'P (original)', width: 900, height: 900 }, false],
    ['an object', { type: 'OBJECT', size: 2 * MB }, true],
    ['an object of many pixels', { type: 'OBJECT', width: 4000, height: 4000 }, false],
    ['a map', { type: 'BACKGROUND', size: 2 * MB }, false],
    ['a heavy map', { type: 'BACKGROUND', size: 6 * MB }, true],
    ["the campaign's picture", { type: 'BACKGROUND', size: 2 * MB, ...shown('CAMPAIGN') }, true],
    ['a GIF', { contentType: 'image/gif', size: 6 * MB }, false],
    ["one of the app's textures", { type: 'FLOOR', size: 6 * MB, builtin: 'planks@1' }, false],
    ['one of a size not known', { width: null, height: null, size: undefined }, false],
  ] as [string, Partial<CampaignPicture>, boolean][])('%s', (_, extra, large) => {
    expect(isLarge(picture('p', 'P', extra), 256)).toBe(large);
  });
});
