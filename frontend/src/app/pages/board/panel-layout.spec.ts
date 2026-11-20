import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { BoardToolbar } from '../../board/board-toolbar';
import { SidePanel } from '../../board/panels/side-panel';
import { PANEL_WIDTHS, PanelLayout } from './panel-layout';

describe('PanelLayout', () => {
  const make = () =>
    TestBed.runInInjectionContext(
      () =>
        new PanelLayout(
          signal<BoardToolbar | undefined>(undefined),
          signal<SidePanel | undefined>(undefined),
        ),
    );

  afterEach(() => localStorage.clear());

  it('starts at the widths remembered, kept within their bounds, or at the defaults', () => {
    localStorage.setItem('rrpg.panelWidths', JSON.stringify({ toolbar: 9999, sidePanel: 'wide' }));

    const layout = make();

    expect(layout.toolbarWidth()).toBe(PANEL_WIDTHS.toolbar.max);
    expect(layout.sidePanelWidth()).toBe(PANEL_WIDTHS.sidePanel.default);
    expect(layout.sheetWidth()).toBe(PANEL_WIDTHS.sheet.default);
  });

  it('remembers the widths dragged, for the next page load', () => {
    const layout = make();
    layout.sheetWidth.set(400);
    TestBed.tick();

    expect(make().sheetWidth()).toBe(400);
  });

  it('shows no sheet while there is no tools panel', () => {
    expect(make().showingSheet()).toBe(false);
  });
});
