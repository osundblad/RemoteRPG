import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rememberedSketchOptions, rememberSketchOptions, SketchOptions } from './sketch-options';
import { SketchOptionsDialog } from './sketch-options-dialog';

describe('SketchOptionsDialog', () => {
  afterEach(() => localStorage.clear());

  function setup() {
    const fixture = TestBed.createComponent(SketchOptionsDialog);
    const drawn = vi.fn<(options: SketchOptions) => void>();
    const cancelled = vi.fn();
    fixture.componentInstance.drawn.subscribe(drawn);
    fixture.componentInstance.cancelled.subscribe(cancelled);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const input = (name: string, value?: string) =>
      root.querySelector<HTMLInputElement>(
        value ? `input[name=${name}][value=${value}]` : `input[name=${name}]`,
      )!;
    const button = (text: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === text,
      )!;
    return { fixture, root, input, button, drawn, cancelled };
  }

  it('starts with what this browser chose last', () => {
    rememberSketchOptions({ gridInRooms: true, hatching: false, drawnWith: 'pen' });
    const { input } = setup();
    expect(input('gridInRooms').checked).toBe(true);
    expect(input('hatching').checked).toBe(false);
    expect(input('drawnWith', 'pen').checked).toBe(true);
    expect(input('drawnWith', 'pencil').checked).toBe(false);
    // The walls end as drawn on the board: nothing to ask.
    expect(input('wallCaps')).toBeNull();
  });

  it('draws with what is chosen, and remembers it for the next picture', () => {
    const { fixture, input, button, drawn } = setup();
    // In pencil until the pen is chosen.
    expect(input('drawnWith', 'pencil').checked).toBe(true);
    input('gridInRooms').click();
    input('hatching').click();
    input('drawnWith', 'pen').click();
    fixture.detectChanges();

    button('Draw').click();

    const chosen = { gridInRooms: true, hatching: false, drawnWith: 'pen' };
    expect(drawn).toHaveBeenCalledWith(chosen);
    expect(rememberedSketchOptions()).toEqual(chosen);
  });

  it('draws nothing and remembers nothing when cancelled', () => {
    const { input, button, drawn, cancelled } = setup();
    input('hatching').click();
    button('Cancel').click();
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(drawn).not.toHaveBeenCalled();
    expect(rememberedSketchOptions().hatching).toBe(true);
  });
});
