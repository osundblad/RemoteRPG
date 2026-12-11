import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { DEFAULT_TESTS, TestRules } from '../core/models';
import { TEST_PRESETS } from '../core/test-presets';
import { CampaignTestsEditor } from './campaign-tests-editor';

const runequest = TEST_PRESETS.find((p) => p.id === 'runequest')!.rules;

describe('CampaignTestsEditor', () => {
  let saveTests: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveTests = vi.fn(async () => undefined);
  });

  function create(tests?: TestRules) {
    /** The board's saved settings, which a save in another tab changes. */
    const board = signal({ settings: { tests } });
    TestBed.configureTestingModule({
      providers: [...provideBoardStore({ board, saveTests })],
    });
    const fixture = TestBed.createComponent(CampaignTestsEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const byId = <T extends HTMLElement>(id: string) =>
      root.querySelector(`#tests-${id}`) as T | null;
    const choose = (select: HTMLSelectElement, value: string) => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    const click = (target: HTMLButtonElement) => {
      target.click();
      fixture.detectChanges();
    };
    const levels = () => [...root.querySelectorAll('ul[aria-label=Levels] li:not(.empty)')];
    const difficulties = () => [
      ...root.querySelectorAll('ul[aria-label=Difficulties] li:not(.empty)'),
    ];
    const field = (li: Element, label: string) =>
      li.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
    const problem = () => root.querySelector('app-save-bar .problem')?.textContent?.trim() ?? null;
    return {
      board,
      root,
      byId,
      choose,
      type,
      button,
      click,
      levels,
      difficulties,
      field,
      problem,
      settle,
    };
  }

  it('shows the defaults of a campaign that has none, as the d100 preset', () => {
    const { byId, levels, button, root } = create();

    expect(byId<HTMLInputElement>('skill-roll')!.value).toBe('d100');
    expect(byId<HTMLInputElement>('skill-target')!.value).toBe('$value');
    expect(byId<HTMLInputElement>('stat-target')!.value).toBe('$value * 5');
    expect(byId<HTMLSelectElement>('compare')!.value).toBe('AT_MOST');
    expect(byId<HTMLSelectElement>('preset')!.value).toBe('d100');
    expect(levels()).toHaveLength(0);
    expect(root.querySelector('li.empty')?.textContent).toContain('No levels');
    expect(button('Save').disabled).toBe(true);
  });

  it('fills in a preset and saves it', async () => {
    const { byId, choose, levels, button, settle, root } = create();

    choose(byId<HTMLSelectElement>('preset')!, 'runequest');

    expect(byId<HTMLInputElement>('skill-target')!.value).toBe('clamp($value + $mod, 5, 95)');
    expect(levels().map((li) => li.querySelector<HTMLInputElement>('.name')!.value)).toEqual([
      'Critical',
      'Special',
      'Fumble',
    ]);
    expect(root.querySelector('.aside')?.textContent).toContain('five times its value');
    button('Save').click();
    await settle();

    expect(saveTests).toHaveBeenCalledWith(runequest);
  });

  it('edits the formulas, the comparison and the levels, Custom once they are no preset', async () => {
    const { byId, choose, type, levels, button, click, settle } = create(runequest);

    type(byId<HTMLInputElement>('skill-roll')!, ' d20 + $value ');
    type(byId<HTMLInputElement>('skill-target')!, '');
    choose(byId<HTMLSelectElement>('compare')!, 'AT_LEAST');
    choose(levels()[0].querySelector('select')!, 'mark');
    click(levels()[1].querySelector<HTMLButtonElement>('button.trash')!);
    click(button('Add level'));
    const added = levels()[2];
    type(added.querySelector<HTMLInputElement>('.name')!, ' Botch ');
    type(added.querySelector<HTMLInputElement>('.formula')!, '$dice == 1');
    choose(added.querySelector('select')!, 'failure');

    expect(byId<HTMLSelectElement>('preset')!.value).toBe('');
    button('Save').click();
    await settle();

    expect(saveTests).toHaveBeenCalledWith({
      ...runequest,
      skillRoll: 'd20 + $value',
      skillTarget: '',
      compare: 'AT_LEAST',
      levels: [
        { ...runequest.levels[0], success: null },
        runequest.levels[2],
        { name: 'Botch', when: '$dice == 1', success: false },
      ],
    });
  });

  it('says what is missing before it can be saved', () => {
    const { byId, type, choose, button, click, levels, difficulties, field, problem } = create();

    type(byId<HTMLInputElement>('stat-roll')!, ' ');
    expect(problem()).toBe('Give what is rolled for a skill and for a stat.');
    type(byId<HTMLInputElement>('stat-roll')!, 'd100');
    click(button('Add level'));
    // A level that succeeds or fails needs no name, only a condition.
    expect(problem()).toBe('Give every level its condition.');
    type(levels()[0].querySelector<HTMLInputElement>('.formula')!, '$roll == 1');
    expect(problem()).toBeNull();
    choose(levels()[0].querySelector('select')!, 'mark');
    expect(problem()).toBe('Give a name to every level that only marks the roll.');
    type(levels()[0].querySelector<HTMLInputElement>('.name')!, 'Critical');
    click(button('Add level'));
    type(levels()[1].querySelector<HTMLInputElement>('.name')!, 'Critical');
    expect(problem()).toBe('Give the level Critical its condition.');
    // Levels may share a name: the same result in different bands.
    type(levels()[1].querySelector<HTMLInputElement>('.formula')!, '$roll == 2');
    expect(problem()).toBeNull();
    click(levels()[1].querySelector<HTMLButtonElement>('.confirm-toggle')!);
    expect(problem()).toBe("Give every level's confirmation a roll and a target.");
    type(field(levels()[1], 'Confirmation roll'), '1T20');
    type(field(levels()[1], 'Confirmation target'), '$value');

    click(button('Add difficulty'));
    expect(problem()).toBe('Give every difficulty a name.');
    type(field(difficulties()[0], 'Difficulty name'), 'Normal');
    click(button('Add difficulty'));
    type(field(difficulties()[1], 'Difficulty name'), ' normal ');
    expect(problem()).toBe('Two difficulties have the same name.');
    type(field(difficulties()[1], 'Difficulty name'), 'Kritisk');
    click(difficulties()[1].querySelector<HTMLButtonElement>('.confirm-toggle')!);
    expect(problem()).toBe("Give every difficulty's first roll a roll and a target.");
    type(field(difficulties()[1], 'First roll'), '1T20');
    type(field(difficulties()[1], "First roll's target"), '1');
    expect(problem()).toBeNull();
    expect(button('Save').disabled).toBe(false);
  });

  it('adds difficulties and confirmations, and takes them away again, saving what is left', async () => {
    const { type, choose, button, click, levels, difficulties, field, settle } = create();

    click(button('Add level'));
    type(levels()[0].querySelector<HTMLInputElement>('.name')!, 'Fummel');
    type(levels()[0].querySelector<HTMLInputElement>('.formula')!, ' $roll == 100 ');
    choose(levels()[0].querySelector('select')!, 'failure');
    const toggle = () => levels()[0].querySelector<HTMLButtonElement>('.confirm-toggle')!;
    click(toggle());
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    type(field(levels()[0], 'Confirmation roll'), ' d100 ');
    type(field(levels()[0], 'Confirmation target'), '$value');
    choose(
      levels()[0].querySelector<HTMLSelectElement>('[aria-label="Confirmed when"]')!,
      'FAILURE',
    );
    click(button('Add difficulty'));
    type(field(difficulties()[0], 'Difficulty name'), 'Normal');
    click(button('Add difficulty'));
    type(field(difficulties()[1], 'Difficulty name'), 'Hard');
    type(field(difficulties()[1], 'Difficulty target'), ' floor($target / 2) ');
    click(button('Add difficulty'));
    type(field(difficulties()[2], 'Difficulty name'), 'Gone');
    click(difficulties()[2].querySelector<HTMLButtonElement>('button.trash')!);
    button('Save').click();
    await settle();

    expect(saveTests).toHaveBeenLastCalledWith({
      ...DEFAULT_TESTS,
      levels: [
        {
          name: 'Fummel',
          when: '$roll == 100',
          success: false,
          confirm: { roll: 'd100', target: '$value' },
          confirmedBy: 'FAILURE',
        },
      ],
      difficulties: [
        { name: 'Normal', target: '' },
        { name: 'Hard', target: 'floor($target / 2)' },
      ],
    });

    click(toggle());
    expect(field(levels()[0], 'Confirmation roll')).toBeNull();
    button('Save').click();
    await settle();
    expect(saveTests.mock.lastCall![0].levels).toEqual([
      { name: 'Fummel', when: '$roll == 100', success: false },
    ]);
  });

  it("shows a preset's confirmations and first rolls", () => {
    const { byId, choose, levels, difficulties, field } = create();

    choose(byId<HTMLSelectElement>('preset')!, 'dod1985');

    expect(levels()).toHaveLength(8);
    expect(field(levels()[0], 'Confirmation target').value).toBe('$value');
    expect(field(levels()[1], 'Confirmation target')).toBeNull();
    expect(levels()[6].querySelector<HTMLInputElement>('.name')!.value).toBe('');
    expect(difficulties().map((d) => field(d, 'Difficulty name').value)).toEqual([
      'Normal',
      'Lätt',
      'Svår',
      'Kritisk',
    ]);
    expect(field(difficulties()[3], "First roll's target").value).toBe('1');
  });

  it('adds at most ten levels', () => {
    const { button, levels } = create({
      ...DEFAULT_TESTS,
      levels: Array.from({ length: 10 }, (_, i) => ({
        name: `L${i}`,
        when: `$roll == ${i}`,
        success: true,
      })),
    });

    expect(levels()).toHaveLength(10);
    expect(button('Add level').disabled).toBe(true);
  });

  it("says why the server refused the rules, and keeps the GM's draft", async () => {
    saveTests.mockRejectedValue(
      new HttpErrorResponse({
        status: 400,
        error: { message: 'The skill roll: there is no stat, attribute or derived value LUCK' },
      }),
    );
    const { byId, type, button, settle, root } = create();

    type(byId<HTMLInputElement>('skill-roll')!, 'd100 + $LUCK');
    button('Save').click();
    await settle();

    expect(root.querySelector('app-save-bar')?.textContent).toContain('LUCK');
    expect(byId<HTMLInputElement>('skill-roll')!.value).toBe('d100 + $LUCK');
  });

  it('starts again from the saved rules when they change, and Revert goes back to them', () => {
    const { board, byId, type, button, click } = create();

    type(byId<HTMLInputElement>('skill-roll')!, '1T20');
    click(button('Revert'));
    expect(byId<HTMLInputElement>('skill-roll')!.value).toBe('d100');

    board.set({ settings: { tests: runequest } });
    TestBed.tick();
    expect(byId<HTMLSelectElement>('preset')!.value).toBe('runequest');
  });
});
