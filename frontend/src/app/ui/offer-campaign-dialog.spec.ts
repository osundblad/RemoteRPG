import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AcceptCampaignDialog } from './accept-campaign-dialog';
import { OfferCampaignDialog } from './offer-campaign-dialog';

function render(
  dialog: typeof OfferCampaignDialog | typeof AcceptCampaignDialog,
  inputs: Record<string, unknown>,
) {
  TestBed.resetTestingModule();
  const fixture = TestBed.createComponent<OfferCampaignDialog | AcceptCampaignDialog>(dialog);
  document.body.replaceChildren(fixture.nativeElement);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  const confirmed = vi.fn();
  const canceled = vi.fn();
  fixture.componentInstance.confirmed.subscribe(confirmed);
  fixture.componentInstance.canceled.subscribe(canceled);
  fixture.detectChanges();
  TestBed.tick();
  const el = fixture.nativeElement as HTMLElement;
  const button = (words: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === words)!;
  const text = el.textContent!.replace(/\s+/g, ' ');
  return { el, button, text, confirmed, canceled };
}

describe('OfferCampaignDialog', () => {
  it('says that nothing changes until the yes, and what the owner loses then', () => {
    const { el, button, text, confirmed, canceled } = render(OfferCampaignDialog, { name: 'Anna' });

    expect(el.querySelector('h2')?.textContent).toBe('Offer the campaign to Anna?');
    expect(text).toContain('Nothing changes until Anna says yes.');
    expect(text).toContain("can't take it back, delete it or download it");
    expect(document.activeElement).toBe(button('Cancel'));
    expect(button('Offer it').classList).toContain('primary');
    button('Offer it').click();
    expect(confirmed).toHaveBeenCalledOnce();
    button('Cancel').click();
    expect(canceled).toHaveBeenCalledOnce();
  });
});

describe('AcceptCampaignDialog', () => {
  const offer = { campaign: 'Kryptan', owner: 'Olle' };

  it('says who offers it and what one takes on, a stray Enter taking nothing', () => {
    const { el, button, text, confirmed, canceled } = render(AcceptCampaignDialog, offer);

    expect(el.querySelector('h2')?.textContent).toBe('Become the owner of Kryptan?');
    expect(text).toContain('Olle offers it to you.');
    expect(el.querySelectorAll('li')).toHaveLength(3);
    expect(text).toContain("You can't leave it without deleting it");
    // On the board it must not take the page away
    expect(el.querySelector('a')?.getAttribute('target')).toBe('_blank');
    expect(document.activeElement).toBe(button('Not now'));
    button('Become owner').click();
    expect(confirmed).toHaveBeenCalledOnce();
    button('Not now').click();
    expect(canceled).toHaveBeenCalledOnce();
  });

  it('waits while it is being accepted, and says why it failed', () => {
    const { el, button } = render(AcceptCampaignDialog, { ...offer, busy: true, error: 'Gone.' });
    expect(button('Become owner').disabled).toBe(true);
    expect(el.querySelector('[role="alert"]')?.textContent).toBe('Gone.');
  });
});
