// Pixi's hit test, as the board's app loads it: what a press on a measure lands on.
import 'pixi.js/events';
import {
  Container,
  EventBoundary,
  FederatedPointerEvent,
  Graphics,
  Rectangle,
  Text,
  updateRenderGroupTransforms,
} from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard } from '../../../testing/pixi-board';
import { HEX_ROW, hexCenter, nearestHexCorner } from '../../core/hexes';
import { RenderScheduler } from '../render-scheduler';
import {
  ENDED_MEASURE_MS,
  LIVE_MEASURE_MS,
  MeasureContext,
  MeasureLayer,
  MeasureShown,
  MY_MEASURE,
} from './measure-layer';

const CONTEXT: MeasureContext = {
  square: { size: 5, unit: 'ft' },
  diagonals: 'EACH_COUNTS_ONE',
  shape: 'SQUARES',
  private: true,
  moves: [],
};

/** A measure layer over the board of the tests, at its natural size from the top left corner, showing map m1. */
function layer(context: Partial<MeasureContext> = {}) {
  const { board } = fakeBoard();
  board.view.setBoard(0, 0, 1400, 1050);
  board.view.applyView(400, 300, 1);
  const scheduler = { request: vi.fn(), animate: vi.fn() };
  let shown: string | null = 'm1';
  let drawn: MeasureContext | null = { ...CONTEXT, ...context };
  const showMine = vi.fn();
  const measures = new MeasureLayer(
    board.view,
    scheduler as unknown as RenderScheduler,
    () => shown,
    () => drawn,
    showMine,
  );
  return {
    measures,
    scheduler,
    showMine,
    showMap: (mapId: string | null) => (shown = mapId),
    setContext: (next: MeasureContext | null) => (drawn = next),
  };
}

/** A measure on m1 from the middle of a square to the middle of the one seven squares right of it. */
function measure(fields: Partial<MeasureShown> = {}): MeasureShown {
  return {
    mapId: 'm1',
    line: { fromX: 35, fromY: 35, toX: 525, toY: 35 },
    ended: false,
    shown: true,
    color: '#3366ff',
    name: 'Alice',
    ...fields,
  };
}

/** Whether a piece of the layer shows: it and every container it lies in. */
function showing(node: Container): boolean {
  for (let at: Container | null = node; at; at = at.parent) {
    if (!at.visible) {
      return false;
    }
  }
  return true;
}

/** What the plates shown say, plate by plate. */
function plates(measures: MeasureLayer): string[][] {
  return measures.layer.children
    .filter((child) => child instanceof Container && showing(child))
    .map((child) =>
      child.children
        .filter((part): part is Text => part instanceof Text && showing(part))
        .map((text) => text.text),
    )
    .filter((texts) => texts.length > 0);
}

/** The eye of the viewer's own plate. */
function eyeOf(measures: MeasureLayer): Container {
  const plate = measures.layer.children.find(
    (child) => child instanceof Container && child.children.some((part) => part instanceof Text),
  ) as Container;
  return plate.children.at(-2) as Container; // the eye, before the ×
}

describe('MeasureLayer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows another's measure with its length, the squares and their name, letting presses through", () => {
    const { measures } = layer();

    measures.set('p-alice', measure());
    measures.draw();

    expect(plates(measures)).toEqual([['35 ft', '7 squares', 'Alice']]);
    expect(measures.layer.eventMode).toBe('passive');
  });

  it('counts how much higher or lower its end is, and says so under the length', () => {
    const { measures } = layer();

    // Seven squares across to a bird 7 squares up: each diagonal counts 1, so 7 squares, 35 ft.
    measures.set(
      'p-alice',
      measure({
        line: { fromX: 35, fromY: 35, toX: 525, toY: 35, fromElevation: 0, toElevation: 7 },
      }),
    );
    measures.draw();
    expect(plates(measures)).toEqual([['35 ft', '7 squares', '35 ft higher', 'Alice']]);

    measures.set(
      'p-alice',
      measure({
        line: { fromX: 35, fromY: 35, toX: 105, toY: 35, fromElevation: 9, toElevation: 0 },
      }),
    );
    measures.draw();
    expect(plates(measures)).toEqual([['45 ft', '9 squares', '45 ft lower', 'Alice']]);
  });

  it('puts the plate beyond the end, on the side the line goes', () => {
    const { measures } = layer();
    const plateOf = () =>
      measures.layer.children.find(
        (child) => child instanceof Container && child.children.length > 1,
      ) as Container;

    measures.set('p-alice', measure());
    measures.draw();
    const right = plateOf();
    expect(right.x).toBeGreaterThan(525);
    expect(right.y).toBeLessThan(35);
    expect(right.y + right.height).toBeGreaterThan(35);

    measures.set('p-alice', measure({ line: { fromX: 525, fromY: 35, toX: 35, toY: 35 } }));
    measures.draw();
    expect(right.x + right.width).toBeLessThan(35);
  });

  it('counts the squares only, for a scale without a unit, and as the diagonals count', () => {
    const { measures } = layer({ square: { size: 1, unit: '' }, diagonals: 'ALTERNATE' });

    measures.set('p-alice', measure({ line: { fromX: 35, fromY: 35, toX: 245, toY: 245 } }));
    measures.draw();

    expect(plates(measures)).toEqual([['4 squares', 'Alice']]);
  });

  it('counts hexes on a hex map, the diagonal rule left out on the ground', () => {
    const { measures } = layer({
      square: { size: 1, unit: '' },
      diagonals: 'ALTERNATE',
      shape: 'HEX_POINTY',
    });
    const from = hexCenter('HEX_POINTY', { q: 0, r: 0 });
    const to = hexCenter('HEX_POINTY', { q: 2, r: 3 });

    measures.set(
      'p-alice',
      measure({ line: { fromX: from.x, fromY: from.y, toX: to.x, toY: to.y } }),
    );
    measures.draw();

    expect(plates(measures)).toEqual([['5 hexes', 'Alice']]);
  });

  it('draws only the measures of the map shown, and none without a map', () => {
    const { measures, showMap, setContext } = layer();
    measures.set('p-alice', measure({ mapId: 'm2' }));
    measures.draw();
    expect(plates(measures)).toEqual([]);

    showMap('m2');
    measures.draw();
    expect(plates(measures)).toHaveLength(1);

    setContext(null);
    measures.draw();
    expect(plates(measures)).toEqual([]);
  });

  it("lets go of another's measure under way that goes quiet, and of one let go of after a while", () => {
    const { measures, scheduler } = layer();

    measures.set('p-alice', measure());
    vi.advanceTimersByTime(LIVE_MEASURE_MS - 1);
    measures.set('p-alice', measure()); // a word of it: its time starts anew
    vi.advanceTimersByTime(LIVE_MEASURE_MS - 1);
    expect(measures.get('p-alice')).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(measures.get('p-alice')).toBeUndefined();
    expect(scheduler.request).toHaveBeenCalled();

    measures.set('p-alice', measure({ ended: true }));
    vi.advanceTimersByTime(ENDED_MEASURE_MS - 1);
    expect(measures.get('p-alice')).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(measures.get('p-alice')).toBeUndefined();
  });

  it("keeps the viewer's own measure while under way, and lets it go a while after it ends", () => {
    const { measures } = layer();

    measures.set(MY_MEASURE, measure({ name: '' }));
    vi.advanceTimersByTime(ENDED_MEASURE_MS * 2);
    expect(measures.get(MY_MEASURE)).toBeDefined();

    measures.set(MY_MEASURE, measure({ name: '', ended: true }));
    vi.advanceTimersByTime(ENDED_MEASURE_MS);
    expect(measures.get(MY_MEASURE)).toBeUndefined();
  });

  it('lets a press on its line go to the token under it, and takes one on its plate, on its words too', () => {
    const { measures } = layer();
    measures.set('p-alice', measure({ ended: true }));
    measures.draw();
    // As on the board: under a stage that takes the pointer, with a token under the measure.
    const token = new Graphics().rect(0, 0, 1400, 1050).fill(0);
    token.eventMode = 'static';
    const stage = new Container();
    stage.eventMode = 'static';
    stage.hitArea = new Rectangle(0, 0, 1400, 1050);
    stage.addChild(token, measures.layer);
    stage.enableRenderGroup();
    updateRenderGroupTransforms(stage.renderGroup!, true);
    const boundary = new EventBoundary(stage);

    expect(boundary.hitTest(200, 35)).toBe(token);
    const plate = measures.layer.children.find(
      (child): child is Container =>
        child instanceof Container && child.children.some((part) => part instanceof Text),
    )!;
    const words = plate.children.find(
      (part): part is Text => part instanceof Text && part.visible,
    )!;
    const at = words.getBounds();
    expect(boundary.hitTest((at.minX + at.maxX) / 2, (at.minY + at.maxY) / 2)).toBe(
      plate.children[0],
    );
  });

  describe('the eye', () => {
    it("is a button on a GM's own measure let go of, which shows it to the players", () => {
      const { measures, showMine } = layer();
      measures.set(MY_MEASURE, measure({ name: '', shown: false }));
      measures.draw();
      const eye = eyeOf(measures);
      expect(showing(eye)).toBe(true);
      expect(eye.eventMode).toBe('none'); // under way: only a mark that it is the GM's

      measures.set(MY_MEASURE, measure({ name: '', shown: false, ended: true }));
      measures.draw();
      expect(eye.eventMode).toBe('static');
      expect(measures.plateUnder(eye)).toBe('button');
      const stop = vi.fn();
      eye.emit('pointerdown', { stopPropagation: stop } as unknown as FederatedPointerEvent);
      eye.emit('pointertap', { stopPropagation: stop } as unknown as FederatedPointerEvent);
      expect(stop).toHaveBeenCalledTimes(2);
      expect(showMine).toHaveBeenCalledTimes(1);

      measures.set(MY_MEASURE, measure({ name: '', shown: true, ended: true }));
      measures.draw();
      expect(showing(eye)).toBe(true); // open now, and nothing to press
      expect(eye.eventMode).toBe('none');
      eye.emit('pointertap', { stopPropagation: stop } as unknown as FederatedPointerEvent);
      expect(showMine).toHaveBeenCalledTimes(1);
    });

    it("is not on a player's own measure, which everybody sees", () => {
      const { measures } = layer({ private: false });
      measures.set(MY_MEASURE, measure({ name: '', ended: true }));
      measures.draw();

      expect(showing(eyeOf(measures))).toBe(false);
      expect(plates(measures)).toEqual([['35 ft', '7 squares']]);
    });

    it("marks another GM's measure the players do not see, and nothing on one they do", () => {
      const { measures } = layer();
      measures.set('p-gm2', measure({ shown: false, ended: true }));
      measures.draw();
      const eye = eyeOf(measures);
      expect(showing(eye)).toBe(true);
      expect(eye.eventMode).toBe('none');
      // Only a mark: the plate under it takes the pointer, as all of a measure's plate does.
      expect(measures.plateUnder(eye)).toBeNull();
      expect(measures.plateUnder(eye.parent!.children[0])).toBe('plate');
      expect(measures.plateUnder(measures.layer)).toBeNull();

      measures.set('p-gm2', measure({ shown: true, ended: true }));
      measures.draw();
      expect(showing(eye)).toBe(false);
    });
  });

  describe('a token dragged', () => {
    it('shows how far it went, from the square it started in to the one it lands in, above it', () => {
      const moves = [{ from: { x: 35, y: 35 }, at: { x: 250, y: 40 }, lands: { x: 245, y: 35 } }];
      const { measures } = layer({ moves });

      measures.draw();

      expect(plates(measures)).toEqual([['15 ft', '3 squares']]);
      const plate = measures.layer.children.find(
        (child) => child instanceof Container && child.children.length > 1 && showing(child),
      )!;
      expect(plate.y + plate.height).toBeLessThan(40 - 28);
      // See-through, unlike a measure's: presses are for the tokens under it.
      const background = (plate as Container).children[0];
      expect(background.eventMode).toBe('none');
      expect(measures.plateUnder(background)).toBeNull();
    });

    it('on hexes counts the hexes it went, a big one as many as it went', () => {
      const a = hexCenter('HEX_FLAT', { q: 0, r: 1 });
      const b = hexCenter('HEX_FLAT', { q: 3, r: 0 });
      const corner = nearestHexCorner('HEX_FLAT', 300, 300);
      const moves = [
        { from: a, at: b, lands: b },
        // Two hexes on: still where three hexes meet.
        {
          from: corner,
          at: corner,
          lands: { x: corner.x + 2 * HEX_ROW, y: corner.y },
          size: 2,
        },
      ];
      const { measures } = layer({ moves, shape: 'HEX_FLAT' });

      measures.draw();

      expect(plates(measures)).toEqual([
        ['15 ft', '3 hexes'],
        ['10 ft', '2 hexes'],
      ]);
    });

    it('by waypoints, draws its way by them, each leg its length, and the whole way above it', () => {
      const { measures, setContext } = layer({
        diagonals: 'ALTERNATE',
        moves: [
          {
            from: { x: 35, y: 35 },
            via: [{ x: 105, y: 105 }],
            at: { x: 175, y: 175 },
            lands: { x: 175, y: 175 },
          },
        ],
      });

      measures.draw();

      // A diagonal step each leg: the second counts two, as alternate diagonals go on across the legs.
      expect(plates(measures)).toEqual([['15 ft', '3 squares', '10 ft this leg'], ['5 ft']]);

      setContext({
        ...CONTEXT,
        moves: [{ from: { x: 35, y: 35 }, at: { x: 175, y: 35 }, lands: { x: 175, y: 35 } }],
      });
      measures.draw();
      expect(plates(measures)).toEqual([['10 ft', '2 squares']]);
    });

    it('draws the bends of a way round walls with no dot or plate, the leg going on to the next waypoint', () => {
      const { measures } = layer({
        moves: [
          {
            from: { x: 35, y: 35 },
            via: [
              { x: 35, y: 175 },
              { x: 175, y: 175 },
              { x: 175, y: 35 },
            ],
            bends: [0, 2],
            at: { x: 315, y: 35 },
            lands: { x: 315, y: 35 },
          },
        ],
      });

      measures.draw();

      // 2 down and 2 across to the waypoint; 2 up and 2 across from it, with no plate at either bend.
      expect(plates(measures)).toEqual([['40 ft', '8 squares', '20 ft this leg'], ['20 ft']]);
    });

    it('says nothing while it is still in the square it started in, and nothing once no drag is left', () => {
      const { measures, setContext } = layer({
        moves: [{ from: { x: 35, y: 35 }, at: { x: 60, y: 50 }, lands: { x: 60, y: 50 } }],
      });
      measures.draw();
      expect(plates(measures)).toEqual([]);

      setContext({
        ...CONTEXT,
        moves: [{ from: { x: 35, y: 35 }, at: { x: 175, y: 35 }, lands: { x: 175, y: 35 } }],
      });
      measures.draw();
      expect(plates(measures)).toEqual([['10 ft', '2 squares']]);

      setContext({ ...CONTEXT, moves: [] });
      measures.draw();
      expect(plates(measures)).toEqual([]);
    });
  });

  it("says where a wall stops the viewer's drag, whatever distances they show, until none does", () => {
    const blocked = {
      stop: { x: 175, y: 105 },
      wall: { x: 210, y: 105 },
      pointer: { x: 385, y: 105 },
      size: 1,
    };
    const { measures, setContext } = layer();
    measures.draw();
    expect(plates(measures)).toEqual([]);

    setContext({ ...CONTEXT, blocked });
    measures.draw();
    expect(plates(measures)).toEqual([['Stops here']]);
    const line = measures.layer.children.find(
      (child) => child instanceof Graphics && showing(child) && child.getLocalBounds().width > 150,
    );
    expect(line).toBeDefined(); // the dashed line on to the pointer

    setContext({ ...CONTEXT, blocked: null });
    measures.draw();
    expect(plates(measures)).toEqual([]);
    expect(line!.visible).toBe(false);
  });

  it('says that Shift gets the drag through a wall, where it does', () => {
    const at = { x: 175, y: 105 };
    const { measures, setContext } = layer();
    setContext({
      ...CONTEXT,
      blocked: { stop: at, wall: at, pointer: at, size: 1, passWithShift: true },
    });
    measures.draw();
    expect(plates(measures)).toEqual([['Stops here · Shift to go through']]);
  });

  it('draws only the line of a move that is no more than that, whole or dashed', () => {
    const { measures, setContext } = layer();
    const move = { from: { x: 35, y: 35 }, at: { x: 385, y: 35 }, lands: { x: 385, y: 35 } };
    const strokes = () =>
      measures.layer.children
        .filter((child): child is Graphics => child instanceof Graphics && showing(child))
        .flatMap((g) => g.context.instructions)
        .filter((i) => i.action === 'stroke')
        .map((i) => (i.data as { path: { instructions: unknown[] } }).path.instructions.length);

    setContext({ ...CONTEXT, moves: [{ ...move, lineOnly: true }] });
    measures.draw();
    expect(plates(measures)).toEqual([]);
    expect(strokes()).toEqual([2, 2]); // the casing and the line, each from end to end

    setContext({ ...CONTEXT, moves: [{ ...move, lineOnly: true, dashed: true }] });
    measures.draw();
    expect(plates(measures)).toEqual([]);
    expect(Math.min(...strokes())).toBeGreaterThan(4);
  });

  it("takes the others' measures away for another map, keeping the viewer's, and all of them when told", () => {
    const { measures } = layer();
    measures.set('p-alice', measure());
    measures.set(MY_MEASURE, measure({ name: '' }));

    measures.dropOthers();
    expect(measures.get('p-alice')).toBeUndefined();
    expect(measures.get(MY_MEASURE)).toBeDefined();
    expect(measures.remove('p-alice')).toBe(false);

    measures.dropAll();
    expect(measures.get(MY_MEASURE)).toBeUndefined();
  });

  it("draws the ruler's dot where a measure would start, under the measures, until it is taken away", () => {
    const { measures, scheduler, setContext } = layer();
    const dot = measures.layer.children[0];
    measures.set(MY_MEASURE, measure({ name: '' }));
    scheduler.request.mockClear();

    measures.setAim({ x: 105, y: 35 }, '#3366ff');
    expect(scheduler.request).toHaveBeenCalledTimes(1);
    measures.setAim({ x: 105, y: 35 }, '#3366ff'); // where it is: nothing to draw again
    expect(scheduler.request).toHaveBeenCalledTimes(1);
    measures.draw();
    expect(measures.aimAt()).toEqual({ x: 105, y: 35 });
    expect(dot.visible).toBe(true);
    expect(measures.layer.getChildIndex(dot)).toBe(0);

    setContext(null); // no map shown
    measures.draw();
    expect(dot.visible).toBe(false);

    setContext(CONTEXT);
    measures.setAim(null, '');
    measures.draw();
    expect(dot.visible).toBe(false);

    measures.setAim({ x: 105, y: 35 }, '#3366ff');
    measures.dropAll();
    expect(measures.aimAt()).toBeNull();
  });

  it('stops its timers when the board is destroyed', () => {
    const { measures, scheduler } = layer();
    measures.set('p-alice', measure({ ended: true }));
    scheduler.request.mockClear();

    measures.destroy();
    vi.advanceTimersByTime(ENDED_MEASURE_MS);

    expect(scheduler.request).not.toHaveBeenCalled();
  });
});
