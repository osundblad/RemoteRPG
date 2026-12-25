import { Container, Point, Sprite, Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, press, renderState, token } from '../../../testing/pixi-board';
import { Fog, KnownWall, Token, Wall } from '../../core/models';
import { hexAt, hexCenter, nearestHexCorner } from '../../core/hexes';
import type { BoardPoint } from '../distances';
import { FogMask } from '../fog-mask';
import { firstWallHit } from '../wall-stop';
import type { RenderState } from './board-api';
import type { Viewer } from './board-context';
import { MAX_WAYPOINTS, TokenEvents, TokenLayer } from './token-layer';
import { hideExpectedErrors, JSDOM_PICTURE_ERRORS } from '../../../testing/expected-errors';

/** A token layer on a board where the screen shows the board at its natural size from its top left corner. */
function layer(viewer: Partial<Viewer> = {}) {
  const made = fakeBoard(viewer);
  const events: TokenEvents = { pointerDown: vi.fn(), pointerOver: vi.fn(), lost: vi.fn() };
  return { ...made, events, tokens: new TokenLayer(made.board, events) };
}

/** The ids of the tokens as they are drawn, bottom first: the other tokens, then the selected and dragged ones. */
function drawn(tokens: TokenLayer): string[] {
  return [...tokens.layer.children, ...tokens.front.children]
    .map((c) => [...tokens.views].find(([, v]) => v.container === c)?.[0])
    .filter((id): id is string => !!id);
}

/** Pretends the clock is at {@code ms}, for the pause between the positions a drag sends. */
function clockAt(ms: number) {
  vi.spyOn(performance, 'now').mockReturnValue(ms);
}

const orc = token({ id: 'orc', label: 'Orc', x: 140, y: 210 });
const alice = token({
  id: 'alice',
  type: 'PC',
  label: 'Alice',
  ownerParticipantId: 'p1',
  x: 70,
  y: 70,
});

// jsdom loads no pictures: the board logs that it could not, as it should, which is kept out of the output.
hideExpectedErrors(JSDOM_PICTURE_ERRORS);

describe('TokenLayer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows each token where it is, with its name, and lets go of the ones that are gone', () => {
    const { tokens, callbacks } = layer({ selectedId: 'orc' });

    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    expect([...tokens.views.keys()]).toEqual(['orc', 'alice']);
    expect(tokens.views.get('orc')!.container.position).toMatchObject({ x: 140, y: 210 });
    expect(tokens.views.get('alice')!.name.text).toBe('Alice');
    expect(drawn(tokens)).toEqual(['alice', 'orc']); // the selected one on top

    tokens.sync(renderState({ tokens: [alice] }), null, null);
    expect([...tokens.views.keys()]).toEqual(['alice']);
    expect(drawn(tokens)).toEqual(['alice']);
    expect(tokens.front.children).toHaveLength(0);
    expect(callbacks.selectToken).toHaveBeenCalledWith(null); // the selected one went
  });

  it('draws a token anew when it looks different, and only moves it when it just moved', () => {
    const { tokens } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const drawn = tokens.views.get('orc')!.container;

    tokens.sync(renderState({ tokens: [{ ...orc, x: 280 }] }), null, null);
    expect(tokens.views.get('orc')!.container).toBe(drawn);
    expect(drawn.x).toBe(280);

    tokens.sync(renderState({ tokens: [{ ...orc, color: '#0000ff' }] }), null, null);
    expect(tokens.views.get('orc')!.container).not.toBe(drawn);
    expect(drawn.destroyed).toBe(true);
  });

  it('shows the GM which NPCs the players cannot see, dimmed', () => {
    const { tokens } = layer();
    const hidden = token({ id: 'hidden', revealed: false });
    const inTheDark = token({ id: 'dark', x: 700, y: 700 });
    const fog = { isVisibleAt: (x: number) => x < 500 } as unknown as FogMask;

    tokens.sync(renderState({ tokens: [orc, hidden, inTheDark, alice] }), fog, null);

    const alpha = (id: string) => tokens.views.get(id)!.container.alpha;
    expect(alpha('orc')).toBe(1);
    expect(alpha('hidden')).toBe(0.45);
    expect(alpha('dark')).toBe(0.45);
    expect(alpha('alice')).toBe(1); // PCs are always known
  });

  it('shows the whole of a picture inside the rim, so that a border drawn in the picture shows', async () => {
    const { tokens } = layer();
    const width = Texture.WHITE.width; // what the board's stand-in loads

    tokens.sync(
      renderState({
        tokens: [
          { ...orc, imageId: 'i1' },
          { ...alice, imageId: 'i1', size: 2 },
        ],
      }),
      null,
      null,
    );
    await vi.waitFor(() => expect(spriteOf('alice')).toBeDefined());

    function spriteOf(id: string): Sprite | undefined {
      const face = tokens.views.get(id)!.face as Container;
      return face.children.find((c): c is Sprite => c instanceof Sprite);
    }
    // As wide as the circle it shows in: the disc less the 2 pixels under the rim, on every side.
    expect(spriteOf('orc')!.scale.x * width).toBeCloseTo(2 * (28 - 2));
    expect(spriteOf('alice')!.scale.x * width).toBeCloseTo(2 * (56 - 2));
    expect((spriteOf('orc')!.mask as Container).getLocalBounds().width).toBeCloseTo(2 * (28 - 2));
  });

  describe('sizes', () => {
    const troll = token({ id: 'troll', label: 'Troll', x: 560, y: 210, size: 3 });

    it('draw a token as wide as its size, its name, rings, notch and grip with it, anew when it changes', () => {
      const { tokens } = layer();
      tokens.sync(renderState({ tokens: [orc] }), null, null);
      const small = tokens.views.get('orc')!;
      expect(small.radius).toBe(28);
      expect(small.name.y).toBe(210 + 28 + 4);

      tokens.sync(renderState({ tokens: [{ ...orc, size: 3 }] }), null, null);
      const big = tokens.views.get('orc')!;
      expect(big).not.toBe(small);
      expect(small.container.destroyed).toBe(true);
      expect(big.radius).toBe(84);
      expect(big.name.y).toBe(210 + 84 + 4);
      expect(big.container.hitArea!.contains(80, 0)).toBe(true);
      expect(big.container.hitArea!.contains(90, 0)).toBe(false);
      expect(tokens.turnable('orc')!.top).toBe(-(84 + 9));

      tokens.sync(renderState({ tokens: [{ ...orc, size: 0.5 }] }), null, null);
      expect(tokens.views.get('orc')!.radius).toBe(14);
      expect(tokens.views.get('orc')!.container.hitArea!.contains(20, 0)).toBe(false);
    });

    it('keep the badges their size, along a big rim, and just off a ½ token', () => {
      const { tokens } = layer();
      const stunned = { stateId: 'stunned', turnsLeft: null };
      const campaignStates = [
        { id: 'stunned', name: 'Stunned', icon: 'stunned', hasDuration: false, mayAct: true },
      ];
      const states = renderState({
        tokens: [
          { ...troll, states: [stunned] },
          { ...orc, size: 0.5, states: [stunned] },
        ],
        statesEnabled: true,
        campaignStates,
      });

      tokens.sync(states, null, null);

      const distance = (id: string) => {
        const [spot] = tokens.views.get(id)!.badgeSpots;
        return Math.hypot(spot.x, spot.y);
      };
      expect(distance('troll')).toBeCloseTo(86);
      expect(distance('orc')).toBeCloseTo(23);
    });

    it('show the GM a big NPC undimmed while the middle of any of its squares is in view', () => {
      const { tokens } = layer();
      const fog = { isVisibleAt: (x: number) => x < 500 } as unknown as FogMask;

      // The troll's squares' middles are 490, 560 and 630 across; at one square, only 560.
      tokens.sync(renderState({ tokens: [troll, { ...troll, id: 'small', size: 1 }] }), fog, null);

      expect(tokens.views.get('troll')!.container.alpha).toBe(1);
      expect(tokens.views.get('small')!.container.alpha).toBe(0.45);
    });

    it('tell the board how big the token under the pointer is, for its card', () => {
      const { tokens, callbacks } = layer();
      tokens.sync(renderState({ tokens: [troll] }), null, null);

      tokens.hover('troll');

      expect(callbacks.hoverToken).toHaveBeenLastCalledWith('troll', 560, 210, 84, null);
    });

    it('land a big token on the grid on a corner, its squares tinted under the ring', () => {
      const { tokens, callbacks } = layer({ tokenSnap: 'GRID' });
      const ogre = token({ id: 'ogre', x: 140, y: 140, size: 2 });
      tokens.sync(renderState({ tokens: [ogre, orc] }), null, null);

      tokens.startDrag('ogre', tokens.views.get('ogre')!.container, press(140, 140));
      tokens.dragTo(new Point(200, 230), false);
      expect(tokens.landing.position).toMatchObject({ x: 210, y: 210 });
      expect(tokens.landing.getLocalBounds().width).toBeGreaterThan(2 * 70 - 3);
      // Its drag's distance knows its size, to outline where it started.
      expect(tokens.moves(new Map(), 'OWN')).toEqual([
        {
          from: { x: 140, y: 140 },
          via: [],
          bends: [],
          at: { x: 200, y: 230 },
          lands: { x: 210, y: 210 },
          size: 2,
        },
      ]);
      tokens.endDrag();
      expect(callbacks.moveToken).toHaveBeenLastCalledWith('ogre', 210, 210, 0, true, 'm1');

      // A token of one square: the ring alone.
      tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210));
      tokens.dragTo(new Point(150, 228), false);
      expect(tokens.landing.position).toMatchObject({ x: 175, y: 245 });
      expect(tokens.landing.getLocalBounds().width).toBeLessThan(70);
    });
  });

  describe("on a map whose walls stop the players' tokens", () => {
    const hero = token({ id: 'hero', x: 105, y: 105 });
    const wall: Wall = {
      id: 'w',
      x1: 210,
      y1: 0,
      x2: 210,
      y2: 700,
      kind: 'WALL',
      doorOpen: false,
      revealed: false,
      color: null,
    };
    const walled = (viewer: Partial<Viewer>, walls: Wall[] = [wall]) => {
      const state = renderState({ tokens: [hero], walls: [...walls], wallsStopTokens: true });
      const made = fakeBoard({ tokenSnap: 'GRID', isGm: false, ...viewer }, state);
      const events: TokenEvents = { pointerDown: vi.fn(), pointerOver: vi.fn(), lost: vi.fn() };
      const tokens = new TokenLayer(made.board, events);
      tokens.sync(state, null, null);
      return { ...made, tokens };
    };

    it('keeps the token dragged across a wall before it, sending only where it stops, and says where the wall is', () => {
      const { tokens, callbacks } = walled({ wallsStop: true });
      tokens.startDrag('hero', tokens.views.get('hero')!.container, press(105, 105));

      tokens.dragTo(new Point(385, 105), false);

      expect(tokens.views.get('hero')!.container.position).toMatchObject({ x: 175, y: 105 });
      expect(tokens.landing.position).toMatchObject({ x: 175, y: 105 });
      expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 175, 105, 0, false, 'm1');
      expect(tokens.blocked()).toEqual({
        stop: { x: 175, y: 105 },
        wall: { x: 210, y: 105 },
        pointer: { x: 385, y: 105 },
        size: 1,
      });
      expect(tokens.moves(new Map(), 'OWN')[0]).toMatchObject({
        at: { x: 175, y: 105 },
        lands: { x: 175, y: 105 },
      });

      tokens.endDrag();
      expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 175, 105, 0, true, 'm1');
      expect(tokens.blocked()).toBeNull();
    });

    it('lets the token follow the pointer again once no wall is in the way', () => {
      const { tokens } = walled({ wallsStop: true });
      tokens.startDrag('hero', tokens.views.get('hero')!.container, press(105, 105));
      tokens.dragTo(new Point(385, 105), false);

      tokens.dragTo(new Point(150, 300), false);

      expect(tokens.blocked()).toBeNull();
      expect(tokens.views.get('hero')!.container.position).toMatchObject({ x: 150, y: 300 });
    });

    it('stops a token where tokens land anywhere its radius short of the wall', () => {
      const { tokens, callbacks } = walled({ wallsStop: true, tokenSnap: 'FREE' });
      tokens.startDrag('hero', tokens.views.get('hero')!.container, press(105, 105));
      tokens.dragTo(new Point(385, 105), false);
      tokens.endDrag();

      expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 175, 105, 0, true, 'm1');
    });

    it('lets the GM and an open door through', () => {
      const gm = walled({ isGm: true });
      gm.tokens.startDrag('hero', gm.tokens.views.get('hero')!.container, press(105, 105));
      gm.tokens.dragTo(new Point(385, 105), false);
      expect(gm.tokens.blocked()).toBeNull();

      const door = walled({ wallsStop: true }, [
        { ...wall, kind: 'DOOR', doorOpen: true },
      ] as never);
      door.tokens.startDrag('hero', door.tokens.views.get('hero')!.container, press(105, 105));
      door.tokens.dragTo(new Point(385, 105), false);
      door.tokens.endDrag();
      expect(door.callbacks.moveToken).toHaveBeenLastCalledWith('hero', 385, 105, 0, true, 'm1');
    });

    it('puts the token back where it started with Esc, telling the others who were shown the way', () => {
      const { tokens, callbacks } = walled({ wallsStop: true });
      expect(tokens.cancelDragBack()).toBe(false);
      tokens.startDrag('hero', tokens.views.get('hero')!.container, press(105, 105));
      tokens.dragTo(new Point(150, 300), false);

      expect(tokens.cancelDragBack()).toBe(true);

      expect(tokens.views.get('hero')!.container.position).toMatchObject({ x: 105, y: 105 });
      expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 105, 105, 0, true, 'm1');
      tokens.endDrag(); // the release that follows does nothing more
      expect(callbacks.moveToken).toHaveBeenCalledTimes(2);
    });

    describe('going round walls', () => {
      /** A wall from the top of the board down to y = 280, the bottom of the fourth row. */
      const short: Wall = { ...wall, y2: 280 };
      const routed = (walls: Wall[] = [short], viewer: Partial<Viewer> = {}) =>
        walled({ wallsStop: true, wallsRoute: true, ...viewer }, walls);
      const drag = (tokens: TokenLayer) =>
        tokens.startDrag('hero', tokens.views.get('hero')!.container, press(105, 105));
      const line = (tokens: TokenLayer) => tokens.moves(new Map(), 'OWN')[0];
      /** Every leg of the way from where the hero started by {@code via} to {@code end} meets none of the walls. */
      const expectClear = (via: readonly BoardPoint[], end: BoardPoint, walls: Wall[]) => {
        const points = [{ x: 105, y: 105 }, ...via, end];
        for (let i = 1; i < points.length; i++) {
          expect(firstWallHit(points[i - 1], points[i], walls), `leg ${i}`).toBe(-1);
        }
      };

      it('takes the token round the end of a wall it knows of, the bends sent as waypoints with the drop', () => {
        const { tokens, callbacks } = routed();
        drag(tokens);

        tokens.dragTo(new Point(385, 105), false);

        expect(tokens.blocked()).toBeNull();
        expect(tokens.landing.position).toMatchObject({ x: 385, y: 105 });
        const { via, bends } = line(tokens);
        expect(via!.length).toBeGreaterThan(0);
        expect(bends).toEqual(via!.map((_, i) => i));
        expectClear(via!, { x: 385, y: 105 }, [short]);
        tokens.endDrag();
        expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 385, 105, 0, true, 'm1', via);
      });

      it('goes by half squares where tokens land anywhere, to where it is let go', () => {
        const { tokens, callbacks } = routed([short], { tokenSnap: 'FREE' });
        drag(tokens);
        tokens.dragTo(new Point(391, 98), false);
        tokens.endDrag();

        const [, x, y, , , , way] = callbacks.moveToken.mock.lastCall!;
        expect([x, y]).toEqual([391, 98]);
        expect((way as BoardPoint[]).length).toBeGreaterThan(0);
        for (const p of way as BoardPoint[]) {
          expect(p.x % 35).toBe(0);
          expect(p.y % 35).toBe(0);
        }
        expectClear(way as BoardPoint[], { x: 391, y: 98 }, [short]);
      });

      it('stops at a closed door instead, so it can be opened', () => {
        const { tokens } = routed([
          { ...short, kind: 'DOOR' },
          { ...wall, y1: 280 },
        ]);
        drag(tokens);
        tokens.dragTo(new Point(385, 105), false);

        expect(tokens.blocked()?.stop).toEqual({ x: 175, y: 105 });
        expect(line(tokens).via).toEqual([]);
      });

      it('finds the ways of a drag among the same walls while they stay, so their grid is made once', () => {
        const open: Wall = { ...wall, id: 'open', kind: 'DOOR', doorOpen: true };
        const { tokens, board } = routed([short, open]);
        drag(tokens);
        tokens.dragTo(new Point(385, 105), false);
        const picked = tokens['wallsStopping']();
        expect(picked).toEqual([short]);

        tokens.dragTo(new Point(385, 175), false);
        expect(line(tokens).via!.length).toBeGreaterThan(0);
        expect(tokens['wallsStopping']()).toBe(picked);

        // The walls change (the state gives a new array): picked again.
        const state = board.state()!;
        board.state = () => ({ ...state, walls: [...state.walls] });
        expect(tokens['wallsStopping']()).not.toBe(picked);
        expect(tokens['wallsStopping']()).toEqual([short]);
      });

      it('goes straight on where the GM leaves the option off, or for the GM', () => {
        const off = walled({ wallsStop: true, wallsRoute: false }, [short]);
        drag(off.tokens);
        off.tokens.dragTo(new Point(385, 105), false);
        expect(off.tokens.blocked()?.stop).toEqual({ x: 175, y: 105 });

        const gm = walled({ isGm: true }, [short]);
        drag(gm.tokens);
        gm.tokens.dragTo(new Point(385, 105), false);
        expect(gm.tokens.blocked()).toBeNull();
        expect(line(gm.tokens).via).toEqual([]);
      });

      it('goes as near as it can get to a spot shut in, showing where it stops', () => {
        const room: Wall[] = [
          { ...wall, id: 'a', x1: 280, y1: 280, x2: 420, y2: 280 },
          { ...wall, id: 'b', x1: 420, y1: 280, x2: 420, y2: 420 },
          { ...wall, id: 'c', x1: 420, y1: 420, x2: 280, y2: 420 },
          { ...wall, id: 'd', x1: 280, y1: 420, x2: 280, y2: 280 },
        ];
        const { tokens } = routed(room);
        drag(tokens);
        tokens.dragTo(new Point(350, 350), false);

        const blocked = tokens.blocked()!;
        expect(blocked.stop).not.toEqual({ x: 350, y: 350 });
        expect(tokens.landing.position).toMatchObject(blocked.stop);
        expectClear(line(tokens).via!, blocked.stop, room);
      });

      it('makes the way so far a waypoint with Space, which Backspace takes back whole', () => {
        const { tokens } = routed();
        drag(tokens);
        tokens.dragTo(new Point(385, 105), false);
        const bends = line(tokens).via!;

        tokens.addWaypoint();

        expect(line(tokens).via).toEqual([...bends, { x: 385, y: 105 }]);
        expect(line(tokens).bends).toEqual(bends.map((_, i) => i));
        tokens.dragTo(new Point(455, 105), false);
        expect(line(tokens).via).toEqual([...bends, { x: 385, y: 105 }]); // the new leg goes straight

        expect(tokens.removeWaypoint()).toBe(true);
        tokens.dragTo(new Point(105, 175), false);
        expect(line(tokens).via).toEqual([]);
        expect(line(tokens).bends).toEqual([]);
        expect(tokens.removeWaypoint()).toBe(false);
      });
    });

    describe('for the GM', () => {
      const short: Wall = { ...wall, y2: 280 };
      const pc = { ...hero, type: 'PC' as const, visionRadius: 6 };
      const fogKnowing = (...knownWalls: KnownWall[]) => ({ knownWalls }) as unknown as Fog;
      const gmBoard = (
        viewer: Partial<Viewer>,
        walls: Wall[] = [short],
        fields: Partial<RenderState> = {},
      ) => {
        const state = renderState({ tokens: [pc], walls, exploresWays: true, ...fields });
        const made = fakeBoard({ tokenSnap: 'GRID', isGm: true, ...viewer }, state);
        const tokens = new TokenLayer(made.board, {
          pointerDown: vi.fn(),
          pointerOver: vi.fn(),
          lost: vi.fn(),
        });
        tokens.sync(state, null, null);
        tokens.startDrag('hero', tokens.views.get('hero')!.container, press(105, 105));
        return { ...made, tokens };
      };
      const line = (tokens: TokenLayer) => tokens.moves(new Map(), 'NONE')[0];

      it('goes round walls when the GM has them stop their drags, telling the server so with the drop', () => {
        const { tokens, callbacks } = gmBoard({ wallsStopMyDrags: true });
        tokens.dragTo(new Point(385, 105), false);
        expect(callbacks.moveToken.mock.lastCall!).toHaveLength(7); // a step says nothing of walls

        const { via } = line(tokens);
        expect(via!.length).toBeGreaterThan(0);
        tokens.endDrag();
        expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 385, 105, 0, true, 'm1', via, {
          wallsStop: true,
        });
      });

      it('stops at a closed door, saying that Shift gets through', () => {
        const { tokens, callbacks } = gmBoard({ wallsStopMyDrags: true }, [
          { ...wall, kind: 'DOOR' },
        ]);
        tokens.dragTo(new Point(385, 105), false);
        expect(tokens.blocked()).toMatchObject({ stop: { x: 175, y: 105 }, passWithShift: true });

        tokens.endDrag();
        expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 175, 105, 0, true, 'm1', [], {
          wallsStop: true,
        });
      });

      it('does the opposite of the choice while Shift is held, also with the pointer still', () => {
        const passing = gmBoard({ wallsStopMyDrags: true }, [{ ...wall, kind: 'DOOR' }]);
        passing.tokens.dragTo(new Point(385, 105), false);
        passing.board.viewer.shiftHeld = true;
        passing.tokens.modifiersChanged();
        expect(passing.tokens.blocked()).toBeNull();
        passing.tokens.endDrag();
        expect(passing.callbacks.moveToken).toHaveBeenLastCalledWith(
          'hero',
          385,
          105,
          0,
          true,
          'm1',
        );

        const stopping = gmBoard({ shiftHeld: true }, [{ ...wall, kind: 'DOOR' }]);
        stopping.tokens.dragTo(new Point(385, 105), false);
        expect(stopping.tokens.blocked()?.stop).toEqual({ x: 175, y: 105 });
        expect(stopping.tokens.blocked()).not.toHaveProperty('passWithShift');
        // Shift let go of, told by the pointer alone.
        stopping.board.viewer.shiftHeld = false;
        stopping.tokens.dragTo(new Point(385, 105), false);
        expect(stopping.tokens.blocked()).toBeNull();
      });

      it('takes a PC round the walls the players know of, and stops it at any other', () => {
        // The players know nothing of the wall: straight on, until it stops there.
        const unknown = gmBoard({ wallsStopMyDrags: true }, [short], { fog: fogKnowing() });
        unknown.tokens.dragTo(new Point(385, 105), false);
        expect(unknown.tokens.blocked()?.stop).toEqual({ x: 175, y: 105 });
        expect(line(unknown.tokens).via).toEqual([]);

        const known = gmBoard({ wallsStopMyDrags: true }, [short], {
          fog: fogKnowing({ id: 'w', from: 0, to: 1 }),
        });
        known.tokens.dragTo(new Point(385, 105), false);
        expect(known.tokens.blocked()).toBeNull();
        expect(line(known.tokens).via!.length).toBeGreaterThan(0);
      });

      it('goes round the seen part of a wall, and stops at the rest of it', () => {
        const { tokens } = gmBoard({ wallsStopMyDrags: true }, [wall], {
          fog: fogKnowing({ id: 'w', from: 0, to: 0.4 }), // down to y = 280
        });
        tokens.dragTo(new Point(385, 105), false);

        const blocked = tokens.blocked()!;
        expect(blocked.wall.y).toBeGreaterThan(280);
        expect(blocked.stop.x).toBeLessThan(210);
        expect(line(tokens).via!.every((p) => p.x < 210)).toBe(true);
      });

      it('takes an NPC round every wall, whatever the players know of', () => {
        const { tokens } = gmBoard({ wallsStopMyDrags: true }, [short], {
          tokens: [{ ...pc, type: 'NPC' }],
          fog: fogKnowing(),
        });
        tokens.dragTo(new Point(385, 105), false);
        expect(tokens.blocked()).toBeNull();
        expect(tokens.moves(new Map(), 'OWN')[0].via!.length).toBeGreaterThan(0);
      });

      it('shows whether the way of a PC will be explored: a line, dashed when it goes through a wall', () => {
        const { tokens } = gmBoard({});
        tokens.dragTo(new Point(105, 385), false);
        expect(line(tokens)).toMatchObject({ lineOnly: true });
        expect(line(tokens).dashed).toBeUndefined();

        tokens.dragTo(new Point(385, 105), false);
        expect(line(tokens)).toMatchObject({ lineOnly: true, dashed: true });
        const own = tokens.moves(new Map(), 'OWN')[0];
        expect(own.dashed).toBe(true);
        expect(own.lineOnly).toBeUndefined();
      });

      it('places a PC dragged out of the area for new PCs: no line, and the drop says so', () => {
        const pcArea = { x: 70, y: 70, width: 140, height: 70 };
        const { tokens, callbacks } = gmBoard({}, [], { pcArea });
        tokens.dragTo(new Point(385, 105), false);
        expect(line(tokens)).toBeUndefined();
        tokens.endDrag();
        const drop = ['hero', 385, 105, 0, true, 'm1'] as const;
        expect(callbacks.moveToken).toHaveBeenLastCalledWith(...drop, [], { placed: true });

        // One that starts beside the area walks, and an NPC's drag has no way to explore.
        const walks = gmBoard({}, [], { pcArea: { ...pcArea, x: 140 } });
        walks.tokens.dragTo(new Point(385, 105), false);
        expect(line(walks.tokens)).toMatchObject({ lineOnly: true });
        walks.tokens.endDrag();
        expect(walks.callbacks.moveToken).toHaveBeenLastCalledWith(...drop);

        const npc = gmBoard({}, [], { pcArea, tokens: [{ ...pc, type: 'NPC' }] });
        npc.tokens.dragTo(new Point(385, 105), false);
        npc.tokens.endDrag();
        expect(npc.callbacks.moveToken).toHaveBeenLastCalledWith(...drop);
      });

      it.each<[string, Partial<Viewer>, Partial<RenderState>]>([
        ['where ways are not explored', {}, { exploresWays: false }],
        ['for a blind PC', {}, { tokens: [{ ...pc, visionRadius: 0 }] }],
        ['for an NPC', {}, { tokens: [{ ...pc, type: 'NPC' }] }],
        ['for a player', { isGm: false }, {}],
      ])('shows no such line %s', (_, viewer, fields) => {
        const { tokens } = gmBoard(viewer, [short], fields);
        tokens.dragTo(new Point(105, 385), false);
        expect(line(tokens)).toBeUndefined();
      });
    });

    describe('waypoints', () => {
      /** A wall from the top of the board down to y = 280, the bottom of the fourth row. */
      const short: Wall = { ...wall, y2: 280 };
      const drag = (tokens: TokenLayer) =>
        tokens.startDrag('hero', tokens.views.get('hero')!.container, press(105, 105));
      const via = (tokens: TokenLayer) => tokens.moves(new Map(), 'OWN')[0].via;

      it('take the token round the end of a wall, each leg from the waypoint before, all sent with the drop', () => {
        const { tokens, callbacks } = walled({ wallsStop: true }, [short]);
        drag(tokens);
        tokens.dragTo(new Point(385, 105), false);
        expect(tokens.blocked()?.stop).toEqual({ x: 175, y: 105 }); // straight on, the wall stops it

        tokens.dragTo(new Point(100, 390), false);
        expect(tokens.addWaypoint()).toBe(true);
        tokens.dragTo(new Point(390, 390), false);
        expect(tokens.addWaypoint()).toBe(true);
        tokens.dragTo(new Point(385, 105), false);

        expect(tokens.blocked()).toBeNull();
        expect(via(tokens)).toEqual([
          { x: 105, y: 385 },
          { x: 385, y: 385 },
        ]);
        tokens.endDrag();
        expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 385, 105, 0, true, 'm1', [
          { x: 105, y: 385 },
          { x: 385, y: 385 },
        ]);
      });

      it('go with the steps sent while the drag is under way', () => {
        vi.spyOn(performance, 'now').mockReturnValue(1000);
        const { tokens, callbacks } = walled({ wallsStop: true });
        drag(tokens);
        tokens.dragTo(new Point(105, 300), false);
        vi.spyOn(performance, 'now').mockReturnValue(2000);

        tokens.addWaypoint();

        expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 105, 300, 0, false, 'm1', [
          { x: 105, y: 315 },
        ]);
      });

      it('set where a wall stops the token, the spot it would land on', () => {
        const { tokens } = walled({ wallsStop: true });
        drag(tokens);
        tokens.dragTo(new Point(385, 105), false);

        tokens.addWaypoint();

        expect(via(tokens)).toEqual([{ x: 175, y: 105 }]);
      });

      it('are taken back one by one, the leg under way starting from the one before again', () => {
        const { tokens, callbacks } = walled({ wallsStop: true }, [short]);
        expect(tokens.removeWaypoint()).toBe(false); // no drag
        drag(tokens);
        expect(tokens.removeWaypoint()).toBe(false); // none to take back
        tokens.dragTo(new Point(100, 390), false);
        tokens.addWaypoint();
        tokens.dragTo(new Point(390, 390), false);
        tokens.addWaypoint();
        // From (105, 385) the way to (385, 315) passes under the wall's end; from where the token started it does not.
        tokens.dragTo(new Point(385, 315), false);

        expect(tokens.removeWaypoint()).toBe(true);
        expect(via(tokens)).toEqual([{ x: 105, y: 385 }]);
        expect(tokens.blocked()).toBeNull();
        expect(tokens.removeWaypoint()).toBe(true);
        expect(via(tokens)).toEqual([]);
        const stop = tokens.blocked()!.stop;
        expect(stop.x).toBeLessThan(210);
        tokens.endDrag();
        expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', stop.x, stop.y, 0, true, 'm1');
      });

      it('add nothing where the way already is, or past the most a drag goes by, and none without a drag', () => {
        const { tokens } = walled({ wallsStop: false });
        expect(tokens.addWaypoint()).toBe(false);
        drag(tokens);
        expect(tokens.addWaypoint()).toBe(true); // where it started
        expect(via(tokens)).toEqual([]);

        for (let i = 1; i <= MAX_WAYPOINTS + 1; i++) {
          tokens.dragTo(new Point(105 + 70 * (i % 2), 105 + 70 * i), false);
          tokens.addWaypoint();
          tokens.addWaypoint(); // the same spot again
        }

        expect(via(tokens)).toHaveLength(MAX_WAYPOINTS);
      });

      it('are dropped with the drag on Esc, the token sent back straight', () => {
        const { tokens, callbacks } = walled({ wallsStop: true });
        drag(tokens);
        tokens.dragTo(new Point(105, 300), false);
        tokens.addWaypoint();

        tokens.cancelDragBack();

        expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 105, 105, 0, true, 'm1');
      });
    });

    it('sends nothing on Esc when the others were shown none of the way', () => {
      const { tokens, callbacks } = walled({ wallsStop: true });
      tokens.startDrag('hero', tokens.views.get('hero')!.container, press(105, 105));

      expect(tokens.cancelDragBack()).toBe(true);
      expect(callbacks.moveToken).not.toHaveBeenCalled();
    });
  });

  it('lands a token on hexes in the middle of a hex, a big one where three meet with its hexes under the ring', () => {
    const { tokens, callbacks } = layer({ tokenSnap: 'GRID', gridShape: 'HEX_POINTY' });
    const ogre = token({ id: 'ogre', x: 140, y: 140, size: 2 });
    tokens.sync(renderState({ tokens: [ogre, orc] }), null, null);

    tokens.startDrag('ogre', tokens.views.get('ogre')!.container, press(140, 140));
    tokens.dragTo(new Point(200, 230), false);
    const corner = nearestHexCorner('HEX_POINTY', 200, 230);
    expect(tokens.landing.position).toMatchObject(corner);
    // Three hexes, about two hex widths across, rather than one disc.
    expect(tokens.landing.getLocalBounds().width).toBeGreaterThan(2 * 70 - 3);
    tokens.endDrag();
    expect(callbacks.moveToken).toHaveBeenLastCalledWith('ogre', corner.x, corner.y, 0, true, 'm1');

    tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210));
    tokens.dragTo(new Point(150, 228), false);
    expect(tokens.landing.position).toMatchObject(
      hexCenter('HEX_POINTY', hexAt('HEX_POINTY', 150, 228)),
    );
    expect(tokens.landing.getLocalBounds().width).toBeLessThan(70);
  });

  it('marks a token whose light is about to go out with a flame in its lower right, on a dark map', () => {
    const { tokens } = layer();
    const now = 8 * 3600;
    const torch = { range: 4, color: '#ffcc88', intensity: 1, shadows: true, lit: true };
    const burning = (left: number) => ({
      ...alice,
      light: { ...torch, burnsFor: 3600, outAt: now + left },
    });
    const flame = (
      carrier: Token,
      { dark = true, timeNow = now as number | null } = {},
    ): boolean => {
      tokens.sync(renderState({ tokens: [carrier], dark, timeNow }), null, null);
      return tokens.views.get('alice')!.lightBadge.visible;
    };

    expect(flame(burning(600))).toBe(true);
    expect(flame(burning(60))).toBe(true);
    const badge = tokens.views.get('alice')!.lightBadge;
    expect(badge.x).toBeGreaterThan(0);
    expect(badge.y).toBeGreaterThan(0);

    expect(flame(burning(601))).toBe(false);
    expect(flame(burning(0))).toBe(false); // out: the light is gone, not about to go
    expect(flame(burning(300), { dark: false })).toBe(false);
    expect(flame(burning(300), { timeNow: null })).toBe(false);
    expect(flame({ ...alice, light: torch })).toBe(false); // burns for ever
    expect(flame({ ...alice, light: { ...torch, lit: false, burnsFor: 3600, left: 300 } })).toBe(
      false,
    );
    expect(flame(alice)).toBe(false);
  });

  it('marks a token that has acted, only while turns are tracked', () => {
    const { tokens } = layer();
    const acted = { ...orc, acted: true };

    tokens.sync(renderState({ tokens: [acted], turnsEnabled: false }), null, null);
    expect(tokens.views.get('orc')!.actedBadge.visible).toBe(false);

    tokens.sync(renderState({ tokens: [acted], turnsEnabled: true }), null, null);
    const view = tokens.views.get('orc')!;
    expect(view.actedBadge.visible).toBe(true);
    // Darkened, but not see-through: the tokens under it do not show.
    expect(view.face.tint).toBe(0x737373);
    expect(view.face.alpha).toBe(1);

    tokens.sync(renderState({ tokens: [orc], turnsEnabled: true }), null, null);
    expect(view.face.tint).toBe(0xffffff);
  });

  it('lets the GM move any token, and a player their own PCs, or every PC when the GM allows it', () => {
    const asGm = layer().tokens;
    const asPlayer = layer({ isGm: false, canMoveAnyToken: false, myParticipantId: 'p1' }).tokens;
    const otherPc = token({ id: 'bob', type: 'PC', ownerParticipantId: 'p2' });

    expect(asGm.canDrag(orc)).toBe(true);
    expect(asPlayer.canDrag(alice)).toBe(true);
    expect(asPlayer.canDrag(otherPc)).toBe(false);
    expect(asPlayer.canDrag(orc)).toBe(false);

    const anyPc = layer({
      isGm: false,
      canMoveAnyToken: false,
      playersMoveAnyPc: true,
      myParticipantId: 'p1',
    });
    expect(anyPc.tokens.canDrag(otherPc)).toBe(true);
    expect(anyPc.tokens.canDrag(orc)).toBe(false); // NPCs stay the GM's
  });

  it('lets a player move no PC while the GM has paused their moves, but still press their own, which stays put', () => {
    const otherPc = token({ id: 'bob', type: 'PC', ownerParticipantId: 'p2' });
    const paused = layer({
      isGm: false,
      canMoveAnyToken: false,
      myParticipantId: 'p1',
      playersFrozen: true,
    });
    expect(paused.tokens.canDrag(alice)).toBe(false);
    expect(paused.tokens.pausedFor(alice)).toBe(true);
    expect(paused.tokens.pausedFor(otherPc)).toBe(false); // never theirs to move
    expect(paused.tokens.pausedFor(orc)).toBe(false);

    paused.tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    expect(paused.tokens.views.get('alice')!.container.eventMode).toBe('static');
    expect(paused.tokens.views.get('alice')!.container.cursor).toBe('not-allowed');
    expect(paused.tokens.views.get('orc')!.container.cursor).toBe('default');

    // With every PC allowed, the others' PCs are theirs to press too; the GM is never paused.
    paused.board.viewer.playersMoveAnyPc = true;
    expect(paused.tokens.pausedFor(otherPc)).toBe(true);
    expect(layer({ playersFrozen: true }).tokens.canDrag(orc)).toBe(true);
  });

  it('takes the pointer only with the select tool, showing whether a token may be grabbed or turned', () => {
    const { tokens, board } = layer({ isGm: false, canMoveAnyToken: false, myParticipantId: 'p1' });
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    const view = (id: string) => tokens.views.get(id)!.container;

    expect(view('alice').eventMode).toBe('static');
    expect(view('alice').cursor).toBe('grab');
    expect(view('orc').eventMode).toBe('static'); // hovered for its states, not grabbed
    expect(view('orc').cursor).toBe('default');

    board.viewer.rotateHeld = true;
    tokens.applyAllInteractivity();
    expect(view('alice').cursor).toBe('crosshair');

    board.viewer.tool = 'pen';
    tokens.applyAllInteractivity();
    expect(view('alice').eventMode).toBe('none');
  });

  it('drags a token from where it was grabbed, sending where it is at most every 40 ms, and where it ends', () => {
    const { tokens, callbacks } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const view = tokens.views.get('orc')!;

    clockAt(1000);
    tokens.startDrag('orc', view.container, press(150, 200)); // 10 right of and 10 above its center
    tokens.dragTo(new Point(250, 300), false);
    expect(view.container.position).toMatchObject({ x: 240, y: 310 });
    clockAt(1020);
    tokens.dragTo(new Point(260, 300), false); // too soon to send
    clockAt(1050);
    tokens.dragTo(new Point(270, 300), false);
    tokens.endDrag();

    expect(callbacks.moveToken.mock.calls).toEqual([
      ['orc', 240, 310, 0, false, 'm1'],
      ['orc', 260, 310, 0, false, 'm1'],
      ['orc', 260, 310, 0, true, 'm1'],
    ]);
  });

  it('says that a token was let go of after its place, dragged or just clicked, but not for Esc or its states', () => {
    const { tokens, callbacks } = layer({ selectedId: 'orc' });
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const take = (shiftKey = false) =>
      tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210, shiftKey));
    const order: string[] = [];
    callbacks.moveToken.mockImplementation(() => order.push('place'));
    callbacks.releaseToken.mockImplementation((id) => order.push(id));

    take();
    tokens.endDrag();
    expect(order).toEqual(['place', 'orc']);

    take();
    tokens.dragTo(new Point(200, 210), false);
    tokens.cancelDragBack();
    take(true);
    tokens.endDrag();
    expect(callbacks.openStates).toHaveBeenCalledOnce();
    expect(callbacks.releaseToken).toHaveBeenCalledOnce();
  });

  it('keeps a dragged token on the board, with no ring where tokens go anywhere', () => {
    const { tokens, board } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const view = tokens.views.get('orc')!;

    tokens.startDrag('orc', view.container, press(140, 210));
    tokens.dragTo(new Point(99_999, -500), false);

    expect(view.container.x).toBe(board.view.board.width);
    expect(view.container.y).toBe(0);
    expect(tokens.landing.visible).toBe(false);
  });

  it('lands a token dragged with Alt on the nearest half square, the ring showing where from when Alt is pressed', () => {
    const { tokens, callbacks } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const view = tokens.views.get('orc')!;

    tokens.startDrag('orc', view.container, press(140, 210));
    tokens.dragTo(new Point(150, 228), false);
    expect(tokens.landing.visible).toBe(false);
    tokens.dragTo(new Point(150, 228), true); // Alt pressed, the pointer still
    // The token stays under the pointer; the ring is where it will land.
    expect(view.container.position).toMatchObject({ x: 150, y: 228 });
    expect(tokens.landing.visible).toBe(true);
    expect(tokens.landing.position).toMatchObject({ x: 140, y: 245 });
    tokens.endDrag();

    expect(view.container.position).toMatchObject({ x: 140, y: 245 });
    expect(callbacks.moveToken).toHaveBeenLastCalledWith('orc', 140, 245, 0, true, 'm1');
    expect(tokens.landing.visible).toBe(false);
  });

  it.each([
    ['HALF', { x: 140, y: 245 }],
    ['GRID', { x: 175, y: 245 }],
  ] as const)(
    'lets a token glide while the GM has tokens land on %s, showing and sending where it lands, Alt or not',
    (tokenSnap, spot) => {
      const { tokens, callbacks } = layer({ tokenSnap });
      tokens.sync(renderState({ tokens: [orc] }), null, null);
      const view = tokens.views.get('orc')!;

      clockAt(1000);
      tokens.startDrag('orc', view.container, press(140, 210));
      tokens.dragTo(new Point(150, 228), false);
      expect(view.container.position).toMatchObject({ x: 150, y: 228 });
      expect(tokens.landing.visible).toBe(true);
      expect(tokens.landing.position).toMatchObject(spot);
      tokens.dragTo(new Point(150, 228), true);
      expect(tokens.landing.position).toMatchObject(spot);
      tokens.endDrag();

      // Under way where the pointer has it, so the others see it glide; then where it lands.
      expect(callbacks.moveToken.mock.calls).toEqual([
        ['orc', 150, 228, 0, false, 'm1'],
        ['orc', spot.x, spot.y, 0, true, 'm1'],
      ]);
      expect(view.container.position).toMatchObject(spot);
      expect(tokens.landing.visible).toBe(false);
    },
  );

  it('sends where a drag ended without a release would have landed, and takes the ring away', () => {
    const { tokens, callbacks } = layer({ tokenSnap: 'GRID' });
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210));
    tokens.dragTo(new Point(150, 228), false);

    tokens.finishDrag();

    expect(callbacks.moveToken).toHaveBeenLastCalledWith('orc', 175, 245, 0, true, 'm1');
    expect(tokens.landing.visible).toBe(false);
  });

  it('takes the ring away with a drag forgotten', () => {
    const { tokens, callbacks } = layer({ tokenSnap: 'GRID' });
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210));
    tokens.dragTo(new Point(150, 228), false);
    callbacks.moveToken.mockClear();

    tokens.cancelDrag();

    expect(tokens.landing.visible).toBe(false);
    expect(callbacks.moveToken).not.toHaveBeenCalled();
  });

  it('opens the states of a token pressed with Shift and let go without moving it', () => {
    const { tokens, callbacks } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);

    tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210, true));
    tokens.endDrag();

    expect(callbacks.openStates).toHaveBeenCalledWith('orc', 140, 210);
    expect(callbacks.moveToken).not.toHaveBeenCalled();
  });

  it('ends a drag when its token is gone from the board, and its ring', () => {
    const { tokens, events, callbacks } = layer({ tokenSnap: 'GRID' });
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    clockAt(1000);
    tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210));
    tokens.dragTo(new Point(150, 228), false);
    expect(tokens.landing.visible).toBe(true);
    callbacks.moveToken.mockClear();

    tokens.sync(renderState({ tokens: [] }), null, null);
    tokens.endDrag();

    expect(events.lost).toHaveBeenCalled();
    expect(callbacks.moveToken).not.toHaveBeenCalled();
    expect(tokens.landing.visible).toBe(false);
  });

  it('keeps a dragged token where the pointer put it, whatever the server says meanwhile', () => {
    const { tokens } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const view = tokens.views.get('orc')!;
    tokens.startDrag('orc', view.container, press(140, 210));
    tokens.dragTo(new Point(300, 300), false);

    tokens.sync(renderState({ tokens: [{ ...orc, x: 0, y: 0 }] }), null, null);

    expect(view.container.position).toMatchObject({ x: 300, y: 300 });
  });

  it('draws a token made anew during its drag where the pointer put it, in front', () => {
    const { tokens } = layer();
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210));
    tokens.dragTo(new Point(300, 300), false);

    // The GM renames it while it is held still: its view is drawn anew.
    tokens.sync(renderState({ tokens: [{ ...orc, label: 'Orc chief' }, alice] }), null, null);

    const redrawn = tokens.views.get('orc')!.container;
    expect(redrawn.position).toMatchObject({ x: 300, y: 300 });
    expect(drawn(tokens).at(-1)).toBe('orc');
    expect(tokens.front.children).toContain(redrawn);
  });

  it('rings the tokens whose turn it is in a fight, and those next fainter', () => {
    const { tokens } = layer();
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    expect(tokens.views.get('orc')!.turnRing.visible).toBe(false);

    tokens.sync(
      renderState({ tokens: [orc, alice], turnTokenIds: ['orc'], nextTokenIds: ['alice'] }),
      null,
      null,
    );
    const turn = tokens.views.get('orc')!.turnRing;
    const next = tokens.views.get('alice')!.turnRing;
    expect(turn.visible).toBe(true);
    expect(next.visible).toBe(true);
    expect(next.alpha).toBeLessThan(turn.alpha);

    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    expect(tokens.views.get('orc')!.turnRing.visible).toBe(false);
    expect(tokens.views.get('alice')!.turnRing.visible).toBe(false);
  });

  describe('badges', () => {
    const state = (id: string, icon: string) => ({
      id,
      name: id,
      icon,
      hasDuration: true,
      mayAct: true,
    });
    /** The campaign's order: stunned, blinded, deafened, prone. */
    const campaignStates = [
      state('stunned', 'stunned'),
      state('blinded', 'blind'),
      state('deafened', 'deaf'),
      state('prone', 'prone'),
    ];
    const totalHp = {
      name: 'Total HP',
      down: false,
      currentHp: 4,
      maxHp: 10,
      level: 'HEAVY' as const,
    };
    /** Got blinded first, then stunned, and has lost Total HP. */
    const hurt = {
      ...orc,
      states: [
        { stateId: 'blinded', turnsLeft: null },
        { stateId: 'stunned', turnsLeft: 2 },
      ],
      wounds: [totalHp],
    };
    const shown = (fields: Partial<Parameters<typeof renderState>[0]> = {}) =>
      renderState({
        tokens: [hurt],
        statesEnabled: true,
        campaignStates,
        totalHpShown: true,
        ...fields,
      });
    const keys = (tokens: TokenLayer) => tokens.views.get('orc')!.badgeSpots.map((b) => b.key);

    it("show the Total HP wound first, then the states in the campaign's order", () => {
      const { tokens } = layer();
      tokens.sync(shown(), null, null);
      expect(keys(tokens)).toEqual(['wound', 'stunned', 'blinded']);
      expect(tokens.views.get('orc')!.badges.children).toHaveLength(3);
    });

    it('leave out the wound while the campaign does not track Total HP, and count past four', () => {
      const { tokens } = layer();
      tokens.sync(shown({ totalHpShown: false }), null, null);
      expect(keys(tokens)).toEqual(['stunned', 'blinded']);

      const many = {
        ...hurt,
        states: campaignStates.map((s) => ({ stateId: s.id, turnsLeft: null })),
      };
      tokens.sync(shown({ tokens: [many] }), null, null);
      // The wound and two states, then one counting the other two.
      expect(keys(tokens)).toEqual(['wound', 'stunned', 'blinded', null]);
    });

    it('take the pointer with the disc, though they stick out over its rim', () => {
      const { tokens } = layer();
      tokens.sync(shown(), null, null);
      const view = tokens.views.get('orc')!;
      const spot = view.badgeSpots[0];
      const out = Math.hypot(spot.x, spot.y);
      // Further out from the center than the badge's own center: off the disc, still on the badge.
      const tip = { x: (spot.x * (out + 6)) / out, y: (spot.y * (out + 6)) / out };
      expect(view.container.hitArea!.contains(tip.x, tip.y)).toBe(true);
      expect(view.container.hitArea!.contains(0, 0)).toBe(true);
      expect(view.container.hitArea!.contains(-spot.x, -spot.y + 40)).toBe(false);
    });

    it('tell the board which one the pointer is on, as it moves onto one, to another and off them', () => {
      const { tokens, events, callbacks } = layer();
      tokens.sync(shown(), null, null);
      const view = tokens.views.get('orc')!;
      const at = (x: number, y: number) => ({ global: new Point(140 + x, 210 + y) });
      const [wound, stunned] = view.badgeSpots;

      view.container.emit('pointerover', at(0, 0) as never);
      expect(events.pointerOver).toHaveBeenCalledTimes(1);
      tokens.hover('orc');
      expect(callbacks.hoverToken).toHaveBeenLastCalledWith(
        'orc',
        140,
        210,
        expect.any(Number),
        null,
      );

      view.container.emit('pointermove', at(1, 1) as never); // still on the disc
      expect(events.pointerOver).toHaveBeenCalledTimes(1);

      view.container.emit('pointermove', at(wound.x, wound.y) as never);
      view.container.emit('pointermove', at(stunned.x, stunned.y) as never);
      expect(events.pointerOver).toHaveBeenCalledTimes(3);
      tokens.hover('orc');
      expect(callbacks.hoverToken).toHaveBeenLastCalledWith('orc', 140, 210, expect.any(Number), {
        key: 'stunned',
        x: 140 + stunned.x,
        y: 210 + stunned.y,
        radius: expect.any(Number),
      });

      view.container.emit('pointerout', at(100, 100) as never);
      expect(callbacks.hoverToken).toHaveBeenLastCalledWith(null, 0, 0, 0);
      tokens.hover('orc');
      expect(callbacks.hoverToken).toHaveBeenLastCalledWith(
        'orc',
        140,
        210,
        expect.any(Number),
        null,
      );
    });
  });

  it('outlines the selected token only', () => {
    const { tokens } = layer();
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);

    tokens.setSelected('alice');

    expect(tokens.views.get('alice')!.selection.visible).toBe(true);
    expect(tokens.views.get('orc')!.selection.visible).toBe(false);
  });

  it('draws the selected token over the others, also once others are added or drawn anew', () => {
    const { tokens, board } = layer();
    const { viewer } = board;
    const goblin = token({ id: 'goblin', x: 150, y: 210 });
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    expect(drawn(tokens)).toEqual(['orc', 'alice']);

    viewer.selectedId = 'orc';
    tokens.setSelected('orc');
    expect(drawn(tokens)).toEqual(['alice', 'orc']);

    // A new token, and the other one drawn anew (renamed), stay under it.
    tokens.sync(renderState({ tokens: [orc, { ...alice, label: 'Alicia' }, goblin] }), null, null);
    expect(drawn(tokens).at(-1)).toBe('orc');

    // Drawn anew itself, it is still on top.
    tokens.sync(renderState({ tokens: [{ ...orc, color: '#00ff00' }, alice, goblin] }), null, null);
    expect(drawn(tokens).at(-1)).toBe('orc');

    // Nothing selected: it goes back to the top of the others, its name among theirs.
    viewer.selectedId = null;
    tokens.setSelected(null);
    expect(drawn(tokens).at(-1)).toBe('orc');
    expect(tokens.front.children).toHaveLength(0);
    expect(tokens.names.children).toContain(tokens.views.get('orc')!.name);
  });

  it("draws the selected token's name, not its neighbors', over it", () => {
    const { tokens, board } = layer();
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    board.viewer.selectedId = 'alice';
    tokens.setSelected('alice');

    const { container, name, height } = tokens.views.get('alice')!;
    expect(tokens.front.children).toEqual([container, name, height]);
    // The orc's name stays in the names layer, which is drawn under the front one.
    expect(tokens.names.children).toContain(tokens.views.get('orc')!.name);
    expect(tokens.names.children).not.toContain(name);
  });

  it('draws a token being dragged over the selected one', () => {
    const { tokens, board } = layer();
    const { viewer } = board;
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    viewer.selectedId = 'orc';
    tokens.setSelected('orc');
    tokens.startDrag('alice', tokens.views.get('alice')!.container, press(70, 70));

    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    expect(drawn(tokens)).toEqual(['orc', 'alice']);

    // Let go of without being selected (the board selects it at once): it goes back among the others.
    tokens.endDrag();
    expect(drawn(tokens)).toEqual(['alice', 'orc']);
    expect(tokens.front.children).toHaveLength(3); // its disc, name and height line
  });

  describe('above the ground', () => {
    const harpy = token({ id: 'harpy', label: 'Harpy', x: 140, y: 210, elevation: 6 });
    const mole = token({ id: 'mole', label: 'Mole', x: 140, y: 210, elevation: -2 });

    it('says how high a PC/NPC is under its name, in the map’s unit, sky blue up and earth brown down', () => {
      const { tokens } = layer();
      tokens.sync(renderState({ tokens: [orc, harpy, mole] }), null, null);

      const { name, height } = tokens.views.get('harpy')!;
      expect(height.text).toBe('↑ 9 m');
      expect(height.visible).toBe(true);
      expect(height.parent).toBe(tokens.names);
      expect(height.y).toBeCloseTo(name.y + name.height);
      expect(height.style.fill).not.toEqual(tokens.views.get('mole')!.height.style.fill);
      expect(tokens.views.get('mole')!.height.text).toBe('↓ 3 m');
      // Nothing on the ground.
      expect(tokens.views.get('orc')!.height.visible).toBe(false);

      // Landed: the line goes; feet on a map counted in feet.
      tokens.sync(
        renderState({
          tokens: [{ ...harpy, elevation: 0 }, mole],
          square: { size: 5, unit: 'ft' },
        }),
        null,
        null,
      );
      expect(tokens.views.get('harpy')!.height.visible).toBe(false);
      expect(tokens.views.get('mole')!.height.text).toBe('↓ 10 ft');
    });

    it('draws the higher over the lower, as added when as high, and the selected one over all', () => {
      const { tokens, board } = layer();
      tokens.sync(renderState({ tokens: [harpy, orc, mole] }), null, null);
      expect(drawn(tokens)).toEqual(['mole', 'orc', 'harpy']);

      // The orc flies up past the harpy; the mole is selected.
      board.viewer.selectedId = 'mole';
      tokens.sync(renderState({ tokens: [harpy, { ...orc, elevation: 7 }, mole] }), null, null);
      tokens.setSelected('mole');
      expect(drawn(tokens)).toEqual(['harpy', 'orc', 'mole']);

      // Let go of, it goes back below the others, and its line with its name.
      board.viewer.selectedId = null;
      tokens.setSelected(null);
      expect(drawn(tokens)).toEqual(['mole', 'harpy', 'orc']);
      expect(tokens.names.children).toContain(tokens.views.get('mole')!.height);
    });

    it('has a name off the ground win over one on it, PC or not', () => {
      const { tokens } = layer();
      const hero = token({ id: 'hero', type: 'PC', label: 'Hero of the hills', x: 140, y: 210 });
      tokens.sync(renderState({ tokens: [hero, { ...harpy, x: 160 }] }), null, null);

      expect(tokens.views.get('harpy')!.name.visible).toBe(true);
      expect(tokens.views.get('harpy')!.name.alpha).toBe(1);
      expect(tokens.views.get('hero')!.name.alpha).toBeLessThan(1);
    });

    it('finds a token the viewer may move under a press on one they may not, the one on top first', () => {
      const { tokens } = layer({ canMoveAnyToken: false, myParticipantId: 'p1' });
      const mine = { ...alice, x: 140, y: 210 };
      const theirs = { ...alice, id: 'bob', ownerParticipantId: 'p2', x: 140, y: 210 };
      tokens.sync(renderState({ tokens: [mine, theirs, harpy] }), null, null);

      expect(tokens.movableUnder(new Point(150, 215), 'harpy')?.token.id).toBe('alice');
      expect(tokens.movableUnder(new Point(140, 300), 'harpy')).toBeNull(); // off its disc
      expect(tokens.movableUnder(new Point(150, 215), 'alice')).toBeNull();
    });
  });

  describe('names', () => {
    /** Three goblins added side by side, a square apart, and a PC on the square after them. */
    const goblins = [1, 2, 3].map((n) =>
      token({ id: `g${n}`, label: `Goblin warrior ${n}`, x: 70 * n, y: 70 }),
    );
    const hero = token({ id: 'hero', type: 'PC', label: 'Hero of the hills', x: 280, y: 70 });
    /** The tokens whose names show in full, and those whose names show faded behind them. */
    const shownNames = (tokens: TokenLayer) =>
      [...tokens.views.values()]
        .filter((v) => v.name.visible && v.name.alpha === v.container.alpha)
        .map((v) => v.token.id);
    const fadedNames = (tokens: TokenLayer) =>
      [...tokens.views.values()]
        .filter((v) => v.name.visible && v.name.alpha < v.container.alpha)
        .map((v) => v.token.id);

    it('go on to a next line when long, between words', () => {
      const { tokens } = layer();
      tokens.sync(renderState({ tokens: [hero] }), null, null);
      const name = tokens.views.get('hero')!.name;
      expect(name.style.wordWrap).toBe(true);
      expect(name.height).toBeGreaterThan(name.style.fontSize * 1.8); // two lines
    });

    it('that would run into each other are left out, PCs first, then NPCs in the order added', () => {
      const { tokens } = layer();
      tokens.sync(renderState({ tokens: goblins }), null, null);
      expect(shownNames(tokens)).toEqual(['g1', 'g3']);

      // The PC, added last, runs into Goblin 3, which gives way.
      tokens.sync(renderState({ tokens: [...goblins, hero] }), null, null);
      expect(shownNames(tokens)).toEqual(['g1', 'hero']);
    });

    it('fade behind the names shown when covered less than half, and lie above every token', () => {
      const { tokens } = layer();
      // Goblin 2 80 pixels from Goblin 1: a fifth of its name runs under Goblin 1's.
      tokens.sync(
        renderState({ tokens: [goblins[0], { ...goblins[1], x: 150 }, { ...goblins[2], x: 600 }] }),
        null,
        null,
      );
      expect(shownNames(tokens)).toEqual(['g1', 'g3']);
      expect(fadedNames(tokens)).toEqual(['g2']);
      const faded = tokens.views.get('g2')!.name;
      const shown = tokens.views.get('g1')!.name;
      expect(faded.zIndex).toBeLessThan(shown.zIndex); // drawn behind
      expect(faded.parent).toBe(tokens.names);
      expect(tokens.names.eventMode).toBe('none');

      // A goblin the players cannot see is dimmed, its faded name along with it.
      tokens.sync(
        renderState({
          tokens: [goblins[0], { ...goblins[1], x: 150, revealed: false }, goblins[2]],
          isGm: true,
        }),
        null,
        null,
      );
      expect(tokens.views.get('g2')!.name.alpha).toBeCloseTo(0.45 * 0.3);
    });

    it('fade as strongly as the user chose, and are left out at 0', () => {
      const { tokens, board } = layer();
      const apart = [goblins[0], { ...goblins[1], x: 150 }, { ...goblins[2], x: 600 }];
      board.viewer.fadedNameOpacity = 0.75;
      tokens.sync(renderState({ tokens: apart }), null, null);
      const faded = tokens.views.get('g2')!.name;
      expect(faded.visible).toBe(true);
      expect(faded.alpha).toBe(0.75);
      expect(tokens.views.get('g1')!.name.alpha).toBe(1);

      board.viewer.fadedNameOpacity = 0;
      tokens.arrangeNames();
      expect(faded.visible).toBe(false);
      expect(tokens.views.get('g1')!.name.visible).toBe(true);
    });

    it('show all when the tokens stand apart', () => {
      const { tokens } = layer();
      tokens.sync(
        renderState({ tokens: goblins.map((g, i) => ({ ...g, x: 70 + 210 * i })) }),
        null,
        null,
      );
      expect(shownNames(tokens)).toEqual(['g1', 'g2', 'g3']);
    });

    it('of the selected token, and of the one under the pointer, show whatever they run into', () => {
      const { tokens } = layer();
      tokens.sync(renderState({ tokens: goblins }), null, null);

      tokens.views.get('g2')!.container.emit('pointerover', {} as never);
      expect(shownNames(tokens)).toEqual(['g2']);
      tokens.views.get('g2')!.container.emit('pointerout', {} as never);
      expect(shownNames(tokens)).toEqual(['g1', 'g3']);

      const selected = layer({ selectedId: 'g2' });
      selected.tokens.sync(renderState({ tokens: goblins }), null, null);
      expect(shownNames(selected.tokens)).toEqual(['g2']);
    });

    it('make way for a token being dragged, and come back once it moved off', () => {
      const { tokens } = layer();
      tokens.sync(renderState({ tokens: goblins }), null, null);
      const dragged = tokens.views.get('g3')!;
      tokens.startDrag('g3', dragged.container, press(210, 70));
      tokens.dragTo(new Point(140, 80), false); // onto Goblin 2, its name between the other two
      expect(shownNames(tokens)).toEqual(['g3']);
      expect(tokens.views.get('g3')!.name.position).toMatchObject({ x: 140, y: 80 + 32 }); // with its token

      tokens.dragTo(new Point(700, 700), false);
      expect(shownNames(tokens)).toEqual(['g1', 'g3']);
    });

    it('are arranged anew for the zoom, as enlarged names run into each other sooner', () => {
      const { tokens, board } = layer();
      const apart = goblins.map((g, i) => ({ ...g, x: 70 + 140 * i }));
      tokens.sync(renderState({ tokens: apart }), null, null);
      expect(shownNames(tokens)).toEqual(['g1', 'g2', 'g3']);

      board.view.applyView(700, 525, 0.3); // far out: the names are drawn twice their size
      tokens.fitNames();
      expect(shownNames(tokens)).toEqual(['g1', 'g3']);
    });
  });

  it('turns a token’s face the way it faces, with a pointer once it does not face up', () => {
    const { tokens } = layer();
    const turned: Token = { ...orc, rotation: 90 };

    tokens.sync(renderState({ tokens: [orc] }), null, null);
    expect(tokens.views.get('orc')!.pointer.visible).toBe(false);
    tokens.sync(renderState({ tokens: [turned] }), null, null);

    const view = tokens.views.get('orc')!;
    expect(view.face.angle).toBe(90);
    expect(view.pointer.visible).toBe(true);
    expect(view.name.angle).toBe(0); // the name stays upright
    expect(tokens.turnable('orc')).toMatchObject({
      kind: 'token',
      id: 'orc',
      rotation: 90,
      movable: true,
    });
    expect(tokens.turnable('nobody')).toBeNull();
  });
});
