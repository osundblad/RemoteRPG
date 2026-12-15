// Pixi's hit test, as the board's app loads it: what a press on a plate lands on.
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
import { fakeBoard, token, wall } from '../../../testing/pixi-board';
import { hexCentre } from '../../core/hexes';
import { RenderScheduler } from '../render-scheduler';
import { LIVE_MEASURE_MS } from './measure-layer';
import {
  insideText,
  lineOfFireText,
  MY_TEMPLATE,
  PLACED_TEMPLATE_MS,
  TemplateContext,
  TemplateLayer,
  TemplateShown,
} from './template-layer';

/** An orc in square (1, 1), a PC in square (2, 1), and an NPC far away, in the middle of their squares. */
const TOKENS = [
  token({ id: 'orc', x: 105, y: 105 }),
  token({ id: 'pip', type: 'PC', x: 175, y: 105 }),
  token({ id: 'far', x: 735, y: 735 }),
];

/** A map where tokens go on the squares (Grid placement): an area's squares are tinted, and say who is inside. */
const CONTEXT: TemplateContext = {
  square: { size: 5, unit: 'ft' },
  rules: { diagonals: 'EACH_COUNTS_ONE', coneDegrees: 53 },
  grid: true,
  gm: true,
  tokens: TOKENS,
  walls: [],
};

/** A template layer over the board of the tests, at its natural size from the top left corner, showing map m1. */
function layer(context: Partial<TemplateContext> = {}) {
  const { board } = fakeBoard();
  board.view.setBoard(0, 0, 1400, 1050);
  board.view.applyView(400, 300, 1);
  const scheduler = { request: vi.fn(), animate: vi.fn() };
  let shown: string | null = 'm1';
  const actions = { showMine: vi.fn(), clear: vi.fn() };
  const templates = new TemplateLayer(
    board.view,
    scheduler as unknown as RenderScheduler,
    () => shown,
    () => ({ ...CONTEXT, ...context }),
    actions,
  );
  return { templates, actions, showMap: (mapId: string | null) => (shown = mapId) };
}

/** A circle of 2 squares round the corner (70, 70) on m1, placed by Alice: squares -1 to 2 each way. */
function circle(fields: Partial<TemplateShown> = {}): TemplateShown {
  return {
    mapId: 'm1',
    template: { shape: 'CIRCLE', origin: { x: 70, y: 70 }, toward: { x: 70, y: 70 }, size: 2 },
    ended: true,
    shown: true,
    color: '#3366ff',
    name: 'Alice',
    ...fields,
  };
}

/**
 * A line of fire placed by Alice from an archer in square (0, 1) to a goblin in square (5, 1), past the orc and the PC
 * of {@link TOKENS}: 5 squares.
 */
function lineOfFire(fields: Partial<TemplateShown> = {}): TemplateShown {
  return {
    mapId: 'm1',
    template: {
      shape: 'LINE_OF_FIRE',
      origin: { x: 35, y: 105, size: 1, tokenId: 'archer' },
      toward: { x: 385, y: 105 },
      size: 5,
    },
    ended: true,
    shown: true,
    color: '#3366ff',
    name: 'Alice',
    ...fields,
  };
}

/** The archer and the goblin of {@link lineOfFire}, with the tokens of {@link TOKENS}. */
const SHOOTING = [
  ...TOKENS,
  token({ id: 'archer', type: 'PC', x: 35, y: 105 }),
  token({ id: 'goblin', x: 385, y: 105 }),
];

/** Whether a piece of the layer shows: it and every container it lies in. */
function showing(node: Container): boolean {
  for (let at: Container | null = node; at; at = at.parent) {
    if (!at.visible) {
      return false;
    }
  }
  return true;
}

/** The plates shown, each as its texts shown. */
function plates(templates: TemplateLayer): string[][] {
  return platesOf(templates)
    .filter(showing)
    .map((plate) =>
      plate.children
        .filter((part): part is Text => part instanceof Text && showing(part))
        .map((text) => text.text),
    );
}

function platesOf(templates: TemplateLayer): Container[] {
  return templates.layer.children.filter(
    (child): child is Container =>
      child instanceof Container && child.children.some((part) => part instanceof Text),
  );
}

/** The eye and the × of the first plate. */
function buttonsOf(templates: TemplateLayer): { eye: Container; close: Container } {
  const plate = platesOf(templates)[0];
  return { eye: plate.children.at(-2) as Container, close: plate.children.at(-1) as Container };
}

const press = (button: Container) => {
  const stop = vi.fn();
  button.emit('pointerdown', { stopPropagation: stop } as unknown as FederatedPointerEvent);
  button.emit('pointertap', { stopPropagation: stop } as unknown as FederatedPointerEvent);
  return stop;
};

describe('TemplateLayer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('tints the squares it covers under the tokens, and says what it is and whom it catches', () => {
    const { templates } = layer();
    templates.set('p-alice', circle());

    templates.draw();

    expect(plates(templates)).toEqual([['Circle · 10 ft', '2 squares', '1 PC · 1 NPC', 'Alice']]);
    const fill = templates.fill.children[0] as Graphics;
    expect(showing(fill)).toBe(true);
    // Four squares each way, 70 pixels a square.
    expect(fill.getLocalBounds()).toMatchObject({ x: -70, y: -70, width: 280, height: 280 });
  });

  it('on a hex map tints the hexes it covers, says hexes, and catches who stands in them', () => {
    const centre = hexCentre('HEX_POINTY', { q: 3, r: 3 });
    const goblinAt = hexCentre('HEX_POINTY', { q: 4, r: 3 });
    const { templates } = layer({
      rules: { diagonals: 'EACH_COUNTS_ONE', coneDegrees: 53, shape: 'HEX_POINTY' },
      tokens: [token({ id: 'gob', x: goblinAt.x, y: goblinAt.y })],
    });
    templates.set(
      'p-alice',
      circle({ template: { shape: 'CIRCLE', origin: centre, toward: centre, size: 1 } }),
    );

    templates.draw();

    expect(plates(templates)).toEqual([['Circle · 5 ft', '1 hex', '1 NPC', 'Alice']]);
    const fill = templates.fill.children[0] as Graphics;
    // Seven hexes: three across the middle row, and from the top corners of the row above to the bottom corners of the
    // row below, two rows and a hex's height: five times its corners' distance from its middle.
    const bounds = fill.getLocalBounds();
    expect(bounds.width).toBeCloseTo(3 * 70);
    expect(bounds.height).toBeCloseTo((5 * 70) / Math.sqrt(3));
  });

  it('tints the shape itself where tokens are not put on the squares, and catches those it overlaps', () => {
    // A square of a square and a half from the corner (70, 70): it covers half of its second column and row.
    const square = (context: Partial<TemplateContext>) => {
      const made = layer(context);
      made.templates.set(
        'p-alice',
        circle({
          template: {
            shape: 'SQUARE',
            origin: { x: 70, y: 70 },
            toward: { x: 300, y: 300 },
            size: 1.5,
          },
        }),
      );
      made.templates.draw();
      return made.templates;
    };
    // A goblin put down off the middle of its square: the square is among the area's, but its disc stops short of it.
    const goblin = [token({ id: 'gob', x: 205, y: 105 })];

    const free = square({ grid: false, tokens: goblin });
    const shape = free.fill.children[0] as Graphics;
    expect(shape.getLocalBounds()).toMatchObject({ x: 70, y: 70, width: 105, height: 105 });
    expect(plates(free)[0]).toContain('Nobody inside');

    const grid = square({ tokens: goblin });
    const squares = grid.fill.children[0] as Graphics;
    expect(squares.getLocalBounds()).toMatchObject({ x: 70, y: 70, width: 140, height: 140 });
    expect(plates(grid)[0]).toContain('1 NPC');
  });

  it('marks and counts only the tokens the viewer sees, and never the one it starts from', () => {
    const { templates } = layer({ tokens: [TOKENS[0]] });
    templates.set('p-alice', circle());
    templates.draw();
    expect(plates(templates)[0]).toContain('1 NPC');

    const fromOrc = layer();
    fromOrc.templates.set(
      'p-alice',
      circle({
        template: {
          shape: 'CIRCLE',
          origin: { x: 105, y: 105, size: 1, tokenId: 'orc' },
          toward: { x: 105, y: 105 },
          size: 1,
        },
      }),
    );
    fromOrc.templates.draw();
    expect(plates(fromOrc.templates)[0]).toEqual(['Circle · 5 ft', '1 square', '1 PC', 'Alice']);
  });

  it('says how long a cone is, in squares only without a unit, and when it catches nobody', () => {
    const { templates } = layer({ square: { size: 1, unit: '' } });
    templates.set(
      MY_TEMPLATE,
      circle({
        name: '',
        template: {
          shape: 'CONE',
          origin: { x: 700, y: 315 },
          toward: { x: 1000, y: 315 },
          size: 4,
        },
      }),
    );
    templates.draw();

    expect(plates(templates)).toEqual([['Cone · 4 squares', 'Nobody inside']]);
  });

  it("shows only the map shown's, and none without a context", () => {
    const { templates, showMap } = layer();
    templates.set('p-alice', circle());
    showMap('m2');
    templates.draw();

    expect(plates(templates)).toEqual([]);
    expect(showing(templates.fill.children[0] as Graphics)).toBe(false);
    expect(templates.get('p-alice')).toBeDefined(); // kept, for when that map is shown again
  });

  it("lets go of another's being placed soon without a word, of one placed later, and keeps the viewer's own", () => {
    const { templates } = layer();
    templates.set('p-live', circle({ ended: false }));
    templates.set('p-placed', circle());
    templates.set(MY_TEMPLATE, circle({ name: '' }));

    vi.advanceTimersByTime(LIVE_MEASURE_MS);
    expect(templates.keys()).toEqual(['p-placed', MY_TEMPLATE]);

    // Each word starts its time anew.
    vi.advanceTimersByTime(PLACED_TEMPLATE_MS - LIVE_MEASURE_MS - 1);
    templates.set('p-placed', circle());
    vi.advanceTimersByTime(LIVE_MEASURE_MS);
    expect(templates.get('p-placed')).toBeDefined();
    vi.advanceTimersByTime(PLACED_TEMPLATE_MS);
    expect(templates.keys()).toEqual([MY_TEMPLATE]);
  });

  it("takes the others' away for another map or a turn passed, and all of them for no map", () => {
    const { templates } = layer();
    templates.set('p-alice', circle());
    templates.set(MY_TEMPLATE, circle({ name: '' }));

    templates.dropOthers();
    expect(templates.keys()).toEqual([MY_TEMPLATE]);
    templates.dropAll();
    expect(templates.keys()).toEqual([]);
    expect(templates.fill.children).toHaveLength(0);
    expect(templates.remove('p-alice')).toBe(false);
  });

  describe('the plate', () => {
    /**
     * What Pixi gives a press at a point, as on the board: under a stage that takes the pointer, where every shape
     * drawn catches it unless it is left out of the hit test.
     */
    function hitAt(templates: TemplateLayer, x: number, y: number, below = new Container()) {
      const stage = new Container();
      stage.eventMode = 'static';
      stage.hitArea = new Rectangle(0, 0, 1400, 1050);
      stage.addChild(below, templates.layer);
      // Where everything is on the screen, as drawing the board works it out: the hit test goes by it.
      stage.enableRenderGroup();
      updateRenderGroupTransforms(stage.renderGroup!, true);
      return new EventBoundary(stage).hitTest(x, y);
    }

    it('takes a press anywhere on it, on its words too, and lets one on the outline go to what is under it', () => {
      const { templates } = layer();
      templates.set('p-alice', circle());
      templates.draw();
      const plate = platesOf(templates)[0];
      const background = plate.children[0];
      const words = plate.children.filter(
        (part): part is Text => part instanceof Text && part.visible,
      );
      expect(words.length).toBeGreaterThan(1);
      for (const text of words) {
        const at = text.getBounds();
        expect(at.width).toBeGreaterThan(0);
        expect(
          hitAt(templates, (at.minX + at.maxX) / 2, (at.minY + at.maxY) / 2),
          `on “${text.text}”`,
        ).toBe(background);
      }
      // On the circle's edge (2 squares round (70, 70), the view at the top left), and on the ring round the orc
      // inside: for the token under it.
      const orc = new Graphics().rect(0, 0, 400, 400).fill(0);
      orc.eventMode = 'static';
      expect(hitAt(templates, 70 + 140, 70, orc), 'on the edge').toBe(orc);
      expect(hitAt(templates, 105 + 33, 105, orc), 'on the ring').toBe(orc);
    });

    it("has an × on the viewer's own once placed, which takes it away, and a GM's eye to show it", () => {
      const { templates, actions } = layer();
      templates.set(MY_TEMPLATE, circle({ name: '', shown: false, ended: false }));
      templates.draw();
      const { eye, close } = buttonsOf(templates);
      expect(showing(close)).toBe(false); // being placed: nothing to press yet
      expect(eye.eventMode).toBe('none');

      templates.set(MY_TEMPLATE, circle({ name: '', shown: false }));
      templates.draw();
      expect(showing(close)).toBe(true);
      expect(templates.plateUnder(close)).toBe('button');
      expect(templates.plateUnder(eye)).toBe('button');
      // The rest of it takes the pointer too, as a popover does: a press there starts nothing under it.
      const background = close.parent!.children[0];
      expect(templates.plateUnder(background)).toBe('plate');
      const stop = vi.fn();
      background.emit('pointerdown', { stopPropagation: stop } as unknown as FederatedPointerEvent);
      expect(stop).toHaveBeenCalledOnce();
      expect(templates.plateUnder(templates.layer)).toBeNull();
      expect(press(close)).toHaveBeenCalledTimes(2);
      expect(actions.clear).toHaveBeenCalledExactlyOnceWith(MY_TEMPLATE);
      press(eye);
      expect(actions.showMine).toHaveBeenCalledTimes(1);
    });

    it("has an × on another's for a GM, and on none for a player", () => {
      const gm = layer();
      gm.templates.set('p-bo', circle());
      gm.templates.draw();
      press(buttonsOf(gm.templates).close);
      expect(gm.actions.clear).toHaveBeenCalledExactlyOnceWith('p-bo');

      const player = layer({ gm: false });
      player.templates.set('p-bo', circle());
      player.templates.draw();
      expect(showing(buttonsOf(player.templates).close)).toBe(false);
      expect(showing(buttonsOf(player.templates).eye)).toBe(false);
    });
  });
});

describe('a line of fire', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('names its target, counts those in the way, and the walls it crosses that the viewer knows', () => {
    const { templates } = layer({
      tokens: SHOOTING,
      walls: [
        wall({ id: 'w', x1: 245, y1: 70, x2: 245, y2: 140 }),
        wall({ id: 'shut', kind: 'DOOR', x1: 315, y1: 70, x2: 315, y2: 140 }),
        wall({ id: 'open', kind: 'DOOR', doorOpen: true, x1: 280, y1: 70, x2: 280, y2: 140 }),
        wall({ id: 'aside', x1: 0, y1: 300, x2: 700, y2: 300 }),
      ],
    });
    templates.set('p-alice', lineOfFire());

    templates.draw();

    expect(plates(templates)).toEqual([
      [
        'Line of fire · 25 ft',
        '5 squares',
        'goblin · 1 PC · 1 NPC in the way · crosses 2 walls',
        'Alice',
      ],
    ]);
    // A thin line tints nothing.
    expect((templates.fill.children[0] as Graphics).getLocalBounds().width).toBe(0);
  });

  it('tints nothing where the viewer’s last template did', () => {
    const { templates } = layer({ tokens: SHOOTING });
    templates.set(MY_TEMPLATE, circle());
    templates.draw();
    const fill = templates.fill.children[0] as Graphics;
    expect(fill.getLocalBounds().width).toBeGreaterThan(0);

    templates.set(MY_TEMPLATE, lineOfFire());
    templates.draw();

    expect(fill.getLocalBounds().width).toBe(0);
  });

  it('tells a game master which of those in the way the players do not see', () => {
    const hidden = SHOOTING.map((t) => (t.id === 'orc' ? { ...t, revealed: false } : t));
    for (const gm of [true, false]) {
      const { templates } = layer({ tokens: hidden, gm });
      templates.set('p-alice', lineOfFire());
      templates.draw();
      expect(plates(templates)[0][2]).toBe(
        gm ? 'goblin · 1 PC · 1 NPC in the way (1 hidden)' : 'goblin · 1 PC · 1 NPC in the way',
      );
    }
  });

  it('calls a line area by its whole name on its plate, beside the line of fire', () => {
    const { templates } = layer();
    templates.set(
      'p-alice',
      circle({
        template: { shape: 'LINE', origin: { x: 70, y: 70 }, toward: { x: 700, y: 70 }, size: 3 },
      }),
    );
    templates.draw();
    expect(plates(templates)[0][0]).toBe('Line area · 15 ft');
  });
});

describe('lineOfFireText', () => {
  const pc = { type: 'PC' as const, label: 'Pip', revealed: true };
  const npc = { type: 'NPC' as const, label: 'Orc', revealed: true };

  it('names the target and counts the rest, never saying that nothing is in the way', () => {
    expect(lineOfFireText({ target: null, inTheWay: [] }, 0, false)).toBe(
      'No PCs or NPCs in the way',
    );
    expect(lineOfFireText({ target: npc, inTheWay: [] }, 1, false)).toBe(
      'Orc · no PCs or NPCs in the way · crosses a wall',
    );
    expect(lineOfFireText({ target: null, inTheWay: [pc, pc, npc] }, 3, false)).toBe(
      '2 PCs · 1 NPC in the way · crosses 3 walls',
    );
  });

  it('marks for a game master a target the players do not see', () => {
    const lurker = { ...npc, revealed: false };
    expect(lineOfFireText({ target: lurker, inTheWay: [] }, 0, true)).toBe(
      'Orc (hidden) · no PCs or NPCs in the way',
    );
    expect(lineOfFireText({ target: lurker, inTheWay: [] }, 0, false)).toBe(
      'Orc · no PCs or NPCs in the way',
    );
  });
});

describe('insideText', () => {
  it('counts the PCs and the NPCs apart', () => {
    expect(insideText([])).toBe('Nobody inside');
    expect(insideText([{ type: 'PC' }])).toBe('1 PC');
    expect(insideText([{ type: 'NPC' }, { type: 'NPC' }])).toBe('2 NPCs');
    expect(insideText([{ type: 'PC' }, { type: 'PC' }, { type: 'NPC' }])).toBe('2 PCs · 1 NPC');
  });
});
