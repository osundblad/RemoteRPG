import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DESIGNER_LAYOUT_KEY, DESIGNER_WIDTHS, DesignerLayout } from './designer-layout';

describe('DesignerLayout', () => {
  beforeEach(() => localStorage.removeItem(DESIGNER_LAYOUT_KEY));

  function make(): DesignerLayout {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [DesignerLayout] });
    return TestBed.inject(DesignerLayout);
  }

  function stored(): Record<string, unknown> {
    TestBed.tick();
    return JSON.parse(localStorage.getItem(DESIGNER_LAYOUT_KEY) ?? '{}');
  }

  it('starts with both sidebars open at their default widths, every group as it starts', () => {
    const layout = make();
    expect(layout.leftWidth()).toBe(DESIGNER_WIDTHS.left.default);
    expect(layout.rightWidth()).toBe(DESIGNER_WIDTHS.right.default);
    expect(layout.leftOpen()).toBe(true);
    expect(layout.rightOpen()).toBe(true);
    expect(layout.isOpen('palette:Stats')).toBe(true);
    expect(layout.isOpen('properties:advanced', false)).toBe(false);
  });

  it('remembers the widths, the sidebars put away and the groups changed from how they start', () => {
    const layout = make();
    layout.leftWidth.set(300);
    layout.rightOpen.set(false);
    layout.setOpen('palette:Stats', false);
    layout.setOpen('properties:advanced', true, false);
    expect(stored()).toEqual({
      leftWidth: 300,
      rightWidth: DESIGNER_WIDTHS.right.default,
      leftOpen: true,
      rightOpen: false,
      groups: { 'palette:Stats': false, 'properties:advanced': true },
    });

    const again = make();
    expect(again.leftWidth()).toBe(300);
    expect(again.rightOpen()).toBe(false);
    expect(again.isOpen('palette:Stats')).toBe(false);
    expect(again.isOpen('properties:advanced', false)).toBe(true);

    // Back as it starts: nothing to remember for it.
    again.setOpen('palette:Stats', true);
    expect(stored()['groups']).toEqual({ 'properties:advanced': true });
  });

  it('keeps a stored width within bounds, and ignores what is not a width or a yes or no', () => {
    localStorage.setItem(
      DESIGNER_LAYOUT_KEY,
      JSON.stringify({
        leftWidth: 5000,
        rightWidth: 'wide',
        leftOpen: 'no',
        groups: { 'palette:Stats': 'folded', 'palette:Text': false },
      }),
    );
    const layout = make();
    expect(layout.leftWidth()).toBe(DESIGNER_WIDTHS.left.max);
    expect(layout.rightWidth()).toBe(DESIGNER_WIDTHS.right.default);
    expect(layout.leftOpen()).toBe(true);
    expect(layout.isOpen('palette:Stats')).toBe(true);
    expect(layout.isOpen('palette:Text')).toBe(false);
  });

  it('starts afresh from something stored that is not a layout', () => {
    localStorage.setItem(DESIGNER_LAYOUT_KEY, '[1, 2]');
    expect(make().leftWidth()).toBe(DESIGNER_WIDTHS.left.default);
    localStorage.setItem(DESIGNER_LAYOUT_KEY, '{"groups": [true]}');
    expect(make().isOpen('0')).toBe(true);
  });
});
