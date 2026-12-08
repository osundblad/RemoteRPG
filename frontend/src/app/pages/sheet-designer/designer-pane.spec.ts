import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DESIGNER_LAYOUT_KEY, DesignerLayout } from './designer-layout';
import { DesignerPane } from './designer-pane';

describe('DesignerPane', () => {
  @Component({
    imports: [DesignerPane],
    template: `
      <app-designer-pane
        heading="Components"
        headingId="components-heading"
        foldKey="pane:components"
      >
        <button paneActions type="button" class="hide" (click)="hidden.set(true)">Hide</button>
        <input class="search" aria-label="Search" />
      </app-designer-pane>
    `,
  })
  class Host {
    readonly hidden = signal(false);
  }

  beforeEach(() => localStorage.removeItem(DESIGNER_LAYOUT_KEY));

  function setup() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [DesignerLayout] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const pane = root.querySelector<HTMLElement>('app-designer-pane')!;
    const arrow = pane.querySelector<HTMLButtonElement>('button.fold')!;
    const body = pane.querySelector<HTMLElement>('.body')!;
    /** A click on {@code target} as the pointer gives it: {@code detail} counts the clicks in a row (0 from the keyboard). */
    const click = (target: Element, detail = 1) => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
      fixture.detectChanges();
    };
    return { fixture, root, pane, arrow, body, click };
  }

  it('is a region named by its heading, open with its arrow saying so', () => {
    const { pane, arrow, body } = setup();
    expect(pane.getAttribute('role')).toBe('region');
    expect(pane.getAttribute('aria-labelledby')).toBe('components-heading');
    expect(pane.querySelector('h2')!.id).toBe('components-heading');
    expect(pane.querySelector('h2')!.textContent).toBe('Components');
    expect(arrow.getAttribute('aria-expanded')).toBe('true');
    expect(arrow.getAttribute('aria-label')).toBe('Fold Components');
    expect(body.hidden).toBe(false);
  });

  it('folds and unfolds with one click on the heading, keeping what is in it', () => {
    const { pane, arrow, body, click } = setup();
    const search = pane.querySelector<HTMLInputElement>('.search')!;
    search.value = 'str';
    click(pane.querySelector('h2')!);
    expect(body.hidden).toBe(true);
    expect(pane.classList).toContain('folded');
    expect(arrow.getAttribute('aria-expanded')).toBe('false');
    expect(arrow.getAttribute('aria-label')).toBe('Unfold Components');
    click(pane.querySelector('.pane-head')!);
    expect(body.hidden).toBe(false);
    expect(pane.querySelector<HTMLInputElement>('.search')).toBe(search);
    expect(search.value).toBe('str');
  });

  it('folds with its arrow, from the keyboard too, and once for a double-click', () => {
    const { arrow, body, click } = setup();
    click(arrow, 0);
    expect(body.hidden).toBe(true);
    click(arrow, 1);
    click(arrow, 2);
    expect(body.hidden).toBe(false);
  });

  it('leaves a click on the other controls of its heading to them', () => {
    const { fixture, pane, body, click } = setup();
    click(pane.querySelector('button.hide')!);
    expect(fixture.componentInstance.hidden()).toBe(true);
    expect(body.hidden).toBe(false);
  });

  it('is remembered folded with the designer’s other folds', () => {
    const first = setup();
    first.click(first.arrow);
    TestBed.tick();
    expect(JSON.parse(localStorage.getItem(DESIGNER_LAYOUT_KEY)!).groups).toEqual({
      'pane:components': false,
    });
    const again = setup();
    expect(again.body.hidden).toBe(true);
  });
});
