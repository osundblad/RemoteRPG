import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SaveBar } from './save-bar';

describe('SaveBar', () => {
  function create(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(SaveBar);
    for (const [name, value] of Object.entries({ dirty: false, ...inputs })) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    const events: string[] = [];
    fixture.componentInstance.revert.subscribe(() => events.push('revert'));
    fixture.componentInstance.save.subscribe(() => events.push('save'));
    const root = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    return { root, events, button };
  }

  it('keeps Revert and Save disabled while nothing changed', () => {
    const { button } = create({ dirty: false });
    expect(button('Revert').disabled).toBe(true);
    expect(button('Save').disabled).toBe(true);
  });

  it('reverts and saves a changed draft', () => {
    const { button, events } = create({ dirty: true });
    button('Revert').click();
    button('Save').click();
    expect(events).toEqual(['revert', 'save']);
  });

  it('tells why the draft cannot be saved, and keeps Save disabled', () => {
    const { root, button } = create({ dirty: true, problem: 'Every stat needs a name.' });
    expect(root.querySelector('.problem[role=status]')?.textContent).toBe(
      'Every stat needs a name.',
    );
    expect(button('Save').disabled).toBe(true);
    expect(button('Revert').disabled).toBe(false);
  });

  it('shows why saving failed as an alert', () => {
    const { root } = create({ dirty: true, error: 'Could not save the stats.' });
    expect(root.querySelector('.problem[role=alert]')?.textContent).toBe(
      'Could not save the stats.',
    );
  });

  it('shows Saved until the draft changes again', () => {
    expect(create({ saved: true }).root.querySelector('.saved')?.textContent).toBe('Saved');
    expect(create({ saved: true, dirty: true }).root.querySelector('.saved')).toBeNull();
  });

  it('disables both buttons while saving', () => {
    const { root } = create({ dirty: true, saving: true });
    const buttons = [...root.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Revert', 'Saving...']);
    expect(buttons.every((b) => b.disabled)).toBe(true);
  });
});
