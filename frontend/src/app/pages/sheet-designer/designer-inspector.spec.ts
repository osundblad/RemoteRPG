import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SheetLayoutNode } from '../../core/models';
import { column, part, row, text } from '../../core/sheet-layout';
import { DesignerInspector } from './designer-inspector';

describe('DesignerInspector', () => {
  function create(
    node: SheetLayoutNode | null,
    parent: 'row' | 'column' | null = 'column',
    more = {},
  ) {
    const fixture = TestBed.createComponent(DesignerInspector);
    fixture.componentRef.setInput('node', node);
    fixture.componentRef.setInput('parent', parent);
    for (const [key, value] of Object.entries(more)) {
      fixture.componentRef.setInput(key, value);
    }
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const changes: Record<string, unknown>[] = [];
    const orders: string[][] = [];
    let grouped = 0;
    let ungrouped = 0;
    fixture.componentInstance.attributesChange.subscribe((c) => changes.push(c));
    fixture.componentInstance.statOrder.subscribe((o) => orders.push(o));
    fixture.componentInstance.group.subscribe(() => grouped++);
    fixture.componentInstance.ungroup.subscribe(() => ungrouped++);
    const field = (label: string) =>
      [...root.querySelectorAll('label')]
        .find((l) => l.textContent?.trim().startsWith(label))
        ?.querySelector<HTMLInputElement>('select, input, textarea') ?? null;
    const set = (label: string, value: string) => {
      const f = field(label)!;
      if (f.type === 'checkbox') {
        f.checked = value === 'true';
      } else {
        f.value = value;
      }
      f.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    return {
      fixture,
      root,
      field,
      set,
      changes,
      orders,
      grouped: () => grouped,
      ungrouped: () => ungrouped,
    };
  }

  it('sets the width, weight, wrapping point and height of a component in a row', () => {
    const { set, changes, field } = create(part('stats', { id: 's' }), 'row');
    set('Weight', '4');
    set('Wraps below', '150');
    set('Width', 'fixed');
    set('Height', 'fill');
    set('Height', 'fixed');
    set('Width', 'content');
    set('Wraps below', '');

    expect(changes).toEqual([
      { weight: 4 },
      { minWidth: 150 },
      { width: { mode: 'fixed', value: 240 }, weight: null },
      { height: { mode: 'fill' } },
      { height: { mode: 'fixed', value: 200 } },
      { width: { mode: 'content' }, weight: null },
      { minWidth: null },
    ]);
    expect(field('Weight')).not.toBeNull();
  });

  it("tells a filling part's share of its row, and nothing of it when its width is fixed", () => {
    const shared = create(part('stats', { id: 's', weight: 2 }), 'row', {
      share: { weight: 2, total: 3 },
    });
    expect(shared.root.querySelector('.share')?.textContent).toContain(
      "2 of the row's 3 shares (67%)",
    );
    const fixed = create(part('stats', { id: 's', width: { mode: 'fixed', value: 200 } }), 'row', {
      share: null,
    });
    expect(fixed.root.querySelector('.share')).toBeNull();
  });

  it('has no wrapping point to set in a row that does not wrap, saying its parts share it', () => {
    const { field, root } = create(part('stats', { id: 's' }), 'row', {
      parentWraps: false,
      share: { weight: 1, total: 6 },
    });
    expect(field('Wraps below')?.disabled).toBe(true);
    expect(root.querySelector('.share')?.textContent).toContain('does not wrap');
    expect(root.querySelector('.share')?.textContent).not.toContain('Wraps below');

    const wrapping = create(part('stats', { id: 's' }), 'row', {
      share: { weight: 1, total: 6 },
    });
    expect(wrapping.field('Wraps below')?.disabled).toBe(false);
    expect(wrapping.root.querySelector('.share')?.textContent).toContain('Wraps below');
  });

  it('keeps typed pixels in bounds, and has no weight in a column', () => {
    const { set, changes, field, root } = create(
      part('stats', { id: 's', width: { mode: 'fixed', value: 300 } }),
      'column',
    );
    set('Pixels', '99999');
    set('Pixels', '');
    expect(changes).toEqual([{ width: { mode: 'fixed', value: 1600 } }]);
    expect(field('Weight')).toBeNull();
    expect(root.textContent).toContain('weights work in rows');
  });

  it('says under the choice of a column or a row what it means', () => {
    const hintOf = (box: ReturnType<typeof create>) =>
      box.field('Components')!.closest('label')!.nextElementSibling?.textContent ?? '';
    const sideways = create(row([], { id: 'r' }));
    const options = [...sideways.field('Components')!.querySelectorAll('option')].map((o) =>
      o.textContent?.trim(),
    );
    expect(options).toEqual(['In a Column', 'In a Row']);
    expect(hintOf(sideways)).toContain('Side by side');
    expect(hintOf(create(column([], { id: 'c' })))).toContain('One below the other');
  });

  it("sets a box's components, name, title, frame, gap, alignment and wrapping, and ungroups it", () => {
    const { set, changes, root, ungrouped } = create(row([], { id: 'r' }));
    set('Components', 'column');
    set('Name', ' Top ');
    set('Name', '  ');
    set('Title', ' Body ');
    set('Frame', 'line');
    set('Gap', 'normal');
    set('Align', 'stretch');
    set('Wrap', 'false');
    root.querySelector<HTMLButtonElement>('fieldset:last-of-type button')!.click();

    expect(changes).toEqual([
      { orientation: 'column' },
      { name: 'Top' },
      { name: null },
      { title: 'Body' },
      { frame: 'line' },
      { gap: null },
      { align: 'stretch' },
      { wrap: false },
    ]);
    expect(ungrouped()).toBe(1);
  });

  it("sets a part's columns and its title, and reorders the stats", () => {
    const { set, changes, root, orders, field } = create(part('stats', { id: 's' }), 'column', {
      stats: ['STR', 'DEX'],
    });
    set('Columns', '2');
    set('Columns', '0');
    set('Leave the title out', 'true');
    expect(changes).toEqual([{ columns: 2 }, { columns: null }, { hideTitle: true }]);

    root
      .querySelector<HTMLElement>('ul.order [data-reorder-handle]')!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }),
      );
    expect(orders).toEqual([['DEX', 'STR']]);

    const single = create(part('stat:STR', { id: 'one' }));
    expect(single.field('Columns')).toBeNull();
    expect(single.field('Leave the title out')).toBeNull();
    expect(field('Columns')).not.toBeNull();
  });

  it("sets a derived value's or attribute's display name and where its value is", () => {
    const { set, changes, field } = create(part('field:ras', { id: 'r' }), 'column', {
      defaultName: 'Ras',
    });
    expect(field('Display name')?.placeholder).toBe('Ras');
    expect(field('Display name')?.maxLength).toBe(40);
    expect(field('Value')?.value).toBe('right');
    set('Display name', ' Race ');
    set('Display name', '  ');
    set('Value', 'below');
    set('Value', 'right');
    expect(changes).toEqual([
      { label: 'Race' },
      { label: null },
      { valueAlign: 'below' },
      { valueAlign: null },
    ]);

    const value = create(part('value:Move', { id: 'm', label: 'Speed', valueAlign: 'left' }));
    expect(value.field('Display name')?.value).toBe('Speed');
    expect(value.field('Value')?.value).toBe('left');
    for (const other of ['stats', 'stat:STR', 'hp:total', 'fields']) {
      const without = create(part(other, { id: 'o' }));
      expect(without.field('Display name')).toBeNull();
      expect(without.field('Value')).toBeNull();
    }
  });

  it("sets a text's words and style, ignoring empty words", () => {
    const { set, changes } = create(text('Hi', 'label', { id: 't' }));
    set('Style', 'heading');
    set('Text', '  Arms  ');
    set('Text', '   ');
    expect(changes).toEqual([{ style: 'heading' }, { text: 'Arms' }]);
  });

  it('shows no layout for the sheet itself, and offers to group several chosen components', () => {
    const sheet = create(column([], { id: 'sheet' }), null, { isSheet: true });
    expect(sheet.field('Width')).toBeNull();
    expect(sheet.root.textContent).not.toContain('Ungroup');

    const many = create(null, null, { count: 2, canGroup: true });
    many.root.querySelector<HTMLButtonElement>('button')!.click();
    expect(many.grouped()).toBe(1);
    const apart = create(null, null, { count: 2, canGroup: false });
    expect(apart.root.textContent).toContain('Only components in the same box');
    expect(create(null, null).root.textContent).toContain('Choose a component');
  });
});
