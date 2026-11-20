import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { Confirmation, ConfirmHost, ConfirmService } from './confirm';

@Component({ template: '' })
class OtherPage {}

const deleteMap: Confirmation = {
  heading: 'Delete the map?',
  message: 'Its tokens and drawings go with it.',
  confirmLabel: 'Delete',
};

describe('ConfirmService', () => {
  function create() {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'other', component: OtherPage }])],
    });
    const fixture = TestBed.createComponent(ConfirmHost);
    fixture.detectChanges();
    const confirm = TestBed.inject(ConfirmService);
    const root = fixture.nativeElement as HTMLElement;
    const dialog = () => root.querySelector<HTMLElement>('[role=dialog]');
    const button = (text: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    /** Asks, and shows the question. */
    const ask = (question = deleteMap) => {
      const answer = confirm.ask(question);
      fixture.detectChanges();
      return answer;
    };
    return { fixture, confirm, dialog, button, ask };
  }

  it('shows nothing until asked', () => {
    const { confirm, dialog } = create();
    expect(confirm.question()).toBeNull();
    expect(dialog()).toBeNull();
  });

  it('shows the question in a dialog, with Cancel focused', () => {
    const { fixture, dialog, button, ask } = create();
    void ask();
    fixture.detectChanges();

    expect(dialog()?.querySelector('h2')?.textContent).toBe('Delete the map?');
    expect(dialog()?.textContent).toContain('Its tokens and drawings go with it.');
    expect(button('Delete').classList).toContain('danger');
    expect(document.activeElement).toBe(button('Cancel'));
  });

  it('resolves to true when confirmed, and closes', async () => {
    const { fixture, confirm, dialog, button, ask } = create();
    const answer = ask();

    button('Delete').click();
    fixture.detectChanges();

    await expect(answer).resolves.toBe(true);
    expect(confirm.question()).toBeNull();
    expect(dialog()).toBeNull();
  });

  it('resolves to false when cancelled', async () => {
    const { fixture, dialog, button, ask } = create();
    const answer = ask();

    button('Cancel').click();
    fixture.detectChanges();

    await expect(answer).resolves.toBe(false);
    expect(dialog()).toBeNull();
  });

  it('resolves to false on Escape and on a click outside', async () => {
    const { fixture, ask } = create();
    const escaped = ask();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    await expect(escaped).resolves.toBe(false);

    const outside = ask();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.backdrop')!.click();
    fixture.detectChanges();
    await expect(outside).resolves.toBe(false);
  });

  it('cancels a question still open when another is asked', async () => {
    const { confirm, dialog, ask } = create();
    const first = ask();
    const second = ask({ heading: 'Leave?', message: 'Nothing is saved.', confirmLabel: 'Leave' });

    await expect(first).resolves.toBe(false);
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Leave?');
    confirm.answer(true);
    await expect(second).resolves.toBe(true);
  });

  it('cancels the question when the user goes to another page', async () => {
    const { fixture, dialog, ask } = create();
    const answer = ask();

    await TestBed.inject(Router).navigateByUrl('/other');
    fixture.detectChanges();

    await expect(answer).resolves.toBe(false);
    expect(dialog()).toBeNull();
  });
});
