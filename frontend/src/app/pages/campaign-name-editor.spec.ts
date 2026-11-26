import { signal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignNameEditor } from './campaign-name-editor';

describe('CampaignNameEditor', () => {
  let board: ReturnType<typeof signal<{ sessionName: string } | null>>;
  let renameCampaign: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    board = signal({ sessionName: 'Dragons' });
    renameCampaign = vi.fn(async (name: string) => board.set({ sessionName: name }));
  });

  function create() {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({ board, me: signal({ sessionName: 'From me' }), renameCampaign }),
      ],
    });
    const fixture = TestBed.createComponent(CampaignNameEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const input = () => root.querySelector('input[aria-label="Campaign name"]') as HTMLInputElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label,
      ) as HTMLButtonElement;
    const type = (value: string) => {
      input().value = value;
      input().dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { fixture, root, input, button, type, settle };
  }

  it('shows the campaign name, with nothing to save', () => {
    const { input, button } = create();

    expect(input().value).toBe('Dragons');
    expect(input().maxLength).toBe(100);
    expect(button('Save').disabled).toBe(true);
    expect(button('Revert').disabled).toBe(true);
  });

  it('puts Revert and Save right after the name field, on its line', () => {
    const { root } = create();
    const bar = root.querySelector('app-save-bar')!;
    expect(bar.classList).toContain('inline');
    expect(
      bar.previousElementSibling?.querySelector('input[aria-label="Campaign name"]'),
    ).not.toBeNull();
    expect(getComputedStyle(root).flexDirection).not.toBe('column');
  });

  it('renames the campaign with the trimmed name', async () => {
    const { root, input, button, type, settle } = create();
    type('  Drakjakten  ');
    expect(button('Save').disabled).toBe(false);

    button('Save').click();
    await settle();

    expect(renameCampaign).toHaveBeenCalledWith('Drakjakten');
    expect(input().value).toBe('Drakjakten');
    expect(root.textContent).toContain('Saved');
  });

  it('saves with Enter', async () => {
    const { root, input, type, settle } = create();
    type('Drakjakten');

    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();

    expect(renameCampaign).toHaveBeenCalledWith('Drakjakten');
    expect(root.querySelector('.saved')?.textContent).toBe('Saved');
  });

  it('does not rename again with Enter while a rename is under way', async () => {
    let finish!: () => void;
    renameCampaign.mockImplementation(
      (name: string) =>
        new Promise<void>((resolve) => {
          finish = () => {
            board.set({ sessionName: name });
            resolve();
          };
        }),
    );
    const { input, type, settle } = create();
    type('Drakjakten');

    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    finish();
    await settle();

    expect(renameCampaign).toHaveBeenCalledTimes(1);
  });

  it('stops showing Saved once the name is changed, also when it is reverted', async () => {
    const { fixture, root, button, type, settle } = create();
    type('Drakjakten');
    button('Save').click();
    await settle();
    expect(root.querySelector('.saved')).not.toBeNull();

    type('Drakjakten och mer');
    expect(root.querySelector('.saved')).toBeNull();
    button('Revert').click();
    fixture.detectChanges();
    expect(root.querySelector('.saved')).toBeNull();

    type('Drakjakten igen');
    button('Save').click();
    await settle();
    expect(root.querySelector('.saved')).not.toBeNull();
  });

  it('does not save a blank name, and says why', () => {
    const { root, button, type } = create();
    type('   ');

    expect(button('Save').disabled).toBe(true);
    expect(root.textContent).toContain('The campaign needs a name.');
  });

  it('does not count spaces around the same name as a change', () => {
    const { button, type } = create();
    type(' Dragons ');

    expect(button('Save').disabled).toBe(true);
  });

  it('reverts to the saved name', () => {
    const { fixture, input, button, type } = create();
    type('Something else');

    button('Revert').click();
    fixture.detectChanges();

    expect(input().value).toBe('Dragons');
  });

  it("shows the server's reason when the name is refused", async () => {
    renameCampaign.mockRejectedValue(
      new HttpErrorResponse({
        status: 400,
        error: { message: 'Campaign name must be 1-100 characters' },
      }),
    );
    const { root, button, type, settle } = create();
    type('Drakjakten');

    button('Save').click();
    await settle();

    expect(root.textContent).toContain('Campaign name must be 1-100 characters');
  });

  it('follows the name when it is changed elsewhere', () => {
    const { fixture, input } = create();

    board.set({ sessionName: 'Renamed by the header' });
    fixture.detectChanges();

    expect(input().value).toBe('Renamed by the header');
  });
});
