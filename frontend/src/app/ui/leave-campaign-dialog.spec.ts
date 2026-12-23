import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { LeaveCampaignDialog } from './leave-campaign-dialog';

function render(inputs: Record<string, unknown> = {}) {
  TestBed.resetTestingModule();
  const fixture = TestBed.createComponent(LeaveCampaignDialog);
  document.body.replaceChildren(fixture.nativeElement);
  for (const [name, value] of Object.entries({ name: 'Kryptan', ...inputs })) {
    fixture.componentRef.setInput(name, value);
  }
  const confirmed = vi.fn();
  fixture.componentInstance.confirmed.subscribe(confirmed);
  fixture.detectChanges();
  TestBed.tick();
  const el = fixture.nativeElement as HTMLElement;
  const button = (words: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === words)!;
  const back = el.querySelector('.back')?.textContent?.replace(/\s+/g, ' ').trim();
  return { el, button, back, confirmed };
}

describe('LeaveCampaignDialog', () => {
  it('says what leaving means and points to archiving, with Cancel in focus', () => {
    const { el, button, back, confirmed } = render();

    expect(el.querySelector('h2')?.textContent).toBe('Leave Kryptan?');
    expect(back).toBe(
      'To come back you need a new invitation, and the Game Master must give you your characters again.',
    );
    expect(el.querySelector('.hint')?.textContent).toContain('Archive it instead.');
    expect(document.activeElement).toBe(button('Cancel'));
    button('Leave campaign').click();
    expect(confirmed).toHaveBeenCalledOnce();
  });

  it('tells a Game Master and a guest what they lose', () => {
    expect(render({ gameMaster: true }).back).toContain('make you a Game Master again.');
    expect(render({ guest: true }).back).toContain('Your rejoin link stops working.');
  });

  it('waits while leaving, and says why it failed', () => {
    const { el, button } = render({ busy: true, error: 'Try again.' });
    expect(button('Leave campaign').disabled).toBe(true);
    expect(el.querySelector('[role="alert"]')?.textContent).toBe('Try again.');
  });
});
