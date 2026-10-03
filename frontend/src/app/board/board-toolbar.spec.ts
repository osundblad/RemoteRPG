import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BoardToolbar } from './board-toolbar';

describe('BoardToolbar', () => {
  function create(isGm: boolean, fogEnabled: boolean) {
    const fixture = TestBed.createComponent(BoardToolbar);
    fixture.componentRef.setInput('isGm', isGm);
    fixture.componentRef.setInput('fogEnabled', fogEnabled);
    fixture.detectChanges();
    const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
    return { fixture, buttons: buttons as HTMLButtonElement[] };
  }

  it('puts the recalculate button right below Move, and only for the GM', () => {
    const { buttons } = create(true, true);
    expect(buttons[0].textContent).toContain('Move');
    expect(buttons[1].textContent).toContain('Update fog');
    expect(create(false, true).buttons.some((b) => b.textContent?.includes('Update fog'))).toBe(
      false,
    );
  });

  it('is disabled without fog of war and asks for a recalculation when pressed', () => {
    expect(create(true, false).buttons[1].disabled).toBe(true);

    const { fixture, buttons } = create(true, true);
    let requests = 0;
    fixture.componentInstance.recalculateFog.subscribe(() => requests++);
    buttons[1].click();
    expect(requests).toBe(1);
  });

  it('keeps the drawing tools in a fold and offers walls, doors and secret doors', () => {
    const { fixture } = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    const headings = [...root.querySelectorAll('summary')].map((s) => s.textContent?.trim());
    expect(headings).toEqual(['Drawing', 'Walls and doors']);

    const drawing = root.querySelectorAll('details')[0];
    expect([...drawing.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
      'Draw',
      'Erase',
      'Clear drawing',
    ]);

    const secret = [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Secret door',
    ) as HTMLButtonElement;
    secret.click();
    expect(fixture.componentInstance.tool()).toBe('secret');
  });

  it('shows players no fold sections', () => {
    const { fixture } = create(false, false);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('details')).toHaveLength(0);
  });
});
