import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SKETCH_OPTIONS,
  rememberedSketchOptions,
  rememberSketchOptions,
} from './sketch-options';

describe('sketch options', () => {
  afterEach(() => localStorage.clear());

  it('start as the picture was drawn before there were any: grid everywhere, hatching, in pencil', () => {
    expect(rememberedSketchOptions()).toEqual({
      gridInRooms: false,
      hatching: true,
      drawnWith: 'pencil',
    });
    expect(DEFAULT_SKETCH_OPTIONS).toEqual(rememberedSketchOptions());
  });

  it('are remembered in this browser for the next picture', () => {
    rememberSketchOptions({ gridInRooms: true, hatching: false, drawnWith: 'pen' });
    expect(rememberedSketchOptions()).toEqual({
      gridInRooms: true,
      hatching: false,
      drawnWith: 'pen',
    });
  });

  it('take the default for each option kept wrong, keep the rest, and leave aside what is no longer asked', () => {
    localStorage.setItem(
      'rrpg.sketchOptions',
      JSON.stringify({
        gridInRooms: 'yes',
        hatching: false,
        wallCaps: 'pointy',
        drawnWith: 'crayon',
      }),
    );
    expect(rememberedSketchOptions()).toEqual({
      gridInRooms: false,
      hatching: false,
      drawnWith: 'pencil',
    });
    localStorage.setItem('rrpg.sketchOptions', 'not json');
    expect(rememberedSketchOptions()).toEqual(DEFAULT_SKETCH_OPTIONS);
  });
});
