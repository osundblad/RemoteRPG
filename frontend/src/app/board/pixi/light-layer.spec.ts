import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapObject, renderState } from '../../../testing/pixi-board';
import { recordingContext } from '../../../testing/recording-context';
import { Fog, Glow } from '../../core/models';
import { lightened, LightLayer, LightScene, paintLight, paintShade } from './light-layer';

/** The corners as the server sends them: 32-bit floats. */
function polygon(...values: number[]): string {
  const view = new DataView(new ArrayBuffer(values.length * 4));
  values.forEach((value, i) => view.setFloat32(i * 4, value));
  return btoa(String.fromCharCode(...new Uint8Array(view.buffer)));
}

const torch: Glow = {
  x: 100,
  y: 200,
  radius: 70,
  color: '#ffcc88',
  intensity: 0.5,
  polygon: polygon(30, 130, 170, 130, 170, 270),
};

const scene: LightScene = {
  originX: -70,
  originY: 0,
  width: 700,
  height: 350,
  ambient: '#101010',
  glows: [torch],
  sight: '',
  roofs: false,
};

const blankFog: Fog = {
  originX: 0,
  originY: 0,
  cellSize: 70,
  cols: 1,
  rows: 1,
  visible: '',
  explored: '',
  sight: '',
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

  it('is the ambient light with each lamp on it, as far as it shines', () => {
    const { ctx, calls } = recordingContext(1, 1);
    paintLight(ctx, scene, 0.5);

    const of = (name: string) => calls.filter((c) => c.name === name).map((c) => c.args);
    expect(of('scale')).toEqual([[0.5, 0.5]]);
    expect(of('fillRect')).toEqual([
      [-70, 0, 700, 350],
      [30, 130, 140, 140],
    ]);
    expect(of('set globalCompositeOperation')).toEqual([['lighten'], ['screen']]);
    expect(of('lineTo')).toEqual([
      [30, 130],
      [170, 130],
      [170, 270],
    ]);
    expect(of('clip')).toHaveLength(1);
    expect(of('createRadialGradient')).toEqual([[100, 200, 0, 100, 200, 70]]);
    const { stops } = of('set fillStyle').at(-1)![0] as { stops: [number, string][] };
    expect(stops[0]).toEqual([0, '#ffcc8880']);
    expect(stops.at(-1)).toEqual([1, '#ffcc8800']);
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

    const { ctx, calls } = recordingContext(1, 1);
    paintShade(ctx, { ...scene, ambient: '#800000' }, 1);
    const of = (name: string) => calls.filter((c) => c.name === name).map((c) => c.args);
    expect(of('set fillStyle')[0]).toEqual(['#0000007f']);
    expect(of('set globalCompositeOperation')).toEqual([['destination-out']]);
    const { stops } = of('set fillStyle').at(-1)![0] as { stops: [number, string][] };
    expect(stops[0]).toEqual([0, '#ffffff80']);
  });

  it('shows what the PCs see without light dim rather than dark, on the ground and on roofs', () => {
    const sight = polygon(100, 100, 50, 3, 60, 60, 140, 60, 140, 140); // x, y, radius, corners
    const calls = (paint: typeof paintLight, ambient: string) => {
      const recorded = recordingContext(1, 1);
      paint(recorded.ctx, { ...scene, glows: [], ambient, sight }, 1);
      return recorded.calls;
    };
    const ground = calls(paintLight, '#000000');
    expect(ground.filter((c) => c.name === 'set fillStyle').at(-1)!.args).toEqual(['#646a78']);
    expect(ground.filter((c) => c.name === 'arc')[0].args.slice(0, 3)).toEqual([100, 100, 50]);
    expect(ground.filter((c) => c.name === 'fill')).toHaveLength(1);

    expect(calls(paintShade, '#000000').filter((c) => c.name === 'fill')).toHaveLength(1);
    // Brighter than that already: nothing to lighten.
    expect(calls(paintShade, '#ffffff').filter((c) => c.name === 'fill')).toHaveLength(0);
  });

  it('draws the light again for the players when what they see without light changes', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => recordingContext(1, 1).ctx as never,
    );
    const glows = [torch];
    const seeing = (sight: string) => ({ ...blankFog, sight });
    const drawsAgain = (isGm: boolean) => {
      const layer = new LightLayer();
      const state = { dark: true, isGm, glows };
      layer.sync(renderState({ ...state, fog: seeing('') }));
      const first = layer.picture;
      layer.sync(renderState({ ...state, fog: seeing(polygon(1, 1, 5, 0)) }));
      return layer.picture !== first;
    };
    expect(drawsAgain(false)).toBe(true);
    expect(drawsAgain(true)).toBe(false);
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
