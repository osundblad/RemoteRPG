import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapState, SessionInfo, SessionSettings } from '../core/models';
import { BoardCanvas } from './board-canvas';
import { PixiBoard } from './pixi-board';

/** The board drawn by a stand-in for Pixi (which needs WebGL): what the canvas asks it to draw, or to clear. */
function fakePixi() {
  return {
    render: vi.fn(),
    clear: vi.fn(),
    destroy: vi.fn(),
    setPen: vi.fn(),
    setWallColor: vi.fn(),
    setSelected: vi.fn(),
    setTool: vi.fn(),
    setRotateHeld: vi.fn(),
    endWallChain: vi.fn(),
    isBusy: vi.fn(() => false),
    getView: vi.fn(() => ({ centerX: 0, centerY: 0, scale: 1 })),
  };
}

const map = { id: 'm1', name: 'Town', tokens: [], strokes: [], walls: [], notes: [], objects: [] };
const settings = {
  playersDraw: false,
  playersMoveAnyPc: false,
  doorThickness: 4,
} as unknown as SessionSettings;
const me = { participantId: 'p1', role: 'PLAYER' } as SessionInfo;

describe('BoardCanvas', () => {
  afterEach(() => vi.restoreAllMocks());

  async function render() {
    const pixi = fakePixi();
    vi.spyOn(PixiBoard, 'create').mockResolvedValue(pixi as unknown as PixiBoard);
    const fixture = TestBed.createComponent(BoardCanvas);
    fixture.componentRef.setInput('map', map as unknown as MapState);
    fixture.componentRef.setInput('settings', settings);
    fixture.componentRef.setInput('me', me);
    fixture.componentRef.setInput('imageUrl', (id: string) => `/img/${id}`);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, pixi };
  }

  it('draws the map it is given', async () => {
    const { pixi } = await render();

    expect(pixi.render).toHaveBeenCalledWith(expect.objectContaining({ mapId: 'm1' }));
    expect(pixi.clear).not.toHaveBeenCalled();
  });

  it('clears the board when the map goes away, so a hidden map does not stay on screen', async () => {
    const { fixture, pixi } = await render();

    fixture.componentRef.setInput('map', null);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(pixi.clear).toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('not revealed a map yet');
  });

  it('says the board is loading, not that no map is revealed, until it has arrived', async () => {
    const { fixture } = await render();

    fixture.componentRef.setInput('map', null);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Loading the board...');
    expect(fixture.nativeElement.textContent).not.toContain('not revealed');
  });
});
