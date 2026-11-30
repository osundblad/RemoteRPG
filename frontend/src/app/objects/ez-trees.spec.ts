import { describe, expect, it } from 'vitest';
import { pathPoints, recordingContext } from '../../testing/recording-context';
import { BUSH_3, OAK_MEDIUM, PINE_LARGE } from './ez-tree/presets';
import { grow } from './ez-tree/skeleton';
import { EZ_PRESETS, EZ_TREES, ezScheme, optionsOf, presetSettings } from './ez-trees';
import { PX_PER_SQUARE, Settings, shade } from './object-generator';
import { TREE_SCHEMES } from './tree-schemes';
import { MAX_LEAVES } from './trees-grown';

const withPreset = (preset: string, more: Settings = {}): Settings =>
  EZ_TREES.adjust!('preset', { ...EZ_TREES.defaults, preset, ...more });

/** The whole tree, drawn beneath the tokens. */
function draw(settings: Settings, seed = 3) {
  const px = Number(settings['size']) * PX_PER_SQUARE;
  const { ctx, calls } = recordingContext(px, px);
  EZ_TREES.draw(ctx, { ...settings, overhead: false }, seed);
  return { calls, px };
}

describe('the EZ-Tree generator', () => {
  it("starts as EZ-Tree's medium oak, a tree of three squares over the tokens", () => {
    expect(EZ_TREES.defaults).toMatchObject({
      preset: 'oakMedium',
      size: 3,
      overhead: true,
      ...presetSettings(OAK_MEDIUM),
    });
    expect(optionsOf(EZ_TREES.defaults)).toEqual({
      ...OAK_MEDIUM,
      branch: {
        ...OAK_MEDIUM.branch,
        // The values of levels the oak does not have are EZ-Tree's defaults; none are broken off.
        angle: [0, 54, 58, 32],
        children: [6, 4, 3, 0],
        broken: [0, 0, 0, 0],
      },
    });
  });

  it.each(Object.keys(EZ_PRESETS))(
    'sets every value of the %s preset when it is picked, and grows it as the preset does',
    (key) => {
      const preset = EZ_PRESETS[key].options;
      const settings = withPreset(key, { leafCount: 99, type: 'x' });
      expect(settings).toMatchObject(presetSettings(preset));
      const options = optionsOf(settings);
      expect(options.type).toBe(preset.type);
      expect(options.leaves).toEqual(preset.leaves);
      const levels = preset.branch.levels;
      for (const value of [
        'angle',
        'gnarliness',
        'length',
        'radius',
        'start',
        'taper',
        'twist',
      ] as const) {
        const own = preset.branch[value].slice(
          value === 'angle' || value === 'start' ? 1 : 0,
          levels + 1,
        );
        const grown = options.branch[value].slice(
          value === 'angle' || value === 'start' ? 1 : 0,
          levels + 1,
        );
        expect(grown, value).toEqual(own);
      }
      expect(options.branch.children.slice(0, levels)).toEqual(
        preset.branch.children.slice(0, levels),
      );
      expect(grow(options, 5)).toEqual(
        grow({ ...preset, branch: { ...preset.branch, broken: [0, 0, 0, 0] } }, 5),
      );
    },
  );

  it('changes nothing else when another setting is changed', () => {
    const settings = { ...EZ_TREES.defaults, length0: 12, preset: 'pineLarge' };
    expect(EZ_TREES.adjust!('length0', settings)).toBe(settings);
    expect(EZ_TREES.adjust!('preset', { ...settings, preset: 'nothing' })).toEqual({
      ...settings,
      preset: 'nothing',
    });
  });

  it('keeps the numbers within their bounds, whole where they count something', () => {
    const options = optionsOf({
      ...EZ_TREES.defaults,
      levels: 7.4,
      children0: 3.6,
      sections1: -4,
      leafCount: 2.4,
      gnarliness2: 9,
      type: 'evergreen',
      leafType: 'maple',
      billboard: 'single',
    });
    expect(options.branch.levels).toBe(3);
    expect(options.branch.children[0]).toBe(4);
    expect(options.branch.sections[1]).toBe(1);
    expect(options.leaves.count).toBe(2);
    expect(options.branch.gnarliness[2]).toBe(0.5);
    expect(options.type).toBe('evergreen');
    expect(options.leaves.type).toBe('oak');
    expect(options.leaves.double).toBe(false);
  });

  it('grows no more leaves than are drawn, fewer and larger on each twig of a tree that would grow more', () => {
    // 51 × 5 × 4 twigs of 101 leaves each would be over 100 000.
    const options = optionsOf({ ...EZ_TREES.defaults, children0: 50, leafCount: 100 });
    const leaves = grow(options, 1).leaves.length;
    expect(leaves).toBeLessThanOrEqual(MAX_LEAVES);
    expect(leaves).toBeGreaterThan(MAX_LEAVES * 0.8);
    expect(options.leaves.count).toBe(6);
    expect(options.leaves.size).toBeCloseTo(OAK_MEDIUM.leaves.size * Math.sqrt(101 / 7), 9);
    // A tree within it keeps its own.
    expect(optionsOf(EZ_TREES.defaults).leaves).toEqual(OAK_MEDIUM.leaves);
  });

  it('shows the values of the levels the tree has, and children for the levels below the last', () => {
    const shown = (settings: Settings) =>
      EZ_TREES.fields.filter((f) => !f.showIf || f.showIf(settings)).map((f) => f.key);
    const pine = shown(withPreset('pineLarge'));
    expect(pine).toEqual(expect.arrayContaining(['length0', 'length1', 'angle1', 'children0']));
    expect(pine).not.toContain('length2');
    expect(pine).not.toContain('children1');
    expect(pine).not.toContain('leafColor');
    const oak = shown({ ...EZ_TREES.defaults, scheme: 'custom' });
    expect(oak).toEqual(
      expect.arrayContaining(['length3', 'angle3', 'children2', 'leafColor', 'barkColor']),
    );
    // Every value per level is in a group of its own, as EZ-Tree's.
    expect(EZ_TREES.fields.find((f) => f.key === 'taper2')?.group).toBe('Taper');
    expect(EZ_TREES.fields.find((f) => f.key === 'leafSize')?.group).toBe('Leaves');
    expect(EZ_TREES.fields.find((f) => f.key === 'preset')?.group).toBeUndefined();
  });

  it("colors a tree by a season, or by the leaves' and bark's own colors", () => {
    expect(ezScheme({ ...EZ_TREES.defaults, scheme: 'dark' })).toBe(TREE_SCHEMES['dark']);
    expect(ezScheme({ ...EZ_TREES.defaults, scheme: 'x' })).toBe(TREE_SCHEMES['summer']);
    // Needles stay green in autumn.
    expect(ezScheme({ ...withPreset('pineMedium'), scheme: 'autumn' })).not.toBe(
      TREE_SCHEMES['autumn'],
    );
    const own = ezScheme({
      ...EZ_TREES.defaults,
      scheme: 'custom',
      leafColor: '#336699',
      barkColor: '#aa5500',
    });
    expect(own).toMatchObject({
      base: '#336699',
      dark: shade('#336699', -0.45),
      light: shade('#336699', 0.3),
      bark: '#aa5500',
      accent: null,
    });
    expect(ezScheme({ ...EZ_TREES.defaults, scheme: 'custom', leafColor: 'red' }).base).toBe(
      '#4a7a32',
    );
  });

  it('names its objects for what they are', () => {
    expect(EZ_TREES.spec(EZ_TREES.defaults)).toMatchObject({
      name: 'Tree',
      round: true,
      width: 3,
      height: 3,
    });
    expect(EZ_TREES.spec(withPreset('pineSmall')).name).toBe('Pine');
    expect(EZ_TREES.spec({ ...EZ_TREES.defaults, leafCount: 0 }).name).toBe('Dead tree');
    expect(EZ_TREES.spec({ ...EZ_TREES.defaults, overhead: false })).toMatchObject({
      image: true,
      overhead: false,
    });
  });

  it('draws every preset within its picture, its leaves as their kind', () => {
    for (const key of Object.keys(EZ_PRESETS)) {
      const { calls, px } = draw(withPreset(key, { size: 1 }));
      expect(calls.length).toBeGreaterThan(0);
      const off = pathPoints(calls).filter(
        (p) => p.x < -1 || p.x > px + 1 || p.y < -1 || p.y > px + 1,
      );
      expect(off, key).toEqual([]);
    }
    const curves = (settings: Settings) =>
      draw(settings).calls.filter((c) => c.name === 'quadraticCurveTo').length;
    // Needles are strokes; broad leaves are curves, an ash's sprig having more leaflets than an oak's.
    expect(curves(withPreset('pineLarge', { size: 1 }))).toBe(0);
    const oak = curves({ ...EZ_TREES.defaults, size: 1 });
    expect(curves({ ...EZ_TREES.defaults, size: 1, leafType: 'ash' })).toBeGreaterThan(oak);
    // One sprig a leaf rather than two at right angles.
    expect(curves({ ...EZ_TREES.defaults, size: 1, billboard: 'single' })).toBeCloseTo(oak / 2, -2);
    // Bare, it draws no leaves at all.
    expect(curves({ ...EZ_TREES.defaults, size: 1, leafCount: 0 })).toBe(0);
  });

  it('draws the trunk beneath the tokens and the rest over them, the same for the same seed and another for another', () => {
    const settings = { ...withPreset('bush3'), size: 1 };
    const px = PX_PER_SQUARE;
    expect(EZ_TREES.spec(settings)).toMatchObject({ image: true, overhead: true });
    const over = recordingContext(px, px);
    EZ_TREES.drawOverhead!(over.ctx, settings, 4);
    const beneath = recordingContext(px, px);
    EZ_TREES.draw(beneath.ctx, settings, 4);
    const whole = draw(settings, 4).calls;
    expect(beneath.calls.length).toBeGreaterThan(0);
    expect(beneath.calls.length).toBeLessThan(over.calls.length);
    expect(over.calls.length).toBeLessThan(whole.length);
    expect(draw(settings, 4).calls).not.toEqual(draw(settings, 5).calls);
    expect(BUSH_3.type).toBe('evergreen');
    expect(PINE_LARGE.leaves.type).toBe('pine');
  });
});
