import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TurnNotice } from './turn-notice';

describe('TurnNotice', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.title = '';
  });

  function setup(kind: 'turn' | 'next' | null, name = 'Hero') {
    const fixture = TestBed.createComponent(TurnNotice);
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('name', name);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it("tells a player it is their turn, with End turn, or that they're next", () => {
    const { fixture, root } = setup('turn');
    const ended = vi.fn();
    fixture.componentInstance.endTurn.subscribe(ended);

    expect(root.textContent).toContain('Your turn: Hero');
    (root.querySelector('button') as HTMLButtonElement).click();
    expect(ended).toHaveBeenCalled();

    fixture.componentRef.setInput('kind', 'next');
    fixture.detectChanges();
    expect(root.textContent?.trim()).toBe("You're next: Hero");
    expect(root.querySelector('button')).toBeNull();

    fixture.componentRef.setInput('kind', null);
    fixture.detectChanges();
    expect(root.textContent?.trim()).toBe('');
  });

  it("says on a player's turn that the GM has paused their moves, so they know why their PC stays put", () => {
    const { fixture, root } = setup('turn');
    expect(root.querySelector('.paused')).toBeNull();

    fixture.componentRef.setInput('paused', true);
    fixture.detectChanges();
    expect(root.querySelector('.paused')?.textContent?.trim()).toBe('Moving is paused by the GM');
  });

  it("puts the turn in the tab's title while another tab is shown", () => {
    document.title = 'Campaign';
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const { fixture } = setup('turn');
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    expect(document.title).toBe('Your turn · Campaign');

    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    expect(document.title).toBe('Campaign');

    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    fixture.destroy();
    expect(document.title).toBe('Campaign');
  });
});
