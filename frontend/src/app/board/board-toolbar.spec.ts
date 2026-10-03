import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BoardToolbar } from './board-toolbar';

describe('BoardToolbar', () => {
  function create(
    isGm: boolean,
    fogEnabled: boolean,
    drawings: { all: boolean; players: boolean } = { all: false, players: false },
    canDraw = true,
  ) {
    const fixture = TestBed.createComponent(BoardToolbar);
    fixture.componentRef.setInput('isGm', isGm);
    fixture.componentRef.setInput('fogEnabled', fogEnabled);
    fixture.componentRef.setInput('canDraw', canDraw);
    fixture.componentRef.setInput('hasDrawings', drawings.all);
    fixture.componentRef.setInput('hasPlayerDrawings', drawings.players);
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

  const labelled = (buttons: HTMLButtonElement[], text: string) =>
    buttons.find((b) => b.textContent?.trim() === text);

  it('keeps the drawing tools in a fold and offers walls, doors and secret doors', () => {
    const { fixture } = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    const headings = [...root.querySelectorAll('summary')].map((s) => s.textContent?.trim());
    expect(headings).toEqual(['Drawing', 'Walls and doors']);

    const drawing = root.querySelectorAll('details')[0];
    expect([...drawing.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
      'Draw',
      'Erase',
      'Clear player drawings',
      'Clear all drawings',
    ]);

    const secret = [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Secret door',
    ) as HTMLButtonElement;
    secret.click();
    expect(fixture.componentInstance.tool()).toBe('secret');
  });

  it('lets players draw, erase and clear player drawings, but nothing else', () => {
    const { fixture, buttons } = create(false, false);
    const root = fixture.nativeElement as HTMLElement;

    expect([...root.querySelectorAll('summary')].map((s) => s.textContent?.trim())).toEqual([
      'Drawing',
    ]);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      'Move',
      'Draw',
      'Erase',
      'Clear player drawings',
      'Fit view',
    ]);
  });

  it('greys out the clear buttons when there is nothing they could clear', () => {
    const none = create(true, false, { all: false, players: false }).buttons;
    expect(labelled(none, 'Clear player drawings')?.disabled).toBe(true);
    expect(labelled(none, 'Clear all drawings')?.disabled).toBe(true);

    // Only GM drawings: the player button has nothing to do, the GM button does.
    const gmOnly = create(true, false, { all: true, players: false }).buttons;
    expect(labelled(gmOnly, 'Clear player drawings')?.disabled).toBe(true);
    expect(labelled(gmOnly, 'Clear all drawings')?.disabled).toBe(false);

    const mixed = create(true, false, { all: true, players: true }).buttons;
    expect(labelled(mixed, 'Clear player drawings')?.disabled).toBe(false);
    expect(labelled(mixed, 'Clear all drawings')?.disabled).toBe(false);

    expect(
      labelled(create(false, false, { all: true, players: false }).buttons, 'Clear player drawings')
        ?.disabled,
    ).toBe(true);
  });

  it('asks for the two kinds of clearing separately', () => {
    const { fixture, buttons } = create(true, false, { all: true, players: true });
    const asked: string[] = [];
    fixture.componentInstance.clearPlayerDrawings.subscribe(() => asked.push('players'));
    fixture.componentInstance.clearAllDrawings.subscribe(() => asked.push('all'));

    labelled(buttons, 'Clear player drawings')!.click();
    labelled(buttons, 'Clear all drawings')!.click();

    expect(asked).toEqual(['players', 'all']);
  });

  it('shows players no GM controls', () => {
    const { fixture } = create(false, false);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('details')).toHaveLength(1);
  });

  it('hides the drawing tools from players until the GM allows drawing', () => {
    const noDrawing = create(false, false, { all: false, players: false }, false);
    expect(noDrawing.fixture.nativeElement.querySelectorAll('details')).toHaveLength(0);
    expect(noDrawing.buttons.map((b) => b.textContent?.trim())).toEqual(['Move', 'Fit view']);

    expect(create(false, false, { all: false, players: false }, true).buttons).toHaveLength(5);
  });
});
