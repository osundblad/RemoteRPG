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
    expect(diagonal('Each diagonal counts 1').checked).toBe(true);
    expect(diagonal('Cones of 53°').checked).toBe(true);
    expect(button('Save').disabled).toBe(true);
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
    pick('Diagonals alternate 1, 2, 1');
    pick('Cones of 90°');
    button('Save').click();
    await settle();

    expect(saveDistances).toHaveBeenCalledWith({
      square: { size: 5, unit: 'ft' },
      diagonals: 'ALTERNATE',
      cones: 'DEGREES_90',
    });
  });

  it('says that alternate diagonals usually go with cones of 90°', () => {
    const { root, pick } = create();
    const hint = () => root.querySelector('.diagonals .hint')?.textContent?.trim() ?? null;
    expect(hint()).toBeNull();

    pick('Diagonals alternate 1, 2, 1');
    expect(hint()).toBe('Alternate diagonals usually go with 90° cones.');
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
    expect(diagonal('True distance').checked).toBe(true);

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
    expect(diagonal('Diagonals alternate 1, 2, 1').checked).toBe(true);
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
