import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { AuthService } from '../core/auth.service';
import { AuthStatus } from '../core/models';
import { AdminNotice } from './admin-notice';

async function render(
  notice: string | null,
  setNotice: (text: string) => Observable<{ text: string | null }> = (text) =>
    of({ text: text.trim() || null }),
) {
  let shown = notice;
  const status = (): AuthStatus => ({
    loginRequired: true,
    canHost: true,
    email: 'me@example.com',
    role: 'ADMIN',
    notice: shown,
  });
  const save = vi.fn((text: string) => {
    shown = text.trim() || null;
    return setNotice(text);
  });
  TestBed.configureTestingModule({
    providers: provideApi({ authStatus: () => of(status()), setNotice: save }),
  });
  await TestBed.inject(AuthService).load();
  const fixture = TestBed.createComponent(AdminNotice);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const field = () => el.querySelector<HTMLTextAreaElement>('textarea')!;
  const button = (label: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
  const type = (text: string) => {
    field().value = text;
    field().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { el, field, button, type, settle, save };
}

describe('AdminNotice', () => {
  it('shows the notice up now, to change; Save waits for a change', async () => {
    const { field, button, type } = await render('Down tonight');

    expect(field().value).toBe('Down tonight');
    expect(field().maxLength).toBe(500);
    expect(button('Save')?.disabled).toBe(true);
    type('Down tonight, back at ten');
    expect(button('Save')?.disabled).toBe(false);
  });

  it('puts up a notice, and the page then shows it as up', async () => {
    const { button, type, settle, save } = await render(null);
    expect(button('Take down')).toBeUndefined();

    type('New terms on Monday');
    button('Save')!.click();
    await settle();

    expect(save).toHaveBeenCalledWith('New terms on Monday');
    expect(button('Take down')).toBeDefined();
    expect(button('Save')?.disabled).toBe(true);
  });

  it('takes the notice down', async () => {
    const { field, button, settle, save } = await render('Down tonight');

    button('Take down')!.click();
    await settle();

    expect(save).toHaveBeenCalledWith('');
    expect(field().value).toBe('');
    expect(button('Take down')).toBeUndefined();
  });

  it('says why saving failed, and keeps what was typed', async () => {
    const { el, field, button, type, settle } = await render(null, () =>
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: { message: 'A notice is at most 500 characters' },
          }),
      ),
    );

    type('Too long, the server says');
    button('Save')!.click();
    await settle();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('at most 500');
    expect(field().value).toBe('Too long, the server says');
  });
});
