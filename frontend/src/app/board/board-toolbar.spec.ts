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
});
