import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { Resource, Rest } from '../core/models';
import {
  CampaignResourcesEditor,
  optionsSummary,
  resourceOf,
  rowOf,
} from './campaign-resources-editor';

const RESTS: Rest[] = [
  { name: 'Short rest', heals: false },
  { name: 'Long rest', heals: true },
];

function resource(name: string, change: Partial<Resource> = {}): Resource {
  return {
    id: `id-${name}`,
    name,
    max: null,
    formula: null,
    ownMax: false,
    pcsOnly: false,
    rest: null,
    restEmpties: false,
    everyone: false,
    ...change,
  };
}

describe('CampaignResourcesEditor', () => {
  let saveResources: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveResources = vi.fn(async () => undefined);
  });

  function create(resources: Resource[] = [], rests?: Rest[]) {
    const board = signal({ resources, rests });
    TestBed.configureTestingModule({
      providers: [...provideBoardStore({ board, saveResources })],
    });
    const fixture = TestBed.createComponent(CampaignResourcesEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string, i = 0) =>
      [...root.querySelectorAll('button')].filter(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      )[i] as HTMLButtonElement;
    const field = (label: string, i = 0) =>
      root.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)[i];
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const choose = (select: HTMLSelectElement, value: string) => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const tick = (label: string, i = 0) => {
      const labels = [...root.querySelectorAll('label')].filter((l) =>
        l.textContent?.includes(label),
      );
      const box = labels[i].querySelector('input') as HTMLInputElement;
      box.checked = !box.checked;
      box.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const optionSelect = (label: string, i = 0) => {
      const labels = [...root.querySelectorAll('.option-grid label')].filter((l) =>
        l.textContent?.includes(label),
      );
      return labels[i].querySelector('select') as HTMLSelectElement;
    };
    const click = async (label: string, i = 0) => {
      button(label, i).click();
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    const problem = () => root.querySelector('.problem')?.textContent ?? '';
    return { root, fixture, field, type, choose, tick, optionSelect, click, button, problem };
  }

  it('starts with no resources and the one rest a campaign has without any', () => {
    const { root, field } = create();
    expect(root.textContent).toContain('No resources.');
    expect((field('Rest name') as HTMLInputElement).value).toBe('Rest');
    expect(root.querySelectorAll('[aria-label="Rest name"]')).toHaveLength(1);
  });

  it('adds a resource with a formula for its maximum, coming back on the last rest, and saves it with the rests', async () => {
    const { field, type, choose, click, problem } = create([], RESTS);

    await click('Add resource');
    expect(problem()).toContain('Every resource needs a name');
    type(field('Resource name') as HTMLInputElement, ' Magic points ');
    expect(problem()).toContain('the maximum is a number from 0 to 999');
    choose(field('Maximum of Magic points') as HTMLSelectElement, 'FORMULA');
    expect(problem()).toContain('write the formula');
    type(field('Maximum formula of Magic points') as HTMLInputElement, '$[mp]');
    expect(problem()).toContain('cannot roll on tables');
    type(field('Maximum formula of Magic points') as HTMLInputElement, ' $POW ');
    await click('Save');

    expect(saveResources).toHaveBeenCalledWith(
      [
        {
          id: null,
          name: 'Magic points',
          max: null,
          formula: '$POW',
          ownMax: false,
          pcsOnly: false,
          rest: 'Long rest',
          restEmpties: false,
          everyone: false,
        },
      ],
      RESTS,
    );
  });

  it('shows the folded options in a line and changes them', async () => {
    const { root, tick, optionSelect, choose, click } = create(
      [resource('Bennies', { max: 3 })],
      RESTS,
    );
    const summary = () => root.querySelector('.options summary')?.textContent?.trim();
    expect(summary()).toBe('PCs and NPCs · nothing brings it back');

    choose(optionSelect('For'), 'PCS');
    choose(optionSelect('Comes back on'), '0');
    tick('Counts up');
    tick('Everyone sees it');
    expect(summary()).toBe('PCs only · emptied on Short rest · everyone sees it');
    await click('Save');

    expect(saveResources.mock.calls[0][0]).toEqual([
      resource('Bennies', {
        max: 3,
        pcsOnly: true,
        rest: 'Short rest',
        restEmpties: true,
        everyone: true,
      }),
    ]);
  });

  it('keeps what a renamed rest brings back, and brings back nothing with a removed one', async () => {
    const { field, type, click } = create(
      [
        resource('Hit dice', { max: 3, rest: 'Long rest' }),
        resource('Ki', { max: 2, rest: 'Short rest' }),
      ],
      RESTS,
    );

    type(field('Rest name', 1) as HTMLInputElement, 'Night');
    await click('Remove Short rest');
    await click('Save');

    const [resources, rests] = saveResources.mock.calls[0];
    expect(rests).toEqual([{ name: 'Night', heals: true }]);
    expect(resources.map((r: Resource) => [r.name, r.rest])).toEqual([
      ['Hit dice', 'Night'],
      ['Ki', null],
    ]);
  });

  it('says what the server would refuse about the rests', async () => {
    const { field, type, click, button, problem } = create([], RESTS);

    type(field('Rest name') as HTMLInputElement, 'long REST');
    expect(problem()).toContain('two rests called Long rest');
    type(field('Rest name') as HTMLInputElement, ' ');
    expect(problem()).toContain('Every rest needs a name');
    type(field('Rest name') as HTMLInputElement, 'Short rest');
    await click('Add rest');
    await click('Add rest');
    await click('Add rest');
    expect(button('Add rest').disabled).toBe(true);
  });

  it('keeps one rest at least', () => {
    const { button } = create();
    expect(button('Remove Rest').disabled).toBe(true);
  });

  it('refuses two resources of one name and a maximum out of range, and reverts', async () => {
    const { field, type, click, button, problem, root } = create([resource('Luck', { max: 3 })]);

    type(field('Maximum number of Luck') as HTMLInputElement, '1000');
    expect(problem()).toContain('Luck: the maximum is a number from 0 to 999');
    type(field('Maximum number of Luck') as HTMLInputElement, '3');
    await click('Add resource');
    type(field('Resource name', 1) as HTMLInputElement, 'LUCK');
    expect(problem()).toContain('two resources called LUCK');
    expect(button('Save').disabled).toBe(true);

    await click('Revert');
    expect(root.querySelectorAll('[aria-label="Resource name"]')).toHaveLength(1);
    expect(problem()).toBe('');
  });

  it("saves each character's own maximum and none without a number", async () => {
    const { field, choose, click } = create([resource('Slots', { max: 2 }), resource('Arrows')]);
    expect((field('Maximum of Arrows') as HTMLSelectElement).value).toBe('NONE');

    choose(field('Maximum of Slots') as HTMLSelectElement, 'OWN');
    await click('Save');

    expect(saveResources.mock.calls[0][0].map((r: Resource) => [r.name, r.max, r.ownMax])).toEqual([
      ['Slots', null, true],
      ['Arrows', null, false],
    ]);
  });
});

describe('the rows of the resources editor', () => {
  it('finds the rest by name, ignoring case, and gives nothing for a rest the campaign has not', () => {
    expect(rowOf(resource('Ki', { rest: 'LONG rest' }), RESTS).rest).toBe(1);
    expect(rowOf(resource('Ki', { rest: 'Nap' }), RESTS).rest).toBeNull();
    expect(rowOf(resource('Ki', { formula: '$POW' }), RESTS).kind).toBe('FORMULA');
    expect(rowOf(resource('Ki', { max: 0 }), RESTS)).toMatchObject({ kind: 'NUMBER', max: '0' });
  });

  it('saves a row back as the resource it was', () => {
    const saved = resource('Ki', { max: 4, rest: 'Short rest', everyone: true });
    expect(resourceOf(rowOf(saved, RESTS), RESTS)).toEqual(saved);
  });

  it('says how a rest brings it back', () => {
    const row = rowOf(resource('Ki', { rest: 'Long rest', pcsOnly: true }), RESTS);
    expect(optionsSummary(row, RESTS)).toBe('PCs only · back on Long rest');
  });
});
