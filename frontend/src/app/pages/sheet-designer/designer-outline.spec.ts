import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { column, divider, part, row, spacer, text } from '../../core/sheet-layout';
import { DesignerOutline, nodeLabel } from './designer-outline';

const layout = column(
  [
    row(
      [
        part('stats', { id: 's' }),
        text('A rather long heading for the stats', 'heading', { id: 't' }),
      ],
      {
        id: 'r',
        title: 'Body',
      },
    ),
    spacer({ id: 'p' }),
    divider({ id: 'd' }),
  ],
  { id: 'sheet' },
);

describe('DesignerOutline', () => {
  function create() {
    const fixture = TestBed.createComponent(DesignerOutline);
    fixture.componentRef.setInput('layout', layout);
    fixture.componentRef.setInput('selected', new Set(['s']));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const chosen: { id: string; add: boolean }[] = [];
    fixture.componentInstance.chosen.subscribe((c) => chosen.push(c));
    const rowOf = (id: string) =>
      root.querySelector<HTMLButtonElement>(`[data-outline-id="${id}"]`)!;
    return { root, chosen, rowOf };
  }

  it('lists the components as a tree, the chosen ones marked', () => {
    const { root, rowOf } = create();
    expect(
      [...root.querySelectorAll('[role=treeitem]')].map((i) => i.getAttribute('aria-level')),
    ).toEqual(['1', '2', '3', '3', '2', '2']);
    expect(rowOf('s').classList).toContain('selected');
    expect(rowOf('sheet').textContent).toContain('Sheet');
    expect(nodeLabel(layout.children[0], layout)).toBe('Row box: Body');
    expect(nodeLabel(text('A rather long heading for the stats', 'heading'), layout)).toBe(
      'Heading: A rather long heading f…',
    );
    expect(nodeLabel(layout.children[2], layout)).toBe('Divider');
  });

  it('chooses a component on a click (Shift or Ctrl adds it), and the next one with the arrows', () => {
    const { chosen, rowOf } = create();
    rowOf('t').click();
    rowOf('p').dispatchEvent(new MouseEvent('click', { shiftKey: true }));
    rowOf('s').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    rowOf('s').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    rowOf('sheet').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));

    expect(chosen).toEqual([
      { id: 't', add: false },
      { id: 'p', add: true },
      { id: 't', add: false },
      { id: 'r', add: false },
    ]);
  });
});
