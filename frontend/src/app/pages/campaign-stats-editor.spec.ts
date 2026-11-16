import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { BoardStore } from '../core/board.store';
import { GeneratorApiService } from '../core/generator-api.service';
import { CampaignStat, DerivedValue } from '../core/models';
import { CampaignStatsEditor } from './campaign-stats-editor';

const str: CampaignStat = { id: 's1', name: 'Strength', abbreviation: 'STR' };
const pow: CampaignStat = { id: 's2', name: 'Power', abbreviation: 'POW' };

describe('CampaignStatsEditor', () => {
  let saveCampaignStats: ReturnType<typeof vi.fn>;
  let loadCampaignStats: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveCampaignStats = vi.fn(async () => undefined);
    loadCampaignStats = vi.fn(async () => ({ stats: [str, pow], sheetCounts: {} }));
  });

  function create() {
    return createWith([]);
  }

  function createWith(derivedValues: DerivedValue[], tablesProjectId: string | null = null) {
    const board = signal({ stats: [str, pow], derivedValues, tablesProjectId });
    TestBed.configureTestingModule({
      providers: [
        { provide: BoardStore, useValue: { board, saveCampaignStats, loadCampaignStats } },
        {
          provide: GeneratorApiService,
          useValue: {
            myProjects: () =>
              of({ canOwn: true, projects: [{ id: 'p1', name: 'Drakar & Demoner' }] }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(CampaignStatsEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      ) as HTMLButtonElement;
    const inputs = (label: string) => [
      ...root.querySelectorAll<HTMLInputElement>(`input[aria-label="${label}"]`),
    ];
    const type = (input: HTMLInputElement, value: string) => {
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
    return { fixture, root, board, button, inputs, type, click };
  }

  it('lists the stats with their abbreviations and saves a new one in capitals', async () => {
    const { button, inputs, type, click } = create();
    expect(inputs('Stat name').map((i) => i.value)).toEqual(['Strength', 'Power']);
    expect(inputs('Stat abbreviation').map((i) => i.value)).toEqual(['STR', 'POW']);
    expect(button('Save').disabled).toBe(true);

    await click('Add stat');
    type(inputs('Stat name').at(-1)!, ' Education ');
    type(inputs('Stat abbreviation').at(-1)!, 'edu');
    await click('Save');

    expect(saveCampaignStats).toHaveBeenCalledWith(
      [str, pow, { id: null, name: 'Education', abbreviation: 'EDU' }],
      'CHEVRON',
      [],
      null,
    );
  });

  it('adds derived values and saves them with the stats, trimmed', async () => {
    const { root, button, inputs, type, click } = create();
    expect(root.textContent).toContain('No derived values.');

    await click('Add derived value');
    expect(root.querySelector('.problem')?.textContent).toContain(
      'Every derived value needs a name',
    );
    type(inputs('Derived value name')[0], ' Skadebonus ');
    expect(root.querySelector('.problem')?.textContent).toContain('Skadebonus needs a formula');
    type(inputs('Derived value formula')[0], " $STR > 12 ? '+T4' : '' ");
    const section = root.querySelector(
      'select[aria-label="Derived value section"]',
    ) as HTMLSelectElement;
    expect(section.value).toBe('weapons');
    section.value = 'stats';
    section.dispatchEvent(new Event('change'));
    expect(button('Save').disabled).toBe(false);
    await click('Save');

    expect(saveCampaignStats).toHaveBeenCalledWith(
      [str, pow],
      'CHEVRON',
      [{ name: 'Skadebonus', section: 'stats', formula: "$STR > 12 ? '+T4' : ''" }],
      null,
    );
  });

  it('refuses two derived values of the same name, and reverts them', async () => {
    const { root, button, inputs, type, click } = create();
    for (let i = 0; i < 2; i++) {
      await click('Add derived value');
      type(inputs('Derived value name')[i], i ? 'bonus' : 'Bonus');
      type(inputs('Derived value formula')[i], '$STR');
    }
    expect(root.querySelector('.problem')?.textContent).toContain(
      'There are two derived values called bonus',
    );
    expect(button('Save').disabled).toBe(true);

    await click('Revert');
    expect(inputs('Derived value name')).toHaveLength(0);
  });

  it('shows the saved derived values and removes one', async () => {
    const { board, inputs, click } = createWith([
      { name: 'Skadebonus', section: 'weapons', formula: '$STR' },
    ]);
    expect(inputs('Derived value name').map((i) => i.value)).toEqual(['Skadebonus']);
    await click('Remove Skadebonus');
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([str, pow], 'CHEVRON', [], null);
    expect(board).toBeDefined();
  });

  it('saves the tables project the derived values roll on, and reverts it', async () => {
    const { root, button, click, fixture } = create();
    const select = root.querySelector('select[aria-label="Tables project"]') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual([
      'None',
      'Drakar & Demoner',
    ]);
    expect(select.value).toBe('');
    select.value = 'p1';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(button('Save').disabled).toBe(false);
    await click('Revert');
    expect(button('Save').disabled).toBe(true);

    select.value = 'p1';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([str, pow], 'CHEVRON', [], 'p1');
  });

  it("keeps a linked project that is someone else's as a choice", async () => {
    const { root } = createWith([], 'p9');
    const select = root.querySelector('select[aria-label="Tables project"]') as HTMLSelectElement;
    expect(select.value).toBe('p9');
    expect(select.selectedOptions[0].textContent?.trim()).toBe('The linked project (not yours)');
  });

  it('saves how modified stats are shown, and reverts it', async () => {
    const { root, button, click, fixture } = create();
    const radio = (style: string) =>
      root.querySelector(`input[type=radio][value=${style}]`) as HTMLInputElement;
    const pick = (style: string) => {
      radio(style).click();
      fixture.detectChanges();
    };
    expect(radio('CHEVRON').checked).toBe(true);

    pick('DELTA');
    expect(button('Save').disabled).toBe(false);
    await click('Revert');
    expect(radio('CHEVRON').checked).toBe(true);
    expect(button('Save').disabled).toBe(true);

    pick('STRUCK');
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([str, pow], 'STRUCK', [], null);
  });

  it('refuses missing names, abbreviations and abbreviations taken twice', async () => {
    const { root, button, inputs, type, click } = create();
    await click('Add stat');
    expect(root.querySelector('.problem')?.textContent).toContain('Every stat needs a name');
    type(inputs('Stat name').at(-1)!, 'Education');
    expect(root.querySelector('.problem')?.textContent).toContain(
      'Education needs an abbreviation',
    );
    type(inputs('Stat abbreviation').at(-1)!, 'str');
    expect(root.querySelector('.problem')?.textContent).toContain('two stats abbreviated STR');
    expect(button('Save').disabled).toBe(true);
  });

  it('asks before removing a stat that sheets have, saying how many', async () => {
    loadCampaignStats.mockResolvedValue({ stats: [str, pow], sheetCounts: { s2: 3 } });
    const { root, click } = create();
    await click('Remove Power');
    await click('Save');
    expect(saveCampaignStats).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Power (3 sheets) is on character sheets');

    await click('Save and remove');
    expect(saveCampaignStats).toHaveBeenCalledWith([str], 'CHEVRON', [], null);
  });

  it('removes a stat no sheet has without asking', async () => {
    const { click } = create();
    await click('Remove Strength');
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([pow], 'CHEVRON', [], null);
  });

  it('shows why the server refused the list', async () => {
    saveCampaignStats.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { message: 'Too many stats' } }),
    );
    const { root, inputs, type, click } = create();
    type(inputs('Stat name')[0], 'Might');
    await click('Save');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Too many stats');
  });
});
