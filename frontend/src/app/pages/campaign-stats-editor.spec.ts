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

  function createWith(derivedValues: DerivedValue[], tablesProjectIds: string[] = []) {
    const board = signal({ stats: [str, pow], derivedValues, tablesProjectIds });
    TestBed.configureTestingModule({
      providers: [
        { provide: BoardStore, useValue: { board, saveCampaignStats, loadCampaignStats } },
        {
          provide: GeneratorApiService,
          useValue: {
            myProjects: () =>
              of({
                canOwn: true,
                projects: [
                  { id: 'p1', name: 'Drakar & Demoner' },
                  { id: 'p2', name: 'Husregler' },
                ],
              }),
            searchPublic: () =>
              of([
                { id: 'p2', name: 'Husregler' },
                { id: 'p3', name: 'Shared monsters' },
              ]),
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
      [],
    );
  });

  it('keeps what is being typed when the board is loaded again with the same stats', async () => {
    const { board, inputs, type, fixture } = create();
    type(inputs('Stat name')[0], 'Might');

    // A reconnect brings a new snapshot: new objects with the same content.
    board.set({ stats: [{ ...str }, { ...pow }], derivedValues: [], tablesProjectIds: [] });
    fixture.detectChanges();
    expect(inputs('Stat name')[0].value).toBe('Might');

    // A real change to the saved stats does start the list again.
    board.set({ stats: [str], derivedValues: [], tablesProjectIds: [] });
    fixture.detectChanges();
    expect(inputs('Stat name').map((i) => i.value)).toEqual(['Strength']);
  });

  it('sends the saved derived values and tables projects along, so a stat they read is kept', async () => {
    const skadebonus = { name: 'Skadebonus', section: 'weapons' as const, formula: '$STR' };
    const { click } = createWith([skadebonus], ['p1']);
    await click('Remove Power');
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([str], 'CHEVRON', [skadebonus], ['p1']);
    expect(document.body.textContent).not.toContain('Derived value name');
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
    expect(saveCampaignStats).toHaveBeenCalledWith([str, pow], 'STRUCK', [], []);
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
    expect(saveCampaignStats).toHaveBeenCalledWith([str], 'CHEVRON', [], []);
  });

  it('removes a stat no sheet has without asking, with the trashcan every list has', async () => {
    const { button, click } = create();
    expect(button('Remove Strength').classList).toContain('trash');
    expect(button('Remove Strength').title).toBe('Remove from the list');
    await click('Remove Strength');
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([pow], 'CHEVRON', [], []);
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
