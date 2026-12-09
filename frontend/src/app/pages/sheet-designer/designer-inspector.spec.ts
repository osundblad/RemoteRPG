import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { SheetLayoutNode } from '../../core/models';
import { column, part, row, spacer, text } from '../../core/sheet-layout';
import { DesignerInspector } from './designer-inspector';
import { DESIGNER_LAYOUT_KEY, DesignerLayout } from './designer-layout';

describe('DesignerInspector', () => {
  beforeEach(() => {
    localStorage.removeItem(DESIGNER_LAYOUT_KEY);
    TestBed.configureTestingModule({ providers: [DesignerLayout] });
  });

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
    fixture.componentInstance.attributesChange.subscribe((c) => changes.push(c));
    fixture.componentInstance.statOrder.subscribe((o) => orders.push(o));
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
    /** The segmented setting of that name, its choices by their accessible names. */
    const segments = (setting: string) =>
      root.querySelector<HTMLElement>(`[role=radiogroup][aria-label="${setting}"]`);
    const picked = (setting: string) =>
      [...(segments(setting)?.querySelectorAll<HTMLInputElement>('input') ?? [])]
        .find((i) => i.checked)
        ?.getAttribute('aria-label') ?? null;
    const pick = (setting: string, choice: string) => {
      segments(setting)!
        .querySelector<HTMLInputElement>(`input[aria-label="${choice}"]`)!
        .dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const groups = () =>
      [...root.querySelectorAll<HTMLDetailsElement>('details.group')].map(
        (d) => `${d.querySelector('summary')?.textContent?.trim()}${d.open ? '' : ' (folded)'}`,
      );
    return { fixture, root, field, set, segments, picked, pick, groups, changes, orders };
  }

  it('puts the settings in groups, from the most used to Advanced, which starts folded', () => {
    expect(create(row([], { id: 'r' }), 'row').groups()).toEqual([
      'Layout',
      'Arrangement',
      'Appearance',
      'Advanced (folded)',
    ]);
    // Only the groups with something to set: a spacer in a column has only its layout.
    expect(create(spacer({ id: 'g' })).groups()).toEqual(['Layout']);
    expect(create(text('Hi', 'label', { id: 't' })).groups()).toEqual(['Layout', 'Appearance']);
  });

  it('remembers a group folded or opened, for the next component', () => {
    const first = create(part('stats', { id: 's' }), 'row');
    const [layout, , advanced] = first.root.querySelectorAll<HTMLDetailsElement>('details.group');
    layout.open = false;
    layout.dispatchEvent(new Event('toggle'));
    advanced.open = true;
    advanced.dispatchEvent(new Event('toggle'));

    expect(create(part('weapons', { id: 'w' }), 'row').groups()).toEqual([
      'Layout (folded)',
      'Appearance',
      'Advanced',
    ]);
    expect(TestBed.inject(DesignerLayout).isOpen('properties:advanced', false)).toBe(true);
  });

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
    expect(fixed.field('Weight')?.disabled).toBe(true);
    expect(fixed.field('Weight')?.title).toContain('this one does not fill');
  });

  it('has no wrapping point to set in a row that does not wrap, its tip saying its parts share it', () => {
    const { field, root } = create(part('stats', { id: 's' }), 'row', {
      parentWraps: false,
      share: { weight: 1, total: 6 },
    });
    expect(field('Wraps below')?.disabled).toBe(true);
    const tip = root.querySelector('.share app-info-tip')!;
    expect(tip.getAttribute('title')).toContain('does not wrap');
    expect(tip.getAttribute('title')).not.toContain('Wraps below');

    const wrapping = create(part('stats', { id: 's' }), 'row', {
      share: { weight: 1, total: 6 },
    });
    expect(wrapping.field('Wraps below')?.disabled).toBe(false);
    expect(wrapping.root.querySelector('.share app-info-tip')?.getAttribute('title')).toContain(
      'Wraps below',
    );
  });

  it('keeps typed pixels in bounds, and has no weight in a column, as its tip says', () => {
    const { set, changes, field, root } = create(
      part('stats', { id: 's', width: { mode: 'fixed', value: 300 } }),
      'column',
    );
    set('Pixels', '99999');
    set('Pixels', '');
    expect(changes).toEqual([{ width: { mode: 'fixed', value: 1600 } }]);
    expect(field('Weight')).toBeNull();
    expect(root.querySelector('#inspector-width')?.textContent).toContain('weights work in rows');
  });

  it("sets a box's direction, gap, alignment and wrapping, its title and frame, and its name", () => {
    const { set, pick, picked, segments, changes } = create(row([], { id: 'r' }));
    expect(picked('Components')).toBe('In a row');
    expect(picked('Gap')).toBe('Normal');
    expect(picked('Frame')).toBe('None');
    // The ends of a row's alignment are its top and bottom.
    expect(
      [...segments('Align')!.querySelectorAll('input')].map((i) => i.getAttribute('aria-label')),
    ).toEqual(['Top', 'Center', 'Bottom', 'Stretch']);

    pick('Components', 'In a column');
    pick('Gap', 'Large');
    pick('Gap', 'Normal');
    pick('Align', 'Stretch');
    set('Wrap', 'false');
    set('Title', ' Body ');
    pick('Frame', 'Line');
    set('Name', ' Top ');
    set('Name', '  ');

    expect(changes).toEqual([
      { orientation: 'column' },
      { gap: 'large' },
      { gap: null },
      { align: 'stretch' },
      { wrap: false },
      { title: 'Body' },
      { frame: 'line' },
      { name: 'Top' },
      { name: null },
    ]);
  });

  it("names a column's alignment by its left and right", () => {
    const { segments } = create(column([], { id: 'c' }));
    expect(
      [...segments('Align')!.querySelectorAll('input')].map((i) => i.getAttribute('aria-label')),
    ).toEqual(['Left', 'Center', 'Right', 'Stretch']);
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
    const { set, pick, picked, changes, field } = create(part('field:ras', { id: 'r' }), 'column', {
      defaultName: 'Ras',
    });
    expect(field('Display name')?.placeholder).toBe('Ras');
    expect(field('Display name')?.maxLength).toBe(40);
    expect(picked('Value')).toBe('Right');
    set('Display name', ' Race ');
    set('Display name', '  ');
    pick('Value', 'Below');
    pick('Value', 'Right');
    expect(changes).toEqual([
      { label: 'Race' },
      { label: null },
      { valueAlign: 'below' },
      { valueAlign: null },
    ]);

    const value = create(part('value:Move', { id: 'm', label: 'Speed', valueAlign: 'left' }));
    expect(value.field('Display name')?.value).toBe('Speed');
    expect(value.picked('Value')).toBe('Left');
    for (const other of ['stats', 'stat:STR', 'hp:total', 'fields']) {
      const without = create(part(other, { id: 'o' }));
      expect(without.field('Display name')).toBeNull();
      expect(without.segments('Value')).toBeNull();
    }
  });

  it("gives the stats a look, and the parts with changed values their way of showing them, the campaign's until chosen", () => {
    const { pick, picked, changes, fixture, root } = create(part('stats', { id: 's' }), 'column', {
      campaignStyle: 'DELTA',
    });
    const styles = (r: HTMLElement) => [
      ...r.querySelectorAll<HTMLInputElement>('app-modifier-style-picker input[type=radio]'),
    ];
    const chosen = (r: HTMLElement) => styles(r).find((i) => i.checked)?.value ?? null;
    expect(picked('Look')).toBe('Boxes');
    expect(chosen(root)).toBe('DELTA');
    pick('Look', 'Rows');
    pick('Look', 'Boxes');
    styles(root)
      .find((i) => i.value === 'STRUCK')!
      .dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(changes).toEqual([{ look: 'rows' }, { look: null }, { modifierStyle: 'STRUCK' }]);

    const own = create(
      part('stat:STR', { id: 'x', look: 'compact', modifierStyle: 'CHEVRON' }),
      'column',
      { campaignStyle: 'DELTA' },
    );
    expect(own.picked('Look')).toBe('Compact');
    // Compact stats flow inline: no columns to set.
    expect(own.field('Columns')).toBeNull();
    expect(create(part('stats', { id: 'c', look: 'compact' })).field('Columns')).toBeNull();
    expect(create(part('stats', { id: 'r', look: 'rows' })).field('Columns')).not.toBeNull();
    expect(chosen(own.root)).toBe('CHEVRON');
    for (const changing of ['skills', 'skills:Magic', 'weapons']) {
      const other = create(part(changing, { id: 'o' }));
      expect(other.segments('Look')).toBeNull();
      expect(chosen(other.root)).toBe('CHEVRON');
    }
    for (const plain of ['value:Move', 'field:race', 'description']) {
      const other = create(part(plain, { id: 'o' }));
      expect(other.segments('Look')).toBeNull();
      expect(styles(other.root)).toEqual([]);
    }
  });

  it('gives the hit points, an HP row, the attributes and the gear looks of their own, the usual one first', () => {
    const looks = (name: string, attributes = {}) => {
      const made = create(part(name, { id: 'l', ...attributes }));
      const options = [...made.segments('Look')!.querySelectorAll('label.segment')].map((l) =>
        l.textContent?.trim(),
      );
      return { options, picked: made.picked('Look'), made };
    };
    expect(looks('hp').options).toEqual(['Table', 'Bars', 'Compact', 'Boxes']);
    expect(looks('hp').picked).toBe('Table');
    expect(looks('hp:total', { look: 'bars' }).picked).toBe('Bars');
    expect(looks('fields').options).toEqual(['Side by side', 'List', 'Boxes']);
    expect(looks('gear').options).toEqual(['List', 'Names', 'Chips']);

    // Picking the usual look stores none.
    const { made } = looks('gear');
    made.pick('Look', 'Chips');
    made.pick('Look', 'List');
    expect(made.changes).toEqual([{ look: 'chips' }, { look: null }]);

    // Chips flow inline: no columns to set; the other looks of the gear keep them.
    expect(looks('gear', { look: 'chips' }).made.field('Columns')).toBeNull();
    expect(looks('gear', { look: 'names' }).made.field('Columns')).not.toBeNull();
  });

  it("sets a text's words and style, ignoring empty words", () => {
    const { set, pick, picked, changes } = create(text('Hi', 'label', { id: 't' }));
    expect(picked('Style')).toBe('Label');
    pick('Style', 'Heading');
    set('Text', '  Arms  ');
    set('Text', '   ');
    expect(changes).toEqual([{ style: 'heading' }, { text: 'Arms' }]);
  });

  it('shows no layout and no name for the sheet itself, and asks for one of several chosen', () => {
    const sheet = create(column([], { id: 'sheet' }), null, { isSheet: true });
    expect(sheet.field('Width')).toBeNull();
    expect(sheet.field('Name')).toBeNull();
    expect(sheet.groups()).toEqual(['Arrangement', 'Appearance']);

    const many = create(null, null, { count: 2, canGroup: true });
    expect(many.root.textContent).toContain('Choose one component');
    expect(many.root.textContent).not.toContain('Only components in the same box');
    const apart = create(null, null, { count: 2, canGroup: false });
    expect(apart.root.textContent).toContain('Only components in the same box');
    expect(create(null, null).root.textContent).toContain('Choose a component');
  });
});
