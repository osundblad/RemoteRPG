import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { foldedSections, rememberFolded, SheetSection, SHEET_FOLDS_KEY } from './sheet-section';

const KEY = 'rrpg.test.folded';

afterEach(() => {
  localStorage.removeItem(KEY);
  localStorage.removeItem(SHEET_FOLDS_KEY);
});

describe('foldedSections and rememberFolded', () => {
  it('keep the names of the folded sections as a list under a key', () => {
    expect(foldedSections(KEY)).toEqual([]);
    rememberFolded(KEY, 'stats', true);
    rememberFolded(KEY, 'gear', true);
    rememberFolded(KEY, 'stats', true);
    expect(foldedSections(KEY)).toEqual(['gear', 'stats']);
    rememberFolded(KEY, 'gear', false);
    rememberFolded(KEY, 'stats', false);
    expect(localStorage.getItem(KEY)).toBe('[]');
  });

  it('read nothing from what is not such a list', () => {
    localStorage.setItem(KEY, '{not json');
    expect(foldedSections(KEY)).toEqual([]);
    localStorage.setItem(KEY, '{"stats":true}');
    expect(foldedSections(KEY)).toEqual([]);
    localStorage.setItem(KEY, '["PC",3,null]');
    expect(foldedSections(KEY)).toEqual(['PC']);
  });
});

describe('SheetSection', () => {
  @Component({
    imports: [SheetSection],
    template: `
      <app-sheet-section heading="Stats" rememberAs="stats">
        <p class="stats">Strength</p>
      </app-sheet-section>
      <app-sheet-section heading="PCs" look="group" [rememberIn]="key" rememberAs="PC">
        <span sectionHeading class="count">PCs (2)</span>
        <label sectionActions><input type="checkbox" aria-label="Only some" /></label>
        <p class="pcs">Pip</p>
      </app-sheet-section>
      <app-sheet-section heading="Notes"><p class="notes">Hello</p></app-sheet-section>
    `,
  })
  class Host {
    readonly key = KEY;
  }

  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const section = (heading: string) =>
      [...root.querySelectorAll<HTMLElement>('app-sheet-section')].find((s) =>
        s.querySelector('button.fold')?.getAttribute('aria-label')?.endsWith(heading),
      )!;
    const arrow = (heading: string) => section(heading).querySelector<HTMLButtonElement>('.fold')!;
    const doubleClick = (target: Element) => {
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      fixture.detectChanges();
    };
    return { fixture, root, section, arrow, doubleClick };
  }

  it('folds and unfolds with the arrow after the heading, and by double-clicking the heading', () => {
    const { fixture, root, section, arrow, doubleClick } = setup();
    expect(arrow('Stats').getAttribute('aria-label')).toBe('Fold Stats');
    expect(arrow('Stats').getAttribute('aria-expanded')).toBe('true');

    arrow('Stats').click();
    fixture.detectChanges();
    expect(root.querySelector('.stats')).toBeNull();
    expect(section('Stats').classList).toContain('folded');
    expect(arrow('Stats').getAttribute('aria-label')).toBe('Unfold Stats');

    doubleClick(section('Stats').querySelector('.heading')!);
    expect(root.querySelector('.stats')).not.toBeNull();
    // Double-clicking the arrow is two clicks on it, which leave the section as it was.
    doubleClick(arrow('Stats'));
    expect(root.querySelector('.stats')).not.toBeNull();
  });

  it('remembers each section where its use says, and starts as it was left', () => {
    const first = setup();
    first.arrow('Stats').click();
    first.arrow('PCs').click();
    first.arrow('Notes').click();
    expect(foldedSections(SHEET_FOLDS_KEY)).toEqual(['stats']);
    expect(foldedSections(KEY)).toEqual(['PC']);

    const again = setup();
    expect(again.root.querySelector('.stats')).toBeNull();
    expect(again.root.querySelector('.pcs')).toBeNull();
    // Not remembered: unfolded again.
    expect(again.root.querySelector('.notes')).not.toBeNull();
  });

  it('takes a heading of its own and controls on the heading line, which a double click does not fold', () => {
    const { root, section, doubleClick } = setup();
    const pcs = section('PCs');
    expect(pcs.classList).toContain('group');
    expect(section('Stats').classList).not.toContain('group');
    expect(pcs.querySelector('.heading')?.textContent?.trim()).toBe('PCs (2)');
    expect(section('Stats').querySelector('.heading')?.textContent?.trim()).toBe('Stats');

    const box = pcs.querySelector('.section-head input[aria-label="Only some"]')!;
    doubleClick(box);
    expect(root.querySelector('.pcs')).not.toBeNull();
    doubleClick(pcs.querySelector('.count')!);
    expect(root.querySelector('.pcs')).toBeNull();
  });
});
