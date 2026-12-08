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
    expect(nodeLabel(layout.children[0], layout)).toBe('Body [Row Box]');
    expect(nodeLabel(column([spacer()], { name: 'Top', title: 'Body' }), layout)).toBe(
      'Top [Column Box]',
    );
    expect(nodeLabel(column([spacer()]), layout)).toBe('Column Box');
    expect(nodeLabel(part('field:ras'), layout)).toBe('ras');
    expect(nodeLabel(part('field:ras', { label: 'Race' }), layout)).toBe('Race [ras]');
    expect(nodeLabel({ ...layout, name: 'Whole' }, layout)).toBe('Whole [Sheet]');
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

  it('moves a component dragged onto another row before or after it, or into a box', () => {
    const fixture = TestBed.createComponent(DesignerOutline);
    fixture.componentRef.setInput('layout', layout);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const moves: unknown[] = [];
    fixture.componentInstance.moved.subscribe((m) => moves.push(m));
    const rowOf = (id: string) =>
      root.querySelector<HTMLButtonElement>(`[data-outline-id="${id}"]`)!;
    const drag = (from: string, onto: string, y: number) => {
      rowOf(onto).getBoundingClientRect = () => new DOMRect(0, 0, 100, 30);
      rowOf(from).dispatchEvent(new Event('dragstart', { bubbles: true }));
      rowOf(onto).dispatchEvent(new MouseEvent('dragover', { bubbles: true, clientY: y }));
      fixture.detectChanges();
      const marked = rowOf(onto).dataset['drop'];
      rowOf(onto).dispatchEvent(new MouseEvent('drop', { bubbles: true, clientY: y }));
      fixture.detectChanges();
      return marked;
    };

    expect(rowOf('sheet').getAttribute('draggable')).toBeNull();
    expect(drag('p', 's', 2)).toBe('before');
    expect(drag('p', 's', 28)).toBe('after');
    expect(drag('d', 'r', 15)).toBe('inside');
    expect(drag('s', 'sheet', 2)).toBe('inside');
    expect(moves).toEqual([
      { id: 'p', target: 's', place: 'before' },
      { id: 'p', target: 's', place: 'after' },
      { id: 'd', target: 'r', place: 'inside' },
      { id: 's', target: 'sheet', place: 'inside' },
    ]);
    expect(root.querySelector('[data-drop]')).toBeNull();
  });

  it('folds a box on a double-click or the left arrow, and unfolds it again', async () => {
    const fixture = TestBed.createComponent(DesignerOutline);
    fixture.componentRef.setInput('layout', layout);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const chosen: { id: string; add: boolean }[] = [];
    fixture.componentInstance.chosen.subscribe((c) => chosen.push(c));
    const rowOf = (id: string) =>
      root.querySelector<HTMLButtonElement>(`[data-outline-id="${id}"]`);
    const item = (id: string) => rowOf(id)!.closest('[role=treeitem]')!;
    const press = (id: string, key: string) => {
      rowOf(id)!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    };

    expect(item('r').getAttribute('aria-expanded')).toBe('true');
    expect(item('p').getAttribute('aria-expanded')).toBeNull(); // nothing to fold
    rowOf('r')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    expect(item('r').getAttribute('aria-expanded')).toBe('false');
    expect(rowOf('s')).toBeNull();
    expect(rowOf('r')!.querySelector('.count')?.textContent?.trim()).toBe('2');
    // The arrows skip what a folded box hides.
    press('r', 'ArrowDown');
    expect(chosen.at(-1)).toEqual({ id: 'p', add: false });

    press('r', 'ArrowRight');
    expect(rowOf('s')).not.toBeNull();
    press('r', 'ArrowLeft');
    expect(rowOf('s')).toBeNull();
    rowOf('r')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    expect(rowOf('s')).not.toBeNull();

    // A component chosen inside a folded box (on the sheet, say) unfolds it.
    press('r', 'ArrowLeft');
    fixture.componentRef.setInput('selected', new Set(['t']));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(rowOf('t')).not.toBeNull();
  });

  it('folds a box by its chevron, without choosing it, and shows each kind by its icon', () => {
    const fixture = TestBed.createComponent(DesignerOutline);
    fixture.componentRef.setInput('layout', layout);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const chosen: { id: string; add: boolean }[] = [];
    fixture.componentInstance.chosen.subscribe((c) => chosen.push(c));
    const rowOf = (id: string) =>
      root.querySelector<HTMLButtonElement>(`[data-outline-id="${id}"]`);
    const chevron = (id: string) => rowOf(id)!.querySelector<HTMLElement>('.chevron')!;

    expect(chevron('r').classList).toContain('foldable');
    expect(chevron('p').classList).not.toContain('foldable');
    expect(chevron('p').querySelector('app-icon')).toBeNull();
    chevron('r').click();
    fixture.detectChanges();
    expect(rowOf('s')).toBeNull();
    expect(chosen).toEqual([]);
    chevron('r').click();
    fixture.detectChanges();
    expect(rowOf('s')).not.toBeNull();
    // A click on the chevron of what cannot fold chooses the row, as any click on it does.
    chevron('p').click();
    expect(chosen).toEqual([{ id: 'p', add: false }]);

    // The icons, the same as the palette's: the sheet, a row box, a section, a text, a spacer, a divider.
    const icons = [...root.querySelectorAll('.row > app-icon.kind svg')].map((svg) =>
      svg.innerHTML.replace(/<!--.*?-->/g, ''),
    );
    expect(icons).toHaveLength(6);
    expect(new Set(icons).size).toBe(6);
    // A line runs down from each open box past what is in it, from under its chevron.
    const groups = [...root.querySelectorAll<HTMLElement>('ul[role=group]')];
    const guides = groups.map((g) => parseFloat(g.style.getPropertyValue('--guide')));
    expect(guides[0]).toBeCloseTo(0.7);
    expect(guides[1]).toBeCloseTo(1.6);
  });
});
