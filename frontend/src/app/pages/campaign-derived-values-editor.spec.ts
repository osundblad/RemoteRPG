import { signal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { of } from 'rxjs';
import { GeneratorApiService } from '../core/generator-api.service';
import { CampaignStat, DerivedValue } from '../core/models';
import { CampaignDerivedValuesEditor } from './campaign-derived-values-editor';

const str: CampaignStat = { id: 's1', name: 'Strength', abbreviation: 'STR' };
const pow: CampaignStat = { id: 's2', name: 'Power', abbreviation: 'POW' };

describe('CampaignDerivedValuesEditor', () => {
  let saveCampaignStats: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveCampaignStats = vi.fn(async () => undefined);
  });

  function create() {
    return createWith([]);
  }

  function createWith(derivedValues: DerivedValue[], tablesProjectIds: string[] = []) {
    const board = signal({ stats: [str, pow], derivedValues, tablesProjectIds });
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({ board, saveCampaignStats }),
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
    const fixture = TestBed.createComponent(CampaignDerivedValuesEditor);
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

  it('adds derived values and saves them, trimmed, keeping the stats as saved', async () => {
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
      undefined,
      [{ name: 'Skadebonus', section: 'stats', formula: "$STR > 12 ? '+T4' : ''" }],
      [],
    );
  });

  it('saves a derived value in no section', async () => {
    const { root, fixture, click } = createWith([
      { name: 'Bonus', section: 'stats', formula: '$STR' },
    ]);
    const section = root.querySelector(
      'select[aria-label="Derived value section"]',
    ) as HTMLSelectElement;
    expect([...section.options].at(-1)?.textContent?.trim()).toBe('None (not shown)');
    section.value = 'none';
    section.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await click('Save');

    expect(saveCampaignStats).toHaveBeenCalledWith(
      [str, pow],
      undefined,
      [{ name: 'Bonus', section: 'none', formula: '$STR' }],
      [],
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
    const { board, button, inputs, click } = createWith([
      { name: 'Skadebonus', section: 'weapons', formula: '$STR' },
    ]);
    expect(inputs('Derived value name').map((i) => i.value)).toEqual(['Skadebonus']);
    expect(button('Remove Skadebonus').classList).toContain('trash');
    expect(button('Remove Skadebonus').title).toBe('Remove from the list');
    await click('Remove Skadebonus');
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([str, pow], undefined, [], []);
    expect(board).toBeDefined();
  });

  it('adds rows to choose tables projects in, saves them in order, and reverts them', async () => {
    const { root, button, click, fixture } = create();
    const selects = () => [
      ...root.querySelectorAll<HTMLSelectElement>('select[aria-label="Tables project"]'),
    ];
    const choose = (index: number, id: string) => {
      selects()[index].value = id;
      selects()[index].dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const options = (index: number) =>
      [...selects()[index].querySelectorAll('optgroup')].map(
        (g) => `${g.label}: ${[...g.querySelectorAll('option')].map((o) => o.textContent?.trim())}`,
      );
    expect(root.querySelector('[aria-label="Tables projects"]')?.textContent?.trim()).toBe('None');

    await click('Add tables project');
    expect(selects()[0].value).toBe('');
    expect(options(0)).toEqual([
      'Your projects: Drakar & Demoner,Husregler',
      'Public projects: Shared monsters',
    ]);
    expect(root.querySelector('.problem')?.textContent).toContain(
      'Choose a project in every row of Tables from.',
    );
    expect(button('Save').disabled).toBe(true);
    choose(0, 'p1');
    expect(button('Save').disabled).toBe(false);
    await click('Revert');
    expect(selects()).toHaveLength(0);
    expect(button('Save').disabled).toBe(true);

    await click('Add tables project');
    choose(0, 'p1');
    await click('Add tables project');
    expect(options(1)).toEqual(['Your projects: Husregler', 'Public projects: Shared monsters']);
    choose(1, 'p3');
    await click('Add tables project');
    choose(2, 'p2');
    for (let step = 0; step < 2; step++) {
      button('Move Husregler').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true }),
      );
      fixture.detectChanges();
    }
    expect(selects().map((s) => s.value)).toEqual(['p2', 'p1', 'p3']);
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([str, pow], undefined, [], ['p2', 'p1', 'p3']);
  });

  it('removes a tables project from the list', async () => {
    const { button, click } = createWith([], ['p1', 'p2']);
    expect(button('Remove Drakar & Demoner').classList).toContain('trash');
    await click('Remove Drakar & Demoner');
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([str, pow], undefined, [], ['p2']);
    expect(button('Remove Husregler')).toBeDefined();
  });

  it("keeps a linked project that is someone else's in the list", async () => {
    const { root } = createWith([], ['p9', 'p1']);
    const first = root.querySelector('select[aria-label="Tables project"]') as HTMLSelectElement;
    expect(first.value).toBe('p9');
    expect(first.selectedOptions[0].textContent?.trim()).toBe('A linked project (not yours)');
  });

  it('shows why the server refused the derived values', async () => {
    saveCampaignStats.mockRejectedValue(
      new HttpErrorResponse({
        status: 400,
        error: { message: 'Skadebonus: there is no stat STY' },
      }),
    );
    const { root, click } = createWith([], ['p1']);
    await click('Remove Drakar & Demoner');
    await click('Save');
    expect(root.querySelector('[role=alert]')?.textContent).toContain(
      'Skadebonus: there is no stat STY',
    );
  });
});
