import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { CampaignTokenPicturesEditor } from './campaign-token-pictures-editor';

function setup(settings: { tokenPictureSize?: number } | null) {
  const commands = { updateSettings: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardStore, useValue: { board: signal(settings && { settings }) } },
      { provide: CampaignCommands, useValue: commands },
    ],
  });
  const fixture = TestBed.createComponent(CampaignTokenPicturesEditor);
  fixture.detectChanges();
  const radios = [
    ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>(
      'input[type=radio]',
    ),
  ];
  const picked = () => radios.filter((r) => r.checked).map((r) => r.getAttribute('aria-label'));
  return { commands, radios, picked };
}

describe('CampaignTokenPicturesEditor', () => {
  it('offers the three sizes, 256 unless the campaign has another', () => {
    const { radios, picked } = setup({});
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual([
      '128 × 128',
      '256 × 256',
      '512 × 512',
    ]);
    expect(picked()).toEqual(['256 × 256']);
    TestBed.resetTestingModule();
    expect(setup({ tokenPictureSize: 512 }).picked()).toEqual(['512 × 512']);
  });

  it('saves a size at once', () => {
    const { commands, radios } = setup({});
    radios[0].click();
    expect(commands.updateSettings).toHaveBeenCalledWith({ tokenPictureSize: 128 });
  });

  it('waits for the campaign', () => expect(setup(null).radios).toEqual([]));
});
