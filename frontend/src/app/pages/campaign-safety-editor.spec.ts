import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { SessionSettings } from '../core/models';
import { CampaignSafetyEditor } from './campaign-safety-editor';

function setup(settings: Partial<SessionSettings> | null) {
  const board = signal(settings ? { settings } : null);
  const commands = { updateSettings: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardStore, useValue: { board } },
      { provide: CampaignCommands, useValue: commands },
    ],
  });
  const fixture = TestBed.createComponent(CampaignSafetyEditor);
  fixture.detectChanges();
  const box = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
    'input[type=checkbox]',
  )!;
  return { fixture, board, commands, box };
}

describe('CampaignSafetyEditor', () => {
  it.each([
    ['before the board is loaded', null],
    ['in a campaign that never set it', {}],
    ['while it is on', { safetyCard: true }],
  ])('has the card on %s', (_when, settings) => {
    expect(setup(settings).box.checked).toBe(true);
  });

  it('turns the card off for everybody, and on again, at once', () => {
    const { fixture, board, commands, box } = setup({ safetyCard: true });
    expect(box.closest('label')?.textContent?.trim()).toBe('Safety card for everybody');
    box.click();
    expect(commands.updateSettings).toHaveBeenCalledWith({ safetyCard: false });

    board.set({ settings: { safetyCard: false } });
    fixture.detectChanges();
    expect(box.checked).toBe(false);
    box.click();
    expect(commands.updateSettings).toHaveBeenCalledWith({ safetyCard: true });
  });
});
