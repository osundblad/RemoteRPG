import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { UnsavedWhy } from '../core/board.store';
import { UnsavedText } from './unsaved-text';

describe('UnsavedText', () => {
  function show(why: UnsavedWhy, maySave = true) {
    const fixture = TestBed.createComponent(UnsavedText);
    fixture.componentRef.setInput('why', why);
    fixture.componentRef.setInput('maySave', maySave);
    fixture.componentRef.setInput('thing', {
      title: 'Tomb',
      playerText: 'Two bodies.',
      gmText: '',
    });
    fixture.componentRef.setInput('typed', { playerText: 'One body.', gmText: 'Lies' });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return { fixture, host, says: host.querySelector('[role=status]')!.textContent };
  }

  it.each([
    ['away', /^Not saved\. Check who/],
    ['lost', /^The connection dropped before/],
    ['changed', /the text has changed since/],
  ] as const)('says why it is not saved: %s', (why, text) => {
    expect(show(why).says).toMatch(text);
    expect(show(why).says).toContain('Check who sees it now');
    const { host, says } = show(why, false);
    expect(says).toContain('once the board is back');
    expect(host.querySelector('button')!.disabled).toBe(true);
  });

  it('shows the saved texts that saving would replace, only when somebody changed them', () => {
    expect(show('lost').host.querySelector('details')).toBeNull();
    const details = show('changed').host.querySelector('details')!;
    expect([...details.querySelectorAll('div, p')].map((e) => e.textContent)).toEqual([
      'Text for players',
      'Two bodies.',
      'Only for you (GM)',
      '(empty)',
    ]);
  });

  it('has the GM save or discard it', () => {
    const { fixture, host } = show('lost');
    const settled = vi.fn();
    fixture.componentInstance.settled.subscribe(settled);
    host.querySelectorAll('button').forEach((button) => button.click());
    expect(settled.mock.calls).toEqual([['save'], ['discard']]);
  });
});
