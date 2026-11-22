import { describe, expect, it } from 'vitest';
import { baseSpec, detailLevel, numberSetting, ObjectGenerator } from './object-generator';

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
