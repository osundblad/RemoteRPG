import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardToolbar } from '../../board/board-toolbar';
import { SidePanel } from '../../board/panels/side-panel';
import { PANEL_WIDTHS, PanelLayout, RESIZER_WIDTH } from './panel-layout';

/** A panel whose dock is open or not, as the test says. */
function panel<T>(open: boolean) {
  const shown = signal(open);
  const dock = { open: shown, shown: () => null, hide: vi.fn(), unhide: vi.fn() };
  return { panel: { dock } as unknown as T, open: shown };
}

describe('PanelLayout', () => {
  const make = (toolbar?: BoardToolbar, sidePanel?: SidePanel) =>
    TestBed.runInInjectionContext(
      () =>
        new PanelLayout(
          signal<BoardToolbar | undefined>(toolbar),
          signal<SidePanel | undefined>(sidePanel),
        ),
    );

  afterEach(() => localStorage.clear());

  it('starts at the widths remembered, kept within their bounds, or at the defaults', () => {
    localStorage.setItem('rrpg.panelWidths', JSON.stringify({ toolbar: 9999, sidePanel: 'wide' }));

    const layout = make();

    expect(layout.toolbarWidth()).toBe(PANEL_WIDTHS.toolbar.max);
    expect(layout.sidePanelWidth()).toBe(PANEL_WIDTHS.sidePanel.default);
  });

  it('remembers the widths dragged, for the next page load', () => {
    const layout = make();
    layout.toolbarWidth.set(400);
    layout.sidePanelWidth.set(300);
    TestBed.tick();

    const again = make();
    expect(again.toolbarWidth()).toBe(400);
    expect(again.sidePanelWidth()).toBe(300);
  });

  it('keeps the tools panel at the width dragged, whichever section it shows (Sheet too)', () => {
    // The wider sheet width of before is no longer read.
    localStorage.setItem('rrpg.panelWidths', JSON.stringify({ toolbar: 180, sheet: 420 }));

    expect(make().toolbarWidth()).toBe(180);
  });

  it('says how far the open panels, with their handles, lie over the board', () => {
    const tools = panel<BoardToolbar>(true);
    const side = panel<SidePanel>(false);
    const layout = make(tools.panel, side.panel);
    layout.toolbarWidth.set(200);

    expect(layout.covered()).toEqual({ left: 200 + RESIZER_WIDTH, right: 0 });

    side.open.set(true);
    tools.open.set(false);
    expect(layout.covered()).toEqual({
      left: 0,
      right: PANEL_WIDTHS.sidePanel.default + RESIZER_WIDTH,
    });
  });

  it('covers nothing before the panels are there', () => {
    expect(make().covered()).toEqual({ left: 0, right: 0 });
  });
});
