import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { PLAIN_LAND, travelMap } from '../../../testing/travel-map';
import { HILLS } from '../../travel/land-kinds';
import { hexesOf, Land } from '../../travel/land';
import { BoardState } from '../board-state';
import { BoardStore } from '../board.store';
import { NewTravelMap } from '../models';
import { TravelCommands } from './travel-commands';

describe('TravelCommands', () => {
  function setup() {
    let board = { maps: [{ id: 'm1', travel: travelMap() }] } as unknown as BoardState;
    const store = {
      expectNewMap: vi.fn(),
      send: vi.fn(),
      sendToMap: vi.fn(),
      updateBoard: (change: (state: BoardState) => BoardState) => (board = change(board)),
    };
    TestBed.configureTestingModule({ providers: [{ provide: BoardStore, useValue: store }] });
    return { commands: TestBed.inject(TravelCommands), store, board: () => board };
  }

  it('makes a travel map, to be shown once it is there', () => {
    const { commands, store } = setup();
    const travel: NewTravelMap = { columns: 9, rows: 7, shape: 'HEX_POINTY', terrain: 'SEA' };
    commands.addTravelMap('North', travel);
    expect(store.expectNewMap).toHaveBeenCalled();
    expect(store.send).toHaveBeenCalledWith('maps/add', { name: 'North', travel });
  });

  it('shows what is painted at once, and sends it', () => {
    const { commands, store, board } = setup();
    const hexes = hexesOf(new Map([[4, { ...PLAIN_LAND, terrain: HILLS }]]), ['terrain']);
    commands.paint('m1', hexes);
    expect(Land.of(board().maps[0].travel!).at(4).terrain).toBe(HILLS);
    expect(store.sendToMap).toHaveBeenCalledWith('travel/paint', hexes, 'm1');
  });
});
