import { describe, expect, it } from 'vitest';
import {
  baseSpec,
  detailLevel,
  Field,
  numberSetting,
  ObjectGenerator,
  randomized,
  randomSetting,
} from './object-generator';
import { random } from './noise';

/** A generator with a number field, a checkbox, a slider and two levels of detail; it draws nothing. */
const GENERATOR: ObjectGenerator = {
  id: 'table',
  label: 'Test',
  fields: [
    { key: 'width', label: 'Width', type: 'number', min: 0.5, max: 8, step: 0.5 },
    { key: 'chairs', label: 'Chairs', type: 'checkbox' },
    { key: 'mess', label: 'Mess', type: 'slider', min: 0, max: 1, bottom: 'Neat', top: 'Messy' },
  ],
  defaults: { width: 2, chairs: false, mess: 0.5 },
  detailLevels: 2,
  spec: () => baseSpec({ name: 'test', width: 1, height: 1, color: '#000000' }),
  draw: () => undefined,
};

describe('numberSetting', () => {
  it('takes the setting within the bounds of its field', () => {
    expect(numberSetting(GENERATOR, 'width', { width: 3.5 })).toBe(3.5);
    expect(numberSetting(GENERATOR, 'width', { width: 0.5 })).toBe(0.5);
    expect(numberSetting(GENERATOR, 'width', { width: 0 })).toBe(0.5);
    expect(numberSetting(GENERATOR, 'width', { width: 99 })).toBe(8);
  });

  it("takes the generator's default for a missing setting or one that is not a number", () => {
    expect(numberSetting(GENERATOR, 'width', {})).toBe(2);
    expect(numberSetting(GENERATOR, 'width', { width: 'wide' })).toBe(2);
    expect(numberSetting(GENERATOR, 'width', { width: NaN })).toBe(2);
    expect(numberSetting(GENERATOR, 'width', { width: Infinity })).toBe(2);
  });

  it('takes a slider setting as it is, anywhere between the ends', () => {
    expect(numberSetting(GENERATOR, 'mess', { mess: 0.731 })).toBe(0.731);
    expect(numberSetting(GENERATOR, 'mess', { mess: -1 })).toBe(0);
    expect(numberSetting(GENERATOR, 'mess', { mess: 7 })).toBe(1);
    expect(numberSetting(GENERATOR, 'mess', {})).toBe(0.5);
  });

  it('fails for a setting without a number field', () => {
    expect(() => numberSetting(GENERATOR, 'chairs', {})).toThrow('no number setting chairs');
    expect(() => numberSetting(GENERATOR, 'height', {})).toThrow('no number setting height');
  });
});

describe('detailLevel', () => {
  it('is the most detailed when missing, else the setting rounded within the levels', () => {
    expect(detailLevel(GENERATOR, {})).toBe(2);
    expect(detailLevel(GENERATOR, { detail: 1 })).toBe(1);
    expect(detailLevel(GENERATOR, { detail: 1.4 })).toBe(1);
    expect(detailLevel(GENERATOR, { detail: 0 })).toBe(1);
    expect(detailLevel(GENERATOR, { detail: 5 })).toBe(2);
  });

  it('is 1 for a generator with one level', () => {
    const { detailLevels: _, ...single } = GENERATOR;
    expect(detailLevel(single, { detail: 2 })).toBe(1);
  });
});

describe('baseSpec', () => {
  it('fills in an ordinary object with a picture beneath the tokens and none over them, named with a capital, in the order of objects.json', () => {
    const spec = baseSpec({ name: 'ruined pool', width: 3, height: 2, color: '#123456' });

    expect(spec).toEqual({
      name: 'Ruined pool',
      description: '',
      width: 3,
      height: 2,
      round: false,
      color: '#123456',
      opacity: 1,
      blocksVision: false,
      visionLimit: null,
      image: true,
      overhead: false,
    });
    expect(Object.keys(spec)).toEqual([
      'name',
      'description',
      'width',
      'height',
      'round',
      'color',
      'opacity',
      'blocksVision',
      'visionLimit',
      'image',
      'overhead',
    ]);
  });

  it('takes what the parts say instead', () => {
    expect(
      baseSpec({
        name: 'Darkness',
        width: 4,
        height: 4,
        color: '#000000',
        round: true,
        opacity: 0.6,
        blocksVision: true,
        visionLimit: 0,
        image: false,
      }),
    ).toMatchObject({
      name: 'Darkness',
      round: true,
      opacity: 0.6,
      blocksVision: true,
      visionLimit: 0,
      image: false,
    });
  });
});

describe('picking settings at random', () => {
  const rand = random(9);
  const fields: Field[] = [
    {
      key: 'kind',
      label: 'Kind',
      type: 'select',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    },
    { key: 'n', label: 'N', type: 'number', min: 0.5, max: 2, step: 0.1 },
    { key: 'count', label: 'Count', type: 'number', min: 1, max: 5, step: 1 },
    { key: 'flag', label: 'Flag', type: 'checkbox' },
    { key: 's', label: 'S', type: 'slider', min: 0, max: 1, bottom: 'Low', top: 'High' },
    { key: 'c', label: 'C', type: 'color' },
  ];

  it('keeps every value within its field: an option, a step, a bound, a colour', () => {
    const seen = new Map<string, Set<unknown>>();
    for (let i = 0; i < 300; i++) {
      for (const field of fields) {
        const value = randomSetting(field, rand);
        seen.set(field.key, (seen.get(field.key) ?? new Set()).add(value));
        if (field.type === 'select') {
          expect(['a', 'b']).toContain(value);
        } else if (field.type === 'number') {
          expect(value).toBeGreaterThanOrEqual(field.min);
          expect(value).toBeLessThanOrEqual(field.max);
          const steps = ((value as number) - field.min) / field.step;
          expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-9);
          expect(String(value).length).toBeLessThan(5);
        } else if (field.type === 'slider') {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        } else if (field.type === 'color') {
          expect(value).toMatch(/^#[0-9a-f]{6}$/);
        } else {
          expect(typeof value).toBe('boolean');
        }
      }
    }
    // Every choice comes up: both options, both ends of the numbers, both states.
    expect(seen.get('kind')!.size).toBe(2);
    expect(seen.get('count')).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(seen.get('n')!.has(0.5) && seen.get('n')!.has(2)).toBe(true);
    expect(seen.get('flag')!.size).toBe(2);
  });

  it('leaves the fixed and the locked settings as they are', () => {
    const generator: ObjectGenerator = {
      ...GENERATOR,
      fields: [{ ...fields[0], fixed: true }, ...fields.slice(1)],
    };
    const settings = { kind: 'b', n: 1, count: 3, flag: true, s: 0.5, c: '#000000' };
    const picks = Array.from({ length: 20 }, () =>
      randomized(generator, settings, new Set(['count']), rand),
    );
    for (const picked of picks) {
      expect(picked['kind']).toBe('b');
      expect(picked['count']).toBe(3);
    }
    expect(new Set(picks.map((p) => p['n'])).size).toBeGreaterThan(3);
    expect(settings.n).toBe(1);
  });
});
