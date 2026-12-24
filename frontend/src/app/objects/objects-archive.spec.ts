import { describe, expect, it } from 'vitest';
import {
  buildArchive,
  describe as describeSet,
  safeName,
  SetItem,
  specOf,
  wallsOf,
} from './objects-archive';
import { unzip } from '../../testing/zip';
import { STAIRS } from './stairs';
import { addOpening, addWall, designText, rectangle } from './building-design';

const item = (id: string, extra: Partial<SetItem> = {}): SetItem => ({
  id,
  generator: 'tree',
  settings: { type: 'leafy', scheme: 'summer', size: 3, overhead: false },
  seed: 1,
  name: 'Oak',
  ...extra,
});

describe('objects archive', () => {
  it('describes each object under its name, with a picture of its own, and darkness without one', () => {
    const { file, images } = describeSet([
      item('a'),
      item('b'),
      item('c', { name: '  Ö/k:?  ' }),
      item('d', { generator: 'effect', settings: { effect: 'darkness', size: 5 }, name: 'Gloom' }),
    ]);

    expect(file.format).toBe('rrpg-objects');
    expect(images).toEqual(['images/Oak.png', 'images/Oak 2.png', 'images/Ök.png', null]);
    expect(file.objects.map((o) => o.name)).toEqual(['Oak', 'Oak', 'Ö/k:?', 'Gloom']);
    expect(file.objects[0]).toEqual({
      name: 'Oak',
      description: '',
      width: 3,
      height: 3,
      round: true,
      color: '#3f7a2f',
      opacity: 1,
      blocksVision: false,
      visionLimit: null,
      image: 'images/Oak.png',
      overheadImage: null,
    });
    expect(file.objects[3]).toMatchObject({ image: null, visionLimit: 0, color: '#000000' });
  });

  it("writes stairs' tags, for the map to join them by", () => {
    const { file } = describeSet([
      item('s', { generator: 'stairs', settings: { ...STAIRS.defaults, going: 'up', tag: 'A' } }),
      item('t', { generator: 'stairs', settings: STAIRS.defaults }),
    ]);

    expect(file.objects[0].stairs).toEqual({ up: { tag: 'A' } });
    expect(file.objects[1]).not.toHaveProperty('stairs');
  });

  it("falls back to the generator's name for an item without one", () => {
    expect(specOf(item('a', { name: '   ' })).name).toBe('Tree');
    expect(safeName('***')).toBe('object');
  });

  it('zips objects.json and a PNG per object with a picture', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const drawn: string[] = [];

    const archive = await buildArchive(
      [
        item('a'),
        item('d', { generator: 'effect', settings: { effect: 'darkness' }, name: 'Gloom' }),
      ],
      async (i) => {
        drawn.push(i.id);
        return png;
      },
    );

    const files = unzip(archive);
    expect([...files.keys()]).toEqual(['objects.json', 'images/Oak.png']);
    expect(drawn).toEqual(['a']);
    const json = JSON.parse(new TextDecoder().decode(files.get('objects.json')));
    expect(json.objects).toHaveLength(2);
    expect([...files.get('images/Oak.png')!]).toEqual([...png]);
  });

  it('gives a tree over the tokens its trunk and its crown, a bush only its crown, and a house its inside and its roof', () => {
    const house = item('h', {
      generator: 'building',
      settings: { view: 'layered', width: 4, height: 3 },
      name: 'Inn',
    });
    const { file, images, overheadImages } = describeSet([
      item('a', { settings: { type: 'leafy', size: 3, overhead: true } }),
      house,
      item('b'),
      item('c', { settings: { type: 'bush', size: 1, overhead: true }, name: 'Bush' }),
    ]);

    expect(images).toEqual(['images/Oak.png', 'images/Inn.png', 'images/Oak 2.png', null]);
    expect(overheadImages).toEqual([
      'images/Oak overhead.png',
      'images/Inn overhead.png',
      null,
      'images/Bush.png',
    ]);
    expect(file.objects[0]).toMatchObject({
      image: 'images/Oak.png',
      overheadImage: 'images/Oak overhead.png',
    });
    expect(file.objects[3]).toMatchObject({ image: null, overheadImage: 'images/Bush.png' });
    expect(file.objects[1]).toMatchObject({
      image: 'images/Inn.png',
      overheadImage: 'images/Inn overhead.png',
      blocksVision: false,
    });
    expect(file.objects[1]).not.toHaveProperty('overhead');
    // The house brings its walls, door and windows; the trees bring none.
    expect(file.objects[1].walls).toEqual(wallsOf(house));
    expect(file.objects[1].walls?.some((w) => w.kind === 'DOOR')).toBe(true);
    // With how each is drawn on the map: thin, with square ends, the walls not at all, the doors and windows black.
    expect(
      file.objects[1].walls?.every(
        (w) =>
          w.color === (w.kind === 'WALL' ? '#00000000' : '#000000') &&
          w.thickness === 'THIN' &&
          w.cap === 'SQUARE',
      ),
    ).toBe(true);
    expect(file.objects[0]).not.toHaveProperty('walls');
  });

  it('zips both pictures of an object, each drawn as its part', async () => {
    const drawn: string[] = [];
    const archive = await buildArchive(
      [item('h', { generator: 'building', settings: { view: 'layered' }, name: 'Inn' })],
      async (i, part) => {
        drawn.push(`${i.id} ${part}`);
        return new Uint8Array([part === 'ground' ? 1 : 2]);
      },
    );

    const files = unzip(archive);
    expect([...files.keys()]).toEqual([
      'objects.json',
      'images/Inn.png',
      'images/Inn overhead.png',
    ]);
    expect(drawn).toEqual(['h ground', 'h overhead']);
    expect([...files.get('images/Inn overhead.png')!]).toEqual([2]);
  });

  it("gives a designed building its design's walls, door and windows", () => {
    let design = rectangle(4, 3);
    design = addWall(design, { x1: 16, y1: 12, x2: 16, y2: 18 });
    design = addOpening(design, { x1: 16, y1: 14, x2: 16, y2: 16 }, 'SECRET_DOOR')!;
    const house = item('h', {
      generator: 'building',
      settings: { design: designText(design), view: 'inside' },
      name: 'Manor',
    });

    const { file } = describeSet([house]);

    expect(file.objects[0]).toMatchObject({ width: 4, height: 3, blocksVision: false });
    expect(file.objects[0].walls).toEqual(wallsOf(house));
    expect(file.objects[0].walls?.filter((w) => w.kind === 'SECRET_DOOR')).toHaveLength(1);
  });
});
