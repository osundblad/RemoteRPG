import { describe, expect, it } from 'vitest';
import { objectFromYaml } from './object-yaml';

describe('objectFromYaml', () => {
  const read = (text: string) => {
    const file = objectFromYaml(text);
    if (!file.ok) {
      throw new Error(file.problems.join());
    }
    return file;
  };

  it('takes no name longer than 100 characters', () => {
    expect(read(`name: ${'f'.repeat(100)}`).object.name).toBe('f'.repeat(100));
    const long = read(`name: ${'n'.repeat(101)}`);
    expect(long.object.name).toBeNull();
    expect(long.ignored).toEqual([`name ${'n'.repeat(97)}... (a name has at most 100 characters)`]);
  });

  it('reads an object', () => {
    expect(
      read(
        'type: Object\nname: Oak chest\ndescription: |\n  Locked, *heavy*\nwidth: 2.126\nheight: 1.5\ncolor: "#8B4513"\n',
      ),
    ).toEqual({
      ok: true,
      object: {
        name: 'Oak chest',
        description: 'Locked, *heavy*',
        width: 2.13,
        height: 1.5,
        round: false,
        color: '#8b4513',
      },
      ignored: [],
    });
  });

  it('makes a plain square of what gives only its type', () => {
    expect(read('type: Object').object).toEqual({
      name: null,
      description: null,
      width: 1,
      height: 1,
      round: false,
      color: null,
    });
    expect(read('type: Object\nname:\nwidth:\ncolor:\nround: false').ignored).toEqual([]);
  });

  it('makes a disc as high as it is wide', () => {
    expect(read('type: Object\nwidth: 3\nheight: 1\nround: true').object).toMatchObject({
      width: 3,
      height: 3,
      round: true,
    });
  });

  it('takes a number as a name, and an eight-digit color', () => {
    expect(read('name: 12\ncolor: "#11223344"').object).toMatchObject({
      name: '12',
      color: '#11223344',
    });
  });

  it('leaves out what it cannot use', () => {
    const { object, ignored } = read(
      'name: [a]\nwidth: 60\nheight: wide\nround: maybe\ncolor: brown\nweight: 3',
    );
    expect(object).toEqual({
      name: null,
      description: null,
      width: 1,
      height: 1,
      round: false,
      color: null,
    });
    expect(ignored).toEqual([
      'weight',
      'name',
      'width 60',
      'height wide',
      'round maybe',
      'color brown',
    ]);
  });

  it('refuses what is no list of entries', () => {
    expect(objectFromYaml('just text').ok).toBe(false);
    expect(objectFromYaml('type: "Object').ok).toBe(false);
  });
});
