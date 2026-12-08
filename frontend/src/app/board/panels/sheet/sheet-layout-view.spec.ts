import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SheetLayout, SheetLayoutNode } from '../../../core/models';
import { column, divider, part, row, spacer, text } from '../../../core/sheet-layout';
import { SheetLayoutView } from './sheet-layout-view';

@Component({
  imports: [SheetLayoutView],
  template: `
    <app-sheet-layout-view
      [layout]="layout()"
      [partTemplate]="partView"
      [shown]="shown"
      [design]="design()"
      [selected]="selected()"
      [drop]="drop()"
    />
    <ng-template #partView let-node>
      <span class="part">{{ node.part }}</span>
    </ng-template>
  `,
})
class Host {
  readonly layout = signal<SheetLayout>(column([]));
  readonly design = signal(false);
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly drop = signal<{ id: string; side: 'inside' } | null>(null);
  /** On the sheet, only parts named "shown…" have anything to show. */
  readonly shown = (node: SheetLayoutNode) => node.kind !== 'part' || node.part.startsWith('shown');
}

function draw(layout: SheetLayout, design = false) {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.layout.set(layout);
  fixture.componentInstance.design.set(design);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const node = (id: string) => root.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
  return { fixture, root, node };
}

describe('SheetLayoutView', () => {
  it('draws boxes with their direction, gap, alignment, title and frame, and each part by the host', () => {
    const { node, root } = draw(
      column(
        [
          row([part('shown-a', { id: 'a' }), part('shown-b', { id: 'b', weight: 2 })], {
            id: 'r',
            title: 'Body',
            frame: 'filled',
            gap: 'large',
            align: 'center',
            wrap: false,
          }),
        ],
        { id: 'sheet' },
      ),
    );

    const body = node('r')!.querySelector<HTMLElement>('.box-body')!;
    expect(body.style.flexDirection).toBe('row');
    expect(body.style.flexWrap).toBe('nowrap');
    expect(body.style.gap).toBe('var(--space-lg)');
    expect(body.style.alignItems).toBe('center');
    expect(node('r')!.querySelector('.box-title')?.textContent).toBe('Body');
    expect(node('r')!.querySelector('.box')?.classList).toContain('frame-filled');
    expect(node('b')!.style.flex).toBe('2 1 calc(var(--space-lg) * 1)');
    expect([...root.querySelectorAll('.part')].map((p) => p.textContent)).toEqual([
      'shown-a',
      'shown-b',
    ]);
  });

  it('lets the parts of a row that does not wrap share its width, with no wrapping point', () => {
    const { node } = draw(
      column(
        [
          row([part('shown-a', { id: 'a', minWidth: 90 }), part('shown-b', { id: 'b' })], {
            id: 'one-line',
            wrap: false,
          }),
          row([part('shown-c', { id: 'c' })], { id: 'wrapping' }),
        ],
        { id: 'sheet' },
      ),
    );

    expect(node('a')!.style.minWidth).toBe('0px');
    expect(node('b')!.style.minWidth).toBe('0px');
    expect(node('c')!.style.minWidth).toBe('min(220px, 100%)');
  });

  it('draws texts in their style, spacers and dividers across a row or along a column', () => {
    const { node } = draw(
      column(
        [
          text('Arms', 'heading', { id: 'h' }),
          text('Remember\nthe rules', 'note', { id: 'n' }),
          divider({ id: 'd1' }),
          row([spacer({ id: 's' }), divider({ id: 'd2' })], { id: 'r' }),
        ],
        { id: 'sheet' },
      ),
    );

    expect(node('h')!.querySelector('.text')?.className).toBe('text heading');
    expect(node('n')!.textContent).toContain('Remember\nthe rules');
    expect(node('d1')!.querySelector('.divider')?.classList).not.toContain('across');
    expect(node('d2')!.querySelector('.divider')?.classList).toContain('across');
    expect(node('d2')!.style.alignSelf).toBe('stretch');
    expect(node('s')!.querySelector('.spacer')).not.toBeNull();
  });

  it('leaves out on a sheet what has nothing to show, and a box with nothing in it', () => {
    const { node } = draw(
      column([part('hidden', { id: 'x' }), row([part('hidden-too', { id: 'y' })], { id: 'r' })], {
        id: 'sheet',
      }),
    );

    expect(node('x')).toBeNull();
    expect(node('r')).toBeNull();
  });

  it('draws everything in the designer, marking empty boxes, the chosen components and the drop', () => {
    const { fixture, node } = draw(
      column([part('hidden', { id: 'x' }), row([], { id: 'r' })], { id: 'sheet' }),
      true,
    );
    fixture.componentInstance.selected.set(new Set(['x']));
    fixture.componentInstance.drop.set({ id: 'r', side: 'inside' });
    fixture.detectChanges();

    expect(node('x')!.classList).toContain('selected');
    expect(node('x')!.getAttribute('draggable')).toBe('true');
    expect(node('sheet')!.getAttribute('draggable')).toBeNull();
    expect(node('r')!.textContent).toContain('Empty box');
    expect(node('r')!.dataset['drop']).toBe('inside');
  });
});
