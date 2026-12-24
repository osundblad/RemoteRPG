import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapObject, renderState, token, wall } from '../../../testing/pixi-board';
import { recordingContext } from '../../../testing/recording-context';
import { Fog, Glow } from '../../core/models';
import { LitCells, lightened, LightLayer, LightScene, paintLight, paintShade } from './light-layer';

const torch: Glow = {
  x: 100,
  y: 200,
  radius: 70,
  color: '#ffcc88',
  intensity: 0.5,
  left: 30,
  top: 130,
  cellSize: 14,
  cols: 10,
  rows: 10,
  cells: '/////w==',
};

const scene: LightScene = {
  originX: -70,
  originY: 0,
  width: 700,
  height: 350,
  ambient: '#101010',
  glows: [torch],
  fog: null,
  walls: [],
  roofs: false,
};

/** The cells the lamp lights, on a canvas half as large as they are, with a cell around them. */
function litCells(): LitCells {
  const canvas = document.createElement('canvas');
  canvas.width = 84;
  canvas.height = 84;
  return { seen: null, lit: () => ({ canvas, left: 16, top: 116, width: 168, height: 168 }) };
}

const blankFog: Fog = {
  originX: 0,
  originY: 0,
  cellSize: 70,
  cols: 1,
  rows: 1,
  visible: '',
  explored: '',
};

describe('LightLayer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('draws nothing over a map that is not dark, or whose picture is lit already', () => {
    const layer = new LightLayer();
    layer.sync(renderState({ glows: [torch] }));
    expect(layer.picture).toBeNull();
    layer.sync(renderState({ dark: true, bakedLighting: true, glows: [torch] }));
    expect(layer.picture).toBeNull();
    expect(layer.layer.eventMode).toBe('none');
  });

  it('multiplies the light with the whole board, drawn again only when it changed', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => recordingContext(1, 1).ctx as never,
    );
    const layer = new LightLayer();
    const glows = [torch];
    const dark = { dark: true, originX: -70, worldWidth: 4096, worldHeight: 1024, glows };
    layer.sync(renderState(dark));

    const first = layer.picture!;
    expect(first.blendMode).toBe('multiply');
    expect(first.position).toMatchObject({ x: -70, y: 0 });
    expect(first.scale.x).toBe(2); // at most 2048 pixels across
    layer.sync(renderState(dark));
    expect(layer.picture).toBe(first);

    layer.sync(renderState({ ...dark, glows: [] }));
    expect(layer.picture).not.toBe(first);
    expect(first.destroyed).toBe(true);
    layer.sync(renderState({ ...dark, dark: false }));
    expect(layer.picture).toBeNull();
  });

  /** The calls on every canvas asked for a context from now on, in order. */
  function recorded(): { name: string; args: unknown[] }[][] {
    const all: { name: string; args: unknown[] }[][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      const { ctx, calls } = recordingContext(1, 1);
      all.push(calls);
      return ctx as never;
    });
    return all;
  }

  it('is the ambient light with each lamp on it, on the cells it lights, fading out as far as it shines', () => {
    const canvases = recorded();
    const { ctx, calls } = recordingContext(1, 1);
    const cells = litCells();
    paintLight(ctx, scene, cells, 0.5);

    const of = (list: typeof calls, name: string) =>
      list.filter((c) => c.name === name).map((c) => c.args);
    expect(of(calls, 'scale')).toEqual([[0.5, 0.5]]);
    expect(of(calls, 'fillRect')).toEqual([[-70, 0, 700, 350]]);
    expect(of(calls, 'set globalCompositeOperation')).toEqual([['lighten'], ['screen']]);
    expect(of(calls, 'drawImage').map((args) => args.slice(1))).toEqual([[16, 116, 168, 168]]);

    const [light] = canvases;
    expect(of(light, 'drawImage')).toEqual([[cells.lit(torch)!.canvas, 0, 0]]);
    expect(of(light, 'set globalCompositeOperation'), 'only on those cells').toEqual([
      ['source-in'],
    ]);
    expect(of(light, 'scale')).toEqual([[0.5, 0.5]]);
    expect(of(light, 'translate')).toEqual([[-16, -116]]);
    expect(of(light, 'createRadialGradient')).toEqual([[100, 200, 0, 100, 200, 70]]);
    expect(of(light, 'fillRect')).toEqual([[16, 116, 168, 168]]);
    const { stops } = of(light, 'set fillStyle').at(-1)![0] as { stops: [number, string][] };
    expect(stops[0]).toEqual([0, '#ffcc8880']);
    expect(stops.at(-1)).toEqual([1, '#ffcc8800']);
  });

  it('leaves out a lamp whose light cannot be drawn', () => {
    const { ctx, calls } = recordingContext(1, 1);
    paintLight(ctx, scene, { seen: null, lit: () => null }, 1);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    paintLight(ctx, scene, litCells(), 1);
    expect(calls.filter((c) => c.name === 'drawImage')).toHaveLength(0);
  });

  it('has the darkness apart for roofs, where there are any: black but where it is light', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => recordingContext(1, 1).ctx as never,
    );
    const layer = new LightLayer();
    layer.sync(renderState({ dark: true }));
    expect(layer.shade).toBeNull();
    layer.sync(
      renderState({ dark: true, objects: [mapObject({ id: 'o', overheadImageId: 'roof' })] }),
    );
    const shade = layer.shade!;
    expect(shade.blendMode).not.toBe('multiply');
    expect(layer.layer.children).not.toContain(shade);
    layer.destroy();
    expect(shade.destroyed).toBe(true);

    const canvases = recorded();
    const { ctx, calls } = recordingContext(1, 1);
    paintShade(ctx, { ...scene, ambient: '#800000' }, litCells(), 1);
    const of = (name: string) => calls.filter((c) => c.name === name).map((c) => c.args);
    expect(of('set fillStyle')[0]).toEqual(['#0000007f']);
    expect(of('set globalCompositeOperation')).toEqual([['destination-out']]);
    const { stops } = canvases[0].filter((c) => c.name === 'set fillStyle').at(-1)!.args[0] as {
      stops: [number, string][];
    };
    expect(stops[0]).toEqual([0, '#ffffff80']);
  });

  it('shows what the PCs see without light dim rather than dark, on the ground and on roofs', () => {
    const canvas = document.createElement('canvas');
    const seen = { canvas, left: -70, top: 0, width: 700, height: 350 };
    const calls = (paint: typeof paintLight, ambient: string) => {
      const recorded = recordingContext(1, 1);
      paint(recorded.ctx, { ...scene, glows: [], ambient }, { seen, lit: () => null }, 1);
      return recorded.calls;
    };
    const ground = calls(paintLight, '#000000');
    const named = (list: typeof ground, name: string) => list.filter((c) => c.name === name);
    expect(named(ground, 'drawImage').map((c) => c.args)).toEqual([[canvas, -70, 0, 700, 350]]);

    const roofs = calls(paintShade, '#000000');
    expect(named(roofs, 'drawImage')).toHaveLength(1);
    expect(named(roofs, 'set globalAlpha').map((c) => c.args[0])).toEqual([0x78 / 255, 1]);
    // Brighter than that already: nothing to lighten.
    expect(named(calls(paintShade, '#ffffff'), 'drawImage')).toHaveLength(0);
  });

  it('draws the light again for the players when what they see without light changes', () => {
    recorded();
    const fog = { ...blankFog, visible: 'Aw==', dim: 'AQ==' };
    const glows = [torch];
    const base = { dark: true, isGm: false, glows, fog };
    const drawsAgain = (from: Parameters<typeof renderState>[0], to: typeof from) => {
      const layer = new LightLayer();
      layer.sync(renderState({ ...base, ...from }));
      const first = layer.picture;
      expect(first).not.toBeNull();
      layer.sync(renderState({ ...base, ...to }));
      return layer.picture !== first;
    };
    expect(drawsAgain({}, { fog: { ...fog } }), 'the same').toBe(false);
    expect(drawsAgain({}, { fog: { ...fog, dim: 'Ag==' } })).toBe(true);
    expect(drawsAgain({}, { fog: { ...fog, originX: 70 } })).toBe(true);
    expect(drawsAgain({}, { walls: [wall({ id: 'w' })] })).toBe(true);
    // What they see because it is lit is the lamps' to show.
    const more = { visible: 'Bw==', explored: 'Bw==' };
    expect(drawsAgain({}, { fog: { ...fog, ...more } })).toBe(false);
    // Nobody sees without light.
    const none = { ...fog, dim: '' };
    expect(drawsAgain({ fog: none }, { fog: { ...none, ...more } })).toBe(false);
    // The fog does not say what they see without light: it may be all they see.
    const unsaid = { ...fog, dim: null };
    expect(drawsAgain({ fog: unsaid }, { fog: { ...unsaid, ...more } })).toBe(true);
    // The GM sees in the dark anyway.
    expect(drawsAgain({ isGm: true }, { isGm: true, fog: { ...fog, dim: 'Ag==' } })).toBe(false);
  });

  it('stays as it is wherever the PCs are moved, until the fog says they see something else', () => {
    recorded();
    const fog = { ...blankFog, visible: 'AQ==', dim: 'AQ==' };
    const pc = token({ id: 'pc', type: 'PC', visionRadius: 5, darkSight: 2, x: 35, y: 35 });
    const state = { dark: true, isGm: false, fog, glows: [torch] };
    const layer = new LightLayer();
    layer.sync(renderState({ ...state, tokens: [pc] }));
    const first = layer.picture;
    layer.sync(renderState({ ...state, tokens: [{ ...pc, x: 700 }] }));
    expect(layer.picture).toBe(first);
  });

  it('keeps the picture of what the PCs see for as long as they see the same', () => {
    const canvases = recorded();
    const state = { dark: true, isGm: false, fog: { ...blankFog, visible: 'AQ==' } };
    const layer = new LightLayer();
    layer.sync(renderState(state));
    expect(canvases, 'what they see, and the light').toHaveLength(2);

    layer.sync(renderState({ ...state, ambientLight: '#101010' }));
    expect(canvases, 'the light').toHaveLength(3);
    layer.sync(renderState({ ...state, fog: { ...state.fog, dim: 'Ag==', cols: 2 } }));
    expect(canvases, 'both').toHaveLength(5);

    layer.sync(renderState({ ...state, dark: false }));
    layer.sync(renderState(state));
    expect(canvases, 'both, after a map that is not dark').toHaveLength(7);
  });

  it('lets the GM see in the dark', () => {
    expect(lightened('#000000', 0.5)).toBe('#808080');
    expect(lightened('#102030', 0)).toBe('#102030');
    expect(lightened('#102030', 1)).toBe('#ffffff');
    const fills: unknown[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      const { ctx, calls } = recordingContext(1, 1);
      fills.push(calls);
      return ctx as never;
    });
    const ambient = (isGm: boolean) => {
      fills.length = 0;
      new LightLayer().sync(renderState({ dark: true, ambientLight: '#000000', isGm }));
      const calls = fills[0] as { name: string; args: unknown[] }[];
      return calls.find((c) => c.name === 'set fillStyle')!.args[0];
    };
    expect(ambient(false)).toBe('#000000');
    expect(ambient(true)).toBe('#808080');
  });
});
