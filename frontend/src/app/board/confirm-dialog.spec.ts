import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ConfirmDialog } from './confirm-dialog';

/** A dialog with content of its own under the message. */
@Component({
  imports: [ConfirmDialog],
  template: `
    <app-confirm-dialog
      [open]="true"
      heading="Delete 2 pictures?"
      message="They go."
      confirmLabel="Delete"
    >
      <ul class="going">
        <li>Orc</li>
        <li>Bat</li>
      </ul>
    </app-confirm-dialog>
  `,
})
class WithContent {}

describe('ConfirmDialog', () => {
  function create(open: boolean) {
    const fixture = TestBed.createComponent(ConfirmDialog);
    fixture.componentRef.setInput('open', open);
    fixture.componentRef.setInput('heading', 'Clear drawings?');
    fixture.componentRef.setInput('message', 'This cannot be undone.');
    fixture.componentRef.setInput('confirmLabel', 'Clear');
    fixture.detectChanges();
    const events: string[] = [];
    fixture.componentInstance.confirmed.subscribe(() => events.push('confirmed'));
    fixture.componentInstance.canceled.subscribe(() => events.push('cancelled'));
    return { fixture, root: fixture.nativeElement as HTMLElement, events };
  }

  const button = (root: HTMLElement, text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

  it('breaks a long email in the message, so that its end is not cut off', () => {
    const { root } = create(true);
    expect(getComputedStyle(root.querySelector('p')!).overflowWrap).toBe('anywhere');
  });

  it('renders nothing while closed', () => {
    expect(create(false).root.querySelector('[role=dialog]')).toBeNull();
  });

  it('shows the question and confirms', () => {
    const { root, events } = create(true);
    expect(root.querySelector('[role=dialog]')?.textContent).toContain('Clear drawings?');
    expect(root.textContent).toContain('This cannot be undone.');

    button(root, 'Clear').click();

    expect(events).toEqual(['confirmed']);
  });

  it('cancels with the button, the backdrop and Escape, but not by clicking inside', () => {
    const { root, events } = create(true);
    button(root, 'Cancel').click();
    (root.querySelector('.backdrop') as HTMLElement).click();
    root
      .querySelector('[role=dialog]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    (root.querySelector('[role=dialog]') as HTMLElement).click();

    expect(events).toEqual(['cancelled', 'cancelled', 'cancelled']);
  });

  it('shows content given to it under the message, before the buttons', () => {
    const fixture = TestBed.createComponent(WithContent);
    fixture.detectChanges();
    const dialog = (fixture.nativeElement as HTMLElement).querySelector('[role=dialog]')!;

    const going = dialog.querySelector('ul.going')!;
    expect(going.textContent).toBe('OrcBat');
    expect(dialog.querySelector('p')!.compareDocumentPosition(going)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(going.compareDocumentPosition(dialog.querySelector('button')!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('focuses Cancel first, so Enter does not confirm by accident', () => {
    const { fixture, root } = create(true);
    fixture.detectChanges();
    expect(document.activeElement).toBe(button(root, 'Cancel'));
  });
});
