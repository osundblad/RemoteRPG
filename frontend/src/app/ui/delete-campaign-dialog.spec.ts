import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { STOCKHOLM_CLOCK } from '../../testing/schedule';
import { CampaignDeletionPreview } from '../core/models';
import { VIEWER_CLOCK } from '../core/session-times';
import { DeleteCampaignDialog } from './delete-campaign-dialog';

const EMPTY: CampaignDeletionPreview = { name: 'Kryptan', others: [], nextSession: null };
const people = (...names: string[]) => names.map((name) => ({ name, onBoard: false }));

function render(preview: CampaignDeletionPreview | null, inputs: Record<string, unknown> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: VIEWER_CLOCK, useValue: STOCKHOLM_CLOCK }],
  });
  const fixture = TestBed.createComponent(DeleteCampaignDialog);
  document.body.replaceChildren(fixture.nativeElement);
  for (const [name, value] of Object.entries({ name: 'Kryptan', preview, ...inputs })) {
    fixture.componentRef.setInput(name, value);
  }
  const confirmed = vi.fn();
  const canceled = vi.fn();
  fixture.componentInstance.confirmed.subscribe(confirmed);
  fixture.componentInstance.canceled.subscribe(canceled);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = (words: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === words);
  const field = () => el.querySelector<HTMLInputElement>('input[name="confirmDelete"]');
  const type = (text: string) => {
    field()!.value = text;
    field()!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const text = (selector: string) =>
    el.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  return { fixture, el, button, field, type, text, confirmed, canceled };
}

describe('DeleteCampaignDialog', () => {
  it('asks only for the button for a campaign nobody else is in, with Cancel in focus', () => {
    const { el, button, field, text, confirmed } = render(EMPTY);

    expect(text('h2')).toBe('Delete Kryptan?');
    expect(text('p')).toContain('This cannot be undone.');
    expect(el.querySelector('ul, .hand-over, .current, a')).toBeNull();
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(button('Cancel'));
    button('Delete campaign')!.click();
    expect(confirmed).toHaveBeenCalledOnce();
  });

  it('asks to type "delete", in any case, when others are in it, whatever its name', () => {
    const { button, field, type, confirmed } = render({ ...EMPTY, others: people('Alice') });

    expect(document.activeElement).toBe(field());
    expect(button('Delete campaign')!.disabled).toBe(true);
    type('Kryptan');
    expect(button('Delete campaign')!.disabled).toBe(true);
    type(' Delete ');
    expect(button('Delete campaign')!.disabled).toBe(false);
    button('Delete campaign')!.click();
    expect(confirmed).toHaveBeenCalledOnce();
  });

  it('is closed by a click outside only while nothing is to be typed', () => {
    const typed = render({ ...EMPTY, others: people('Alice') });
    typed.el.querySelector<HTMLElement>('.backdrop')!.click();
    expect(typed.canceled).not.toHaveBeenCalled();

    const plain = render(EMPTY);
    plain.el.querySelector<HTMLElement>('.backdrop')!.click();
    expect(plain.canceled).toHaveBeenCalledOnce();
  });

  it('names who loses it and who is on the board now', () => {
    const one = render({ ...EMPTY, others: [{ name: 'Alice', onBoard: true }] });
    expect(one.text('.others')).toBe(
      '1 other person is in it, and loses it too: Alice. Alice is on the board now.',
    );

    const more = render({
      ...EMPTY,
      others: [
        { name: 'Alice', onBoard: true },
        { name: 'Bo', onBoard: false },
        { name: 'Cleo', onBoard: true },
      ],
    });
    expect(more.text('.others')).toBe(
      '3 others are in it, and lose it too: Alice, Bo and Cleo. Alice and Cleo are on the board now.',
    );
  });

  it('counts the people past the first five', () => {
    const { text } = render({ ...EMPTY, others: people('A', 'B', 'C', 'D', 'E', 'F', 'G') });
    expect(text('.others')).toBe('7 others are in it, and lose it too: A, B, C, D, E and 2 more.');
  });

  it("says the planned session that goes too, in the viewer's time", () => {
    const { text } = render({ ...EMPTY, nextSession: '2099-12-18T18:00:00Z' });
    expect(text('.session')).toBe(
      'The next session, Fri 18 Dec 2099, 19:00, goes with it. The players are not told.',
    );
  });

  it('offers a copy first, and another GM as owner to one who can hand it over', () => {
    const others = people('Alice');
    const owner = render({ ...EMPTY, others }, { downloadUrl: '/copy', canHandOver: true });
    expect(owner.el.querySelector('a')?.getAttribute('href')).toBe('/copy');
    expect(owner.el.querySelector('a')?.hasAttribute('download')).toBe(true);
    expect(owner.text('.hand-over')).toContain('Make owner');

    expect(render({ ...EMPTY, others }).el.querySelector('.hand-over')).toBeNull();
    expect(render(EMPTY, { canHandOver: true }).el.querySelector('.hand-over')).toBeNull();
  });

  it('says when this tab is in it', () => {
    expect(render(EMPTY, { current: true }).text('.current')).toContain('back to the home page');
  });

  it('waits while a deletion is under way, and says why one failed', () => {
    const { button, text } = render(EMPTY, { busy: true, error: 'Try again.' });
    expect(button('Delete campaign')!.disabled).toBe(true);
    expect(text('[role="alert"]')).toBe('Try again.');
  });

  it('says it is looking while the preview loads, and offers only Close when that failed', () => {
    expect(render(null).text('[role="status"]')).toContain('Finding');

    const { button, canceled, text } = render(null, { error: 'Could not ask the server.' });
    expect(text('h2')).toBe('Delete Kryptan?');
    expect(button('Delete campaign')).toBeUndefined();
    button('Close')!.click();
    expect(canceled).toHaveBeenCalledOnce();
  });
});
