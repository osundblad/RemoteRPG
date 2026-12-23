import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { DeleteForGoodDialog } from './delete-for-good-dialog';

function render(inputs: Record<string, unknown> = {}) {
  TestBed.resetTestingModule();
  const fixture = TestBed.createComponent(DeleteForGoodDialog);
  document.body.replaceChildren(fixture.nativeElement);
  for (const [name, value] of Object.entries({ name: 'Kryptan', others: false, ...inputs })) {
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
  const field = () => el.querySelector<HTMLInputElement>('input[name="confirmDelete"]');
  const type = (text: string) => {
    field()!.value = text;
    field()!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  return { el, button, field, type, confirmed, canceled };
}

describe('DeleteForGoodDialog', () => {
  it('asks only for the button for a campaign nobody else is in, with Cancel in focus', () => {
    const { el, button, field, confirmed } = render({ downloadUrl: '/copy' });

    expect(el.querySelector('h2')?.textContent).toBe('Delete Kryptan for good?');
    expect(el.querySelector('p')?.textContent).toContain('This cannot be undone.');
    expect(el.querySelector('p')?.textContent).not.toContain('everybody');
    expect(el.querySelector('a[download]')?.getAttribute('href')).toBe('/copy');
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(button('Cancel'));
    button('Delete for good').click();
    expect(confirmed).toHaveBeenCalledOnce();
  });

  it('asks to type "delete", in any case, when others are in it, whatever its name', () => {
    const { el, button, field, type, confirmed } = render({ others: true });

    expect(el.querySelector('p')?.textContent).toContain('for everybody in it');
    expect(el.querySelector('a')).toBeNull();
    expect(document.activeElement).toBe(field());
    expect(button('Delete for good').disabled).toBe(true);
    type('Kryptan');
    expect(button('Delete for good').disabled).toBe(true);
    type(' Delete ');
    button('Delete for good').click();
    expect(confirmed).toHaveBeenCalledOnce();
  });

  it('is closed by a click outside only while nothing is to be typed', () => {
    const typed = render({ others: true });
    typed.el.querySelector<HTMLElement>('.backdrop')!.click();
    expect(typed.canceled).not.toHaveBeenCalled();

    const plain = render();
    plain.el.querySelector<HTMLElement>('.backdrop')!.click();
    expect(plain.canceled).toHaveBeenCalledOnce();
  });

  it('waits while the deletion is under way, and says why one failed', () => {
    const { el, button } = render({ busy: true, error: 'Try again.' });
    expect(button('Delete for good').disabled).toBe(true);
    expect(el.querySelector('[role="alert"]')?.textContent).toBe('Try again.');
  });
});
