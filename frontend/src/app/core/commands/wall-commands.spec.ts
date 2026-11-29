import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { WallCommands } from './wall-commands';

describe('WallCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('moves walls already drawn together, and sends many walls in batches the server takes', async () => {
    const { sent } = await boardSession();
    const walls = TestBed.inject(WallCommands);
    const many = Array.from({ length: 130 }, (_, i) => `w${i}`);

    walls.moveWalls(['a', 'b'], 35, -70);
    walls.moveWalls(many, 0, 35);
    walls.styleWalls(many, { cap: 'BUTT' });

    expect(
      sent.map((m) => [m.destination, (m.body as { wallIds: string[] }).wallIds.length]),
    ).toEqual([
      ['map/m1/wall/move', 2],
      ['map/m1/wall/move', 128],
      ['map/m1/wall/move', 2],
      ['map/m1/wall/style', 128],
      ['map/m1/wall/style', 2],
    ]);
    expect(sent[0].body).toEqual({ wallIds: ['a', 'b'], dx: 35, dy: -70 });
    expect(sent[2].body).toEqual({ wallIds: ['w128', 'w129'], dx: 0, dy: 35 });
  });

  it('puts walls where each place says, in batches the server takes', async () => {
    const { sent } = await boardSession();
    const walls = TestBed.inject(WallCommands);
    const places = Array.from({ length: 129 }, (_, i) => ({
      id: `w${i}`,
      x1: 0,
      y1: i,
      x2: 70,
      y2: i,
    }));

    walls.placeWalls(places);

    expect(sent.map((m) => [m.destination, (m.body as { walls: unknown[] }).walls.length])).toEqual(
      [
        ['map/m1/wall/place', 128],
        ['map/m1/wall/place', 1],
      ],
    );
    expect(sent[1].body).toEqual({ walls: [places[128]] });
  });

  it('changes how walls already drawn look, only as asked', async () => {
    const { sent } = await boardSession();
    const walls = TestBed.inject(WallCommands);

    walls.styleWalls(['w1', 'w2'], { cap: 'BUTT' });
    walls.styleWalls(['w3'], { thickness: 'THICK', cap: 'SQUARE', color: '' });

    expect(sent).toEqual([
      { destination: 'map/m1/wall/style', body: { wallIds: ['w1', 'w2'], cap: 'BUTT' } },
      {
        destination: 'map/m1/wall/style',
        body: { wallIds: ['w3'], thickness: 'THICK', cap: 'SQUARE', color: '' },
      },
    ]);
  });

  it('adds walls one by one or a chain at once, in the color, thickness and ends chosen (thin and round when none are)', async () => {
    const { sent } = await boardSession();
    const walls = TestBed.inject(WallCommands);
    const segment = { x1: 0, y1: 0, x2: 70, y2: 0 };

    walls.addWall('DOOR', 0, 0, 70, 0, '#8b8680', 'w1', 'u1');
    walls.addWalls(
      'WALL',
      [segment, { x1: 70, y1: 0, x2: 70, y2: 70 }],
      '#000000',
      'THICK',
      'BUTT',
    );

    expect(sent).toEqual([
      {
        destination: 'map/m1/wall/add',
        body: {
          id: 'w1',
          kind: 'DOOR',
          x1: 0,
          y1: 0,
          x2: 70,
          y2: 0,
          color: '#8b8680',
          // what puts back the walls the door cut
          undoId: 'u1',
          thickness: 'THIN',
          cap: 'ROUND',
        },
      },
      {
        destination: 'map/m1/wall/add-many',
        body: {
          kind: 'WALL',
          segments: [segment, { x1: 70, y1: 0, x2: 70, y2: 70 }],
          color: '#000000',
          thickness: 'THICK',
          cap: 'BUTT',
        },
      },
    ]);
  });

  it('opens and closes doors, reveals secret ones and hides them again, and removes walls or pieces of them, each to be undone', async () => {
    const { sent } = await boardSession();
    const walls = TestBed.inject(WallCommands);

    walls.toggleDoor('w1');
    walls.revealSecretDoor('w2');
    walls.hideSecretDoor('w2');
    walls.removeWall('w3', 'u1');
    walls.eraseWallPiece('w4', 35, 0);

    expect(sent).toEqual([
      { destination: 'map/m1/wall/toggle', body: { wallId: 'w1' } },
      { destination: 'map/m1/wall/reveal', body: { wallId: 'w2' } },
      { destination: 'map/m1/wall/hide', body: { wallId: 'w2' } },
      { destination: 'map/m1/wall/remove', body: { wallId: 'w3', undoId: 'u1' } },
      { destination: 'map/m1/wall/erase-piece', body: { wallId: 'w4', x: 35, y: 0, undoId: null } },
    ]);
  });

  it('erases parts of walls, of many in several messages undone together', async () => {
    const { sent } = await boardSession();
    const walls = TestBed.inject(WallCommands);

    walls.eraseWallParts(
      [
        {
          id: 'w1',
          spans: [
            [0, 0.25],
            [0.5, 1],
          ],
        },
      ],
      'u1',
    );
    expect(sent).toEqual([
      {
        destination: 'map/m1/wall/erase-parts',
        body: {
          parts: [
            {
              wallId: 'w1',
              spans: [
                { from: 0, to: 0.25 },
                { from: 0.5, to: 1 },
              ],
            },
          ],
          undoId: 'u1',
        },
      },
    ]);

    sent.length = 0;
    walls.eraseWallParts(
      Array.from({ length: 130 }, (_, i) => ({ id: `w${i}`, spans: [[0, 1]] as const })),
      'u2',
    );
    const bodies = sent.map((c) => c.body as { parts: unknown[]; undoId: string });
    expect(bodies.map((b) => [b.parts.length, b.undoId])).toEqual([
      [128, 'u2'],
      [2, 'u2'],
    ]);
  });

  it('works the fog of war out again, or forgets what was explored', async () => {
    const { sent } = await boardSession();
    const walls = TestBed.inject(WallCommands);

    walls.recalculateFog();
    walls.resetExploration();

    expect(sent.map((c) => c.destination)).toEqual(['map/m1/fog/recalculate', 'map/m1/fog/reset']);
  });
});
