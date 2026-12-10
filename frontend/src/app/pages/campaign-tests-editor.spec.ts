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
    const problem = () => root.querySelector('app-save-bar .problem')?.textContent?.trim() ?? null;
    return { board, root, byId, choose, type, button, click, levels, problem, settle };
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

    expect(byId<HTMLInputElement>('skill-target')!.value).toBe('clamp($value, 5, 95)');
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
    const { byId, type, button, click, levels, problem } = create();

    type(byId<HTMLInputElement>('stat-roll')!, ' ');
    expect(problem()).toBe('Give what is rolled for a skill and for a stat.');
    type(byId<HTMLInputElement>('stat-roll')!, 'd100');
    click(button('Add level'));
    expect(problem()).toBe('Give every level a name.');
    type(levels()[0].querySelector<HTMLInputElement>('.name')!, 'Critical');
    expect(problem()).toBe('Give the level Critical its condition.');
    type(levels()[0].querySelector<HTMLInputElement>('.formula')!, '$roll == 1');
    click(button('Add level'));
    type(levels()[1].querySelector<HTMLInputElement>('.name')!, 'critical');
    type(levels()[1].querySelector<HTMLInputElement>('.formula')!, '$roll == 2');
    expect(problem()).toBe('Two levels have the same name.');
    expect(button('Save').disabled).toBe(true);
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
