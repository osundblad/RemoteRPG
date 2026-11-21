import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CampaignStat, SheetField } from '../core/models';
import { CampaignFieldsEditor } from './campaign-fields-editor';

const str: CampaignStat = { id: 's1', name: 'Strength', abbreviation: 'STR' };

describe('CampaignFieldsEditor', () => {
  let saveCampaignStats: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveCampaignStats = vi.fn(async () => undefined);
  });

  function create(fields: SheetField[] = []) {
    const board = signal({ stats: [str], fields });
    TestBed.configureTestingModule({
      providers: [...provideBoardStore({ board, saveCampaignStats })],
    });
    const fixture = TestBed.createComponent(CampaignFieldsEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      ) as HTMLButtonElement;
    const field = (label: string, i = 0) =>
      root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`)[i];
    const type = (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const click = async (label: string) => {
      button(label).click();
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    const problem = () => root.querySelector('.problem')?.textContent ?? '';
    return { root, field, type, click, button, problem };
  }

  it('adds a field with a label and choices, one per line, and saves it with the stats as they are', async () => {
    const { root, field, type, click, problem } = create();
    expect(root.textContent).toContain('No sheet fields.');

    await click('Add field');
    expect(problem()).toContain('Every field needs a key');
    type(field('Field key'), ' ras ');
    type(field('Field label'), ' Ras ');
    type(field('Field choices'), 'Alv\n\n Dvärg \n');
    await click('Save');

    expect(saveCampaignStats).toHaveBeenCalledWith([str], undefined, undefined, undefined, [
      { key: 'ras', label: 'Ras', choices: ['Alv', 'Dvärg'] },
    ]);
  });

  it('shows the fields as saved, and says what the server would refuse', async () => {
    const { field, type, click, problem, button } = create([
      { key: 'ras', label: 'Ras', choices: ['Alv', 'Dvärg'] },
    ]);
    expect((field('Field choices') as HTMLTextAreaElement).value).toBe('Alv\nDvärg');

    type(field('Field key'), 'my race');
    expect(problem()).toContain('a key is a letter, then letters, digits and _');
    type(field('Field key'), 'str');
    expect(problem()).toContain('str is the name of a stat');
    type(field('Field key'), 'ras');
    type(field('Field choices'), 'Alv\nalv');
    expect(problem()).toContain('alv is a choice twice');
    type(field('Field choices'), 'Alv');
    await click('Add field');
    type(field('Field key', 1), 'RAS');
    expect(problem()).toContain('two fields called RAS');
    expect(button('Save').disabled).toBe(true);
  });
});
