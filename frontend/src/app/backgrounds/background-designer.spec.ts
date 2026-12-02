import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FITTED } from '../ui/pan-zoom';
import { BackgroundDesigner, ovalPoints } from './background-designer';
import { BackgroundRendering, Region } from './background-rendering';
import { BackgroundDesign, designOf, Feature, newFeature } from './design';
import { setMode } from './design-edits';
import { DesignHistory } from './design-history';
import { canvasPointOf, editorFrame } from './editor-view';
import { SQUARE } from './materials';

const base = {
  material: 'grass',
  patch: null,
  patchAmount: 0.3,
  widthSquares: 30,
  heightSquares: 20,
  seed: 1,
};
const pts = (...xy: number[]) =>
  Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] }));
const pond = newFeature('lake', pts(4, 4, 10, 4, 10, 9, 4, 9), 'pond', 9)!;

/**
 * The editor over a design, its renders recorded. jsdom lays nothing out: the canvas is as large as it starts (960 by
 * 600 pixels), and a pointer's place on the page is its place on the canvas.
 */
function render(start: Feature[] = []) {
  const regions: Region[] = [];
  const rendering = {
    region: vi.fn(async (_d: BackgroundDesign, region: Region) => {
      regions.push(region);
      return true;
    }),
  };
  TestBed.configureTestingModule({
    providers: [{ provide: BackgroundRendering, useValue: rendering }],
  });
  const history = new DesignHistory({ ...designOf(base), features: start });
  const fixture = TestBed.createComponent(BackgroundDesigner);
  fixture.componentRef.setInput('history', history);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const canvas = el.querySelector('canvas')!;
  const frame = editorFrame(30 * SQUARE, 20 * SQUARE, 960, 600);
  /** Where a point, in squares, is on the page. */
  const at = (x: number, y: number) =>
    canvasPointOf(frame, fixture.componentInstance.view(), x * SQUARE, y * SQUARE);
  const pointer = (type: string, x: number, y: number, extra: MouseEventInit = {}) => {
    const p = at(x, y);
    canvas.dispatchEvent(
      new MouseEvent(type, { clientX: p.x, clientY: p.y, button: 0, bubbles: true, ...extra }),
    );
    fixture.detectChanges();
  };
  const click = (x: number, y: number, extra: MouseEventInit = {}) => {
    pointer('pointerdown', x, y, extra);
    pointer('pointerup', x, y, extra);
  };
  /** A press at one point, moved to another, and let go. */
  const drag = (from: [number, number], to: [number, number], extra: MouseEventInit = {}) => {
    pointer('pointerdown', ...from, extra);
    pointer('pointermove', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, extra);
    pointer('pointermove', ...to, extra);
    pointer('pointerup', ...to, extra);
  };
  const key = (name: string, extra: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key: name,
      bubbles: true,
      cancelable: true,
      ...extra,
    });
    canvas.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  const tool = (label: string) => {
    el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    fixture.detectChanges();
  };
  const features = () => history.design().features;
  const selected = () => fixture.componentInstance.selected();
  const hint = () => el.querySelector('.hint')!.textContent!.trim();
  return {
    fixture,
    el,
    canvas,
    history,
    regions,
    pointer,
    click,
    drag,
    key,
    tool,
    features,
    selected,
    hint,
  };
}

/** A feature's points, rounded to a hundredth of a square. */
const pointsOf = (f: Feature) =>
  f.curve.points.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]);

describe('BackgroundDesigner', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('marks the tool in hand as the board does (active, pressed), and only that one', () => {
    const { el, tool } = render();
    const marked = () =>
      [...el.querySelectorAll<HTMLButtonElement>('.toolbar button.active')].map((b) =>
        b.getAttribute('aria-label'),
      );
    expect(marked()).toEqual(['Select']);

    tool('Road');

    expect(marked()).toEqual(['Road']);
    expect(el.querySelector('button[aria-label="Road"]')!.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(el.querySelector('button[aria-label="Select"]')!.getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  describe('drawing', () => {
    it('draws a lake by clicking round it, closed by clicking its first point, and chooses it', () => {
      const { tool, click, features, selected, hint } = render();
      tool('Lake');
      click(2, 2);
      expect(hint()).toBe('2 more points at least; Escape stops.');
      click(6, 2);
      click(6, 5);
      expect(hint()).toContain('Click the first point');
      click(2, 5);
      click(2, 2);
      expect(features()).toHaveLength(1);
      const [lake] = features();
      expect(lake.kind).toBe('lake');
      expect(lake.curve.closed).toBe(true);
      expect(pointsOf(lake)).toEqual([
        [2, 2],
        [6, 2],
        [6, 5],
        [2, 5],
      ]);
      expect(selected()).toBe(lake.id);
      // The tool stays in hand.
      expect(hint()).toContain('Click round the lake');
    });

    it('ends a road with Enter, a double-click or a right click', () => {
      const { tool, click, key, pointer, features } = render();
      tool('Road');
      click(1, 1);
      click(5, 1);
      key('Enter');
      click(1, 3);
      click(4, 3);
      click(4, 3);
      pointer('dblclick', 4, 3);
      click(1, 5);
      click(6, 6);
      pointer('contextmenu', 6, 6, { button: 2 });
      expect(features().map((f) => [f.kind, f.curve.points.length])).toEqual([
        ['road', 2],
        ['road', 2],
        ['road', 2],
      ]);
      expect(features()[0].curve.closed).toBe(false);
    });

    it('draws none with too few points, and stops with Escape or another tool', () => {
      const { tool, click, key, features } = render();
      tool('River');
      click(1, 1);
      key('Escape');
      tool('Area');
      click(1, 1);
      click(3, 1);
      tool('Select');
      expect(features()).toEqual([]);
    });

    it('drags an oval with the Lake or Area tool', () => {
      const { tool, drag, features } = render();
      tool('Area');
      drag([3, 3], [9, 7]);
      expect(features()).toHaveLength(1);
      const [area] = features();
      expect(area.kind).toBe('area');
      expect(area.curve.points).toHaveLength(8);
      for (const p of area.curve.points) {
        expect(p.x).toBeGreaterThan(2);
        expect(p.x).toBeLessThan(10);
        expect(p.y).toBeGreaterThan(2);
        expect(p.y).toBeLessThan(8);
      }
    });

    it('makes a new boundary of the kind chosen beside its tool', () => {
      const { el, fixture, tool, click, key, features } = render();
      tool('Fence or wall');
      const kind = el.querySelector<HTMLSelectElement>('select[aria-label="New boundary"]')!;
      kind.value = 'hedge';
      kind.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      click(1, 1);
      click(8, 1);
      key('Enter');
      // A hedge as broad and tall as a new hedge is.
      expect(features()[0]).toMatchObject({
        kind: 'boundary',
        style: 'hedge',
        width: 0.9,
        height: 0.9,
      });
    });
  });

  describe('with Select', () => {
    it('chooses a feature by clicking inside it, and none by clicking beside it', () => {
      const { click, selected } = render([pond]);
      click(7, 6);
      expect(selected()).toBe('pond');
      click(20, 15);
      expect(selected()).toBeNull();
    });

    it('moves a whole feature, or one point, a drag being one step', () => {
      const { drag, features, history } = render([pond]);
      drag([7, 6], [8, 6]);
      expect(pointsOf(features()[0])[0]).toEqual([5, 4]);
      drag([11, 9], [12, 11]);
      expect(pointsOf(features()[0])[2]).toEqual([12, 11]);
      history.undo();
      expect(pointsOf(features()[0])[2]).toEqual([11, 9]);
      history.undo();
      expect(pointsOf(features()[0])).toEqual(pointsOf(pond));
    });

    it('adds a point with a double-click on the chosen line, and takes the marked one, or the feature, away', () => {
      const { click, pointer, key, features, selected } = render([pond]);
      click(7, 6);
      // The smooth line runs out past its corners: at the middle of the top, about 3.4 squares down.
      pointer('dblclick', 7, 3.4);
      expect(features()[0].curve.points).toHaveLength(5);
      // The new point is marked: Delete takes it away again.
      key('Delete');
      expect(pointsOf(features()[0])).toEqual(pointsOf(pond));
      // With no point marked, the feature goes.
      key('Delete');
      expect(features()).toEqual([]);
      expect(selected()).toBeNull();
    });

    it('keeps the fewest points a feature needs', () => {
      const triangle = newFeature('lake', pts(4, 4, 10, 4, 7, 9), 'tri', 3)!;
      const { click, key, features } = render([triangle]);
      click(7, 6);
      click(4, 4);
      key('Delete');
      expect(features()[0].curve.points).toHaveLength(3);
    });

    it('nudges the marked point with the arrow keys, a whole square with Shift', () => {
      const { click, key, features } = render([pond]);
      click(7, 6);
      click(4, 4);
      key('ArrowRight');
      key('ArrowDown', { shiftKey: true });
      expect(pointsOf(features()[0])[0]).toEqual([4.1, 5]);
    });

    it('bends a Bézier curve with its handles, the other turned the opposite way unless Alt is held', () => {
      const curved = setMode(pond, 'bezier');
      const { click, drag, features } = render([curved]);
      click(7, 6);
      const first = curved.curve.points[0];
      const handle = [first.x + first.out!.x, first.y + first.out!.y] as [number, number];
      drag(handle, [first.x + 2, first.y - 2]);
      const bent = features()[0].curve.points[0];
      expect(bent.out!.x).toBeCloseTo(2, 6);
      expect(bent.out!.y).toBeCloseTo(-2, 6);
      expect(bent.in!.x * bent.out!.y - bent.in!.y * bent.out!.x).toBeCloseTo(0, 6);
      drag([first.x + 2, first.y - 2], [first.x + 1, first.y + 2], { altKey: true });
      expect(features()[0].curve.points[0].in).toEqual(bent.in);
    });

    it('moves the view round with a drag where there is no feature', () => {
      const { fixture, drag } = render([pond]);
      drag([20, 15], [21, 15]);
      expect(fixture.componentInstance.view()).not.toEqual(FITTED);
    });
  });

  it('undoes and redoes with its buttons and Ctrl+Z', () => {
    const { el, fixture, tool, click, key, features } = render();
    const undo = el.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!;
    expect(undo.disabled).toBe(true);
    tool('Road');
    click(1, 1);
    click(5, 1);
    key('Enter');
    expect(undo.disabled).toBe(false);
    undo.click();
    fixture.detectChanges();
    expect(features()).toEqual([]);
    key('z', { ctrlKey: true, shiftKey: true });
    expect(features()).toHaveLength(1);
    key('z', { metaKey: true });
    expect(features()).toEqual([]);
  });

  it('renders at once after a change, but only once a drag rests or ends', async () => {
    const { regions, drag, pointer, tool, click, key } = render([pond]);
    await vi.advanceTimersByTimeAsync(0);
    expect(regions).toHaveLength(2);
    regions.length = 0;

    tool('Road');
    click(1, 1);
    click(5, 1);
    key('Enter');
    await vi.advanceTimersByTimeAsync(0);
    expect(regions).toHaveLength(2);
    regions.length = 0;

    tool('Select');
    pointer('pointerdown', 7, 6);
    pointer('pointermove', 7.5, 6);
    pointer('pointermove', 8, 6);
    await vi.advanceTimersByTimeAsync(50);
    expect(regions).toHaveLength(0);
    pointer('pointerup', 8, 6);
    await vi.advanceTimersByTimeAsync(0);
    expect(regions).toHaveLength(2);
    void drag;
  });

  it('makes ovals from two corners, a little uneven', () => {
    const points = ovalPoints({ x: 0, y: 0 }, { x: 8, y: 4 }, 0);
    expect(points).toHaveLength(8);
    expect(points[0].y).toBeCloseTo(2, 9);
    expect(points[2].x).toBeCloseTo(4, 9);
  });
});
