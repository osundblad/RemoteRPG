import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { token } from '../../testing/pixi-board';
import type { StairsOffer } from '../pages/board/board-stairs';
import { StairsPopover } from './stairs-popover';
import type { WayChoice } from './stairs-ways';

const up: WayChoice = { objectId: 'foot', way: 'UP', works: true, tag: 'A' };
const down: WayChoice = { objectId: 'foot', way: 'DOWN', works: false, tag: 'B' };
const vasana = token({ id: 'v', label: 'Vasana', x: 100, y: 100 });
const view = { scale: 1, x: 50, y: 20, width: 800, height: 600 };

describe('StairsPopover', () => {
  let board: HTMLElement;

  beforeEach(() => {
    board = document.createElement('app-board-canvas');
    document.body.append(board);
    return () => board.remove();
  });

  function create(offer: StairsOffer | null) {
    const fixture = TestBed.createComponent(StairsPopover);
    const root = fixture.nativeElement as HTMLElement;
    board.append(document.createElement('canvas'), root);
    fixture.componentRef.setInput('offer', offer);
    fixture.componentRef.setInput('view', view);
    const taken = vi.fn();
    const closed = vi.fn();
    fixture.componentInstance.taken.subscribe(taken);
    fixture.componentInstance.closed.subscribe(closed);
    fixture.detectChanges();
    const press = (on: Element, button = 0) =>
      on.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button }));
    return { fixture, root, taken, closed, press };
  }

  it('offers the ways beside the token, following it as the view moves', () => {
    const { fixture, root, taken } = create({ token: vasana, ways: [up] });
    const box = root.querySelector<HTMLElement>('.box')!;
    const left = parseFloat(box.style.left);
    expect(left).toBeGreaterThan(150);

    fixture.componentRef.setInput('view', { ...view, x: 90 });
    fixture.detectChanges();
    expect(parseFloat(box.style.left)).toBe(left + 40);

    const button = root.querySelector('button')!;
    expect(button.textContent?.trim()).toBe('Go up');
    button.click();
    expect(taken).toHaveBeenCalledExactlyOnceWith(up);
  });

  it('grays a way without a match, and says why', () => {
    const { root } = create({ token: vasana, ways: [up, down] });

    expect([...root.querySelectorAll('button')].map((b) => b.disabled)).toEqual([false, true]);
    expect(root.querySelector('.why')?.textContent).toBe('No other stairs on this map have tag B.');
  });

  it('says what it offers to screen readers in a region that is always there', () => {
    const { fixture, root } = create(null);
    const region = root.querySelector('[aria-live="polite"]')!;
    expect(region.textContent).toBe('');

    fixture.componentRef.setInput('offer', { token: vasana, ways: [up, down] });
    fixture.detectChanges();
    expect(region.textContent).toBe('Vasana stands on stairs: Go up.');
  });

  it('takes no focus when pressed', () => {
    const { root } = create({ token: vasana, ways: [up] });
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    root.querySelector('button')!.dispatchEvent(press);

    expect(press.defaultPrevented).toBe(true);
  });

  it('closes at a left press on the board beside it, which the board gets too', () => {
    const { root, closed, press } = create({ token: vasana, ways: [up] });
    const canvas = board.querySelector('canvas')!;
    const onBoard = vi.fn();
    canvas.addEventListener('pointerdown', onBoard);

    press(root.querySelector('button')!);
    press(canvas, 2);
    press(document.body);
    expect(closed).not.toHaveBeenCalled();

    press(canvas);
    expect(closed).toHaveBeenCalledOnce();
    expect(onBoard).toHaveBeenCalledTimes(2);
  });

  it('is not shown while the token is out of sight, and hears no press once it is gone', () => {
    const { fixture, root, closed, press } = create({
      token: { ...vasana, x: 2000 },
      ways: [up],
    });
    expect(root.querySelector('.box')).toBeNull();

    fixture.destroy();
    press(board.querySelector('canvas')!);
    expect(closed).not.toHaveBeenCalled();
  });
});
