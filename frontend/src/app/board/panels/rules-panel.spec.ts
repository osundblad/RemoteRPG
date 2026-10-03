import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SessionSettings } from '../../core/models';
import { RulesPanel } from './rules-panel';

describe('RulesPanel', () => {
  it('emits the complete settings when one option changes', () => {
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', {
      playersMoveAnyPc: true,
      playersAddTokens: false,
      fogEnabled: false,
      autoRecalculateFog: false,
    } satisfies SessionSettings);
    fixture.detectChanges();
    const emitted: SessionSettings[] = [];
    fixture.componentInstance.settingsChange.subscribe((s) => emitted.push(s));

    const boxes = fixture.nativeElement.querySelectorAll(
      'input[type=checkbox]',
    ) as NodeListOf<HTMLInputElement>;
    expect(boxes[0].checked).toBe(true);
    expect(boxes[1].checked).toBe(false);

    boxes[1].checked = true;
    boxes[1].dispatchEvent(new Event('change'));

    expect(emitted).toEqual([
      {
        playersMoveAnyPc: true,
        playersAddTokens: true,
        fogEnabled: false,
        autoRecalculateFog: false,
      },
    ]);
  });

  it('only offers automatic recalculation once fog of war is on, and defaults it to off', () => {
    const fixture = TestBed.createComponent(RulesPanel);
    const settings = (fogEnabled: boolean): SessionSettings => ({
      playersMoveAnyPc: false,
      playersAddTokens: false,
      fogEnabled,
      autoRecalculateFog: false,
    });
    fixture.componentRef.setInput('settings', settings(false));
    fixture.detectChanges();
    const boxes = () =>
      fixture.nativeElement.querySelectorAll(
        'input[type=checkbox]',
      ) as NodeListOf<HTMLInputElement>;

    expect(boxes()[3].disabled).toBe(true);

    fixture.componentRef.setInput('settings', settings(true));
    fixture.detectChanges();

    expect(boxes()[3].disabled).toBe(false);
    expect(boxes()[3].checked).toBe(false);
  });
});
