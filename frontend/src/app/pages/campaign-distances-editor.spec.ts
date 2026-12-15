import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { Distances } from '../core/models';
import { CampaignDistancesEditor } from './campaign-distances-editor';

describe('CampaignDistancesEditor', () => {
  let saveDistances: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveDistances = vi.fn(async () => undefined);
  });

  function create(distances?: Distances) {
    /** The board's saved settings, which a save in another tab changes. */
    const board = signal({ settings: { distances } });
    TestBed.configureTestingModule({
      providers: [...provideBoardStore({ board, saveDistances })],
    });
    const fixture = TestBed.createComponent(CampaignDistancesEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const size = () =>
      root.querySelector<HTMLInputElement>('[aria-label="Campaign square: length of a square"]')!;
    const unit = () =>
      root.querySelector<HTMLInputElement>('[aria-label="Campaign square: unit"]')!;
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const diagonal = (label: string) =>
      root.querySelector<HTMLInputElement>(`input[type=radio][aria-label="${label}"]`)!;
    const pick = (label: string) => {
      diagonal(label).click();
      fixture.detectChanges();
    };
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    const problem = () => root.querySelector('app-save-bar .problem')?.textContent?.trim() ?? null;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { board, root, size, unit, type, diagonal, pick, button, problem, settle };
  }

  it('shows the defaults of a campaign that has none: squares of 1.5 m, each diagonal counting 1, cones of 53°', () => {
    const { size, unit, diagonal, button } = create();

    expect([size().value, unit().value]).toEqual(['1.5', 'm']);
    expect(diagonal('Diagonals 1,1,1 ...: each counts 1').checked).toBe(true);
    expect(diagonal('Cones of 53°').checked).toBe(true);
    expect(button('Save').disabled).toBe(true);
  });

  it('names the diagonals in a few words: 1,1,1 ..., 1,2,1 ... and exact', () => {
    const { root } = create();

    const segments = [...root.querySelectorAll('app-segmented-control[label="Diagonals"] label')];
    expect(segments.map((s) => s.textContent?.trim())).toEqual(['1,1,1 ...', '1,2,1 ...', 'exact']);
  });

  it('offers cones of 15°, 30°, 45°, 53°, 60° and 90°, narrowest first, and saves any of them', async () => {
    const { root, pick, button, settle } = create();

    const segments = [...root.querySelectorAll('app-segmented-control[label="Cones"] label')];
    expect(segments.map((s) => s.textContent?.trim())).toEqual([
      '15°',
      '30°',
      '45°',
      '53°',
      '60°',
      '90°',
    ]);
    expect(segments[3].getAttribute('title')).toBe('As wide as it is long (D&D 5e)');
    expect(segments[4].getAttribute('title')).toBe('60° wide at the tip: fits hex maps best');
    expect(segments[0].getAttribute('title')).toBe('15° wide at the tip');

    pick('Cones of 30°');
    button('Save').click();
    await settle();

    expect(saveDistances).toHaveBeenCalledWith({
      square: { size: 1.5, unit: 'm' },
      diagonals: 'EACH_COUNTS_ONE',
      cones: 'DEGREES_30',
    });
  });

  it('offers the usual units for the free text unit', () => {
    const { root, unit } = create();

    const list = root.querySelector<HTMLDataListElement>(`#${unit().getAttribute('list')}`)!;
    expect([...list.options].map((o) => o.value)).toEqual(['ft', 'm', 'yd', 'mi', 'km']);
  });

  it('saves the square typed, its unit trimmed, the diagonals and the cones picked', async () => {
    const { size, unit, type, pick, button, settle } = create();

    type(size(), '5');
    type(unit(), ' ft ');
    pick('Diagonals 1,2,1 ...: alternate');
    pick('Cones of 90°');
    button('Save').click();
    await settle();

    expect(saveDistances).toHaveBeenCalledWith({
      square: { size: 5, unit: 'ft' },
      diagonals: 'ALTERNATE',
      cones: 'DEGREES_90',
    });
  });

  it('says what the diagonals and cones are on hex maps', () => {
    const { root } = create();
    const notes = [...root.querySelectorAll('.diagonals .hint:not(.pairing)')].map((n) =>
      n.textContent?.trim(),
    );
    expect(notes).toEqual([
      'On hex maps there are no diagonal steps; there this rule counts only heights.',
      '60° fits hex maps best.',
    ]);
  });

  it('says that alternate diagonals usually go with cones of 90°', () => {
    const { root, pick } = create();
    const hint = () => root.querySelector('.diagonals .hint.pairing')?.textContent?.trim() ?? null;
    expect(hint()).toBeNull();

    pick('Diagonals 1,2,1 ...: alternate');
    expect(hint()).toBe('1,2,1 ... diagonals usually go with 90° cones.');
    pick('Cones of 90°');
    expect(hint()).toBeNull();
  });

  it('saves a square without a unit, counted in squares only', async () => {
    const { unit, type, button, settle } = create();

    type(unit(), '');
    button('Save').click();
    await settle();

    expect(saveDistances).toHaveBeenCalledWith({
      square: { size: 1.5, unit: '' },
      diagonals: 'EACH_COUNTS_ONE',
      cones: 'DEGREES_53',
    });
  });

  it.each([
    ['', 'A square must be longer than 0 and at most 100000.'],
    ['0', 'A square must be longer than 0 and at most 100000.'],
    ['100001', 'A square must be longer than 0 and at most 100000.'],
  ])('says why a square of "%s" cannot be saved', (typed, why) => {
    const { size, type, button, problem } = create();

    type(size(), typed);

    expect(problem()).toBe(why);
    expect(button('Save').disabled).toBe(true);
  });

  it('says why a unit too long cannot be saved', () => {
    const { unit, type, problem } = create();

    type(unit(), 'leagues of sea');

    expect(problem()).toBe('A unit may be at most 12 characters.');
  });

  it('starts again from the saved distances when they change, and Revert goes back to them', async () => {
    const { board, size, unit, type, diagonal, button, settle } = create({
      square: { size: 1, unit: 'm' },
      diagonals: 'TRUE_DISTANCE',
      cones: 'DEGREES_53',
    });
    expect(diagonal('Diagonals exact: true distance').checked).toBe(true);

    type(size(), '3');
    button('Revert').click();
    await settle();
    expect(size().value).toBe('1');

    board.set({
      settings: {
        distances: { square: { size: 5, unit: 'ft' }, diagonals: 'ALTERNATE', cones: 'DEGREES_90' },
      },
    });
    await settle();
    expect([size().value, unit().value]).toEqual(['5', 'ft']);
    expect(diagonal('Diagonals 1,2,1 ...: alternate').checked).toBe(true);
    expect(diagonal('Cones of 90°').checked).toBe(true);
  });

  it('says why the server refused the distances', async () => {
    saveDistances.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { message: 'Square out of range' } }),
    );
    const { size, type, button, root, settle } = create();

    type(size(), '2');
    button('Save').click();
    await settle();

    expect(root.textContent).toContain('Square out of range');
  });
});
