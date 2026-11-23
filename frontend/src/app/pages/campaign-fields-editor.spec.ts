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

  it('adds an attribute with a label and choices, one per line, and saves it with the stats as they are', async () => {
    const { root, field, type, click, problem } = create();
    expect(root.textContent).toContain('No attributes.');

    await click('Add attribute');
    expect(problem()).toContain('Every attribute needs a key');
    type(field('Attribute key'), ' ras ');
    type(field('Attribute label'), ' Ras ');
    type(field('Allowed values'), 'Alv\n\n Dvärg \n');
    await click('Save');

    expect(saveCampaignStats).toHaveBeenCalledWith([str], undefined, undefined, undefined, [
      { key: 'ras', label: 'Ras', choices: ['Alv', 'Dvärg'] },
    ]);
  });

  it('shows the attributes as saved, and says what the server would refuse', async () => {
    const { field, type, click, problem, button } = create([
      { key: 'ras', label: 'Ras', choices: ['Alv', 'Dvärg'] },
    ]);
    expect((field('Allowed values') as HTMLTextAreaElement).value).toBe('Alv\nDvärg');

    type(field('Attribute key'), 'my race');
    expect(problem()).toContain('a key is a letter, then letters, digits and _');
    type(field('Attribute key'), 'str');
    expect(problem()).toContain('str is the name of a stat');
    type(field('Attribute key'), 'ras');
    type(field('Allowed values'), 'Alv\nalv');
    expect(problem()).toContain('alv is a choice twice');
    type(field('Allowed values'), 'Alv');
    await click('Add attribute');
    type(field('Attribute key', 1), 'RAS');
    expect(problem()).toContain('two attributes called RAS');
    expect(button('Save').disabled).toBe(true);
  });

  it('saves a number, with allowed values that are numbers, each once by value', async () => {
    const { root, field, type, click, problem } = create([{ key: 'ras', choices: [] }]);
    const select = root.querySelector<HTMLSelectElement>('[aria-label="Attribute type"]')!;
    expect(select.value).toBe('TEXT');
    type(field('Attribute key'), 'syn');
    type(field('Allowed values'), '-1\n+1\nbra');
    select.value = 'NUMBER';
    select.dispatchEvent(new Event('change'));
    type(field('Allowed values'), '-1\n+1\nbra');
    expect(problem()).toContain('syn: the choice bra is not a number');
    type(field('Allowed values'), '1\n+1');
    expect(problem()).toContain('syn: +1 is a choice twice');
    type(field('Allowed values'), '-1\n+1');
    await click('Save');

    expect(saveCampaignStats).toHaveBeenCalledWith([str], undefined, undefined, undefined, [
      { key: 'syn', choices: ['-1', '+1'], type: 'NUMBER' },
    ]);
  });

  it('shows a number as one', () => {
    const { root } = create([{ key: 'syn', type: 'NUMBER' }]);
    expect(root.querySelector<HTMLSelectElement>('[aria-label="Attribute type"]')?.value).toBe(
      'NUMBER',
    );
    expect(
      root.querySelector<HTMLTextAreaElement>('[aria-label="Allowed values"]')?.placeholder,
    ).toContain('none: any number');
  });
});
