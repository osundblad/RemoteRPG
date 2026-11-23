import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SessionSettings } from '../../core/models';
import { provideBoardActions } from '../../../testing/board-actions';
import { RulesPanel } from './rules-panel';

describe('RulesPanel', () => {
  it('sends only the option that changes, so a change made meanwhile is not put back', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', {
      playersMoveAnyPc: true,
      playersAddTokens: false,
      playersDraw: false,
      doorThickness: 16,
      tokenSnap: 'FREE',
    } satisfies SessionSettings);
    fixture.detectChanges();
    const emitted: Partial<SessionSettings>[] = [];
    actions.updateSettings.mockImplementation((s) => emitted.push(s));

    const boxes = fixture.nativeElement.querySelectorAll(
      'input[type=checkbox]',
    ) as NodeListOf<HTMLInputElement>;
    expect(boxes[0].checked).toBe(true);
    expect(boxes[1].checked).toBe(false);

    boxes[1].checked = true;
    boxes[1].dispatchEvent(new Event('change'));

    expect(emitted).toEqual([{ playersAddTokens: true }]);
  });

  it('holds only the rules of the whole campaign; the map options are in the Map panel', () => {
    provideBoardActions();
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', {
      playersMoveAnyPc: false,
      playersAddTokens: false,
      playersDraw: false,
      doorThickness: 16,
      tokenSnap: 'FREE',
    } satisfies SessionSettings);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect([...root.querySelectorAll('legend')].map((l) => l.textContent?.trim())).toEqual([
      'Players',
    ]);
    expect(root.querySelector('[aria-label="Fog of war"]')).toBeNull();
  });

  it('has a rule for letting players draw', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', {
      playersMoveAnyPc: false,
      playersAddTokens: false,
      playersDraw: false,
      doorThickness: 16,
      tokenSnap: 'FREE',
    } satisfies SessionSettings);
    fixture.detectChanges();
    const emitted: Partial<SessionSettings>[] = [];
    actions.updateSettings.mockImplementation((s) => emitted.push(s));

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('fieldset legend')?.textContent?.trim()).toBe('Players');
    const box = root.querySelector('fieldset [aria-label="Players can draw"]') as HTMLInputElement;
    expect(box.closest('label')?.textContent?.trim()).toBe('Can draw');
    expect(box.checked).toBe(false);
    box.checked = true;
    box.dispatchEvent(new Event('change'));

    expect(emitted[0].playersDraw).toBe(true);
  });
});
