import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PanelResizer } from './panel-resizer';

@Component({
  imports: [PanelResizer],
  template: `
    <div class="body" [style.--panel-width.px]="width()">
      <app-panel-resizer
        [side]="side()"
        [(width)]="width"
        [min]="100"
        [max]="300"
        [defaultWidth]="150"
      />
    </div>
  `,
})
class Host {
  readonly width = signal(200);
  readonly side = signal<'left' | 'right'>('left');
}

function create(side: 'left' | 'right') {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.side.set(side);
  fixture.detectChanges();
  const handle = fixture.nativeElement.querySelector('app-panel-resizer') as HTMLElement;
  const pointer = (type: string, clientX: number) => {
    handle.dispatchEvent(
      new PointerEvent(type, { clientX, pointerId: 1, button: 0, bubbles: true }),
    );
    fixture.detectChanges();
  };
  const key = (k: string) => {
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    fixture.detectChanges();
  };
  return { fixture, handle, pointer, key, width: () => fixture.componentInstance.width() };
}

describe('PanelResizer', () => {
  it('widens a left panel when dragged right, within its limits', () => {
    const { fixture, handle, pointer, width } = create('left');
    pointer('pointerdown', 500);
    pointer('pointermove', 540);
    expect(width()).toBe(240);
    expect(handle.classList).toContain('dragging');
    expect(
      (fixture.nativeElement.querySelector('.body') as HTMLElement).style.getPropertyValue(
        '--panel-width',
      ),
    ).toBe('240px');
    pointer('pointermove', 900);
    expect(width()).toBe(300);
    pointer('pointerup', 900);
    pointer('pointermove', 400);
    expect(width()).toBe(300);
    expect(handle.classList).not.toContain('dragging');
  });

  it('widens a right panel when dragged left', () => {
    const { pointer, width } = create('right');
    pointer('pointerdown', 500);
    pointer('pointermove', 450);
    expect(width()).toBe(250);
    pointer('pointermove', 700);
    expect(width()).toBe(100);
  });

  it('is a keyboard separator, and a double click restores the default width', () => {
    const { handle, key, fixture, width } = create('right');
    expect(handle.getAttribute('role')).toBe('separator');
    expect(handle.getAttribute('aria-valuenow')).toBe('200');
    key('ArrowLeft');
    expect(width()).toBe(216);
    key('ArrowRight');
    key('ArrowRight');
    expect(width()).toBe(184);
    key('End');
    expect(width()).toBe(300);
    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    expect(width()).toBe(150);
  });
});
