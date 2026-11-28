import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SKETCH_OPTIONS,
  rememberedSketchOptions,
  rememberSketchOptions,
} from './sketch-options';

describe('sketch options', () => {
  afterEach(() => localStorage.clear());

  it('start as the picture was drawn before there were any: grid everywhere, hatching, round wall ends', () => {
    expect(rememberedSketchOptions()).toEqual({
      gridInRooms: false,
      hatching: true,
      wallCaps: 'round',
    });
    expect(DEFAULT_SKETCH_OPTIONS).toEqual(rememberedSketchOptions());
  });

  it('are remembered in this browser for the next picture', () => {
    rememberSketchOptions({ gridInRooms: true, hatching: false, wallCaps: 'butt' });
    expect(rememberedSketchOptions()).toEqual({
      gridInRooms: true,
      hatching: false,
      wallCaps: 'butt',
    });
  });

  it('take the default for each option kept wrong, and keep the rest', () => {
    localStorage.setItem(
      'rrpg.sketchOptions',
      JSON.stringify({ gridInRooms: 'yes', hatching: false, wallCaps: 'pointy' }),
    );
    expect(rememberedSketchOptions()).toEqual({
      gridInRooms: false,
      hatching: false,
      wallCaps: 'round',
    });
    localStorage.setItem('rrpg.sketchOptions', 'not json');
    expect(rememberedSketchOptions()).toEqual(DEFAULT_SKETCH_OPTIONS);
  });
});
