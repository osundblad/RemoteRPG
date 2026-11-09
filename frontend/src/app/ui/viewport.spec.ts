import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitInViewport } from './viewport';

describe('fitInViewport', () => {
  beforeEach(() => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600);
  });
  afterEach(() => vi.restoreAllMocks());

  it('leaves a box that fits where it is', () => {
    expect(fitInViewport(100, 50, 200, 100)).toEqual({ x: 100, y: 50 });
  });

  it('pulls a box back inside the right and bottom edges', () => {
    expect(fitInViewport(900, 550, 200, 100)).toEqual({ x: 792, y: 492 });
  });

  it('pulls a box back inside the left and top edges', () => {
    expect(fitInViewport(-50, -20, 200, 100)).toEqual({ x: 8, y: 8 });
  });

  it('pins a box larger than the window to the top left margin', () => {
    expect(fitInViewport(300, 300, 2000, 900)).toEqual({ x: 8, y: 8 });
  });
});
