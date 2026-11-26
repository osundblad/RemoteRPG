import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LibraryLabel } from '../core/models';
import { LabelPicker } from './label-picker';

const label = (id: string, name: string, count = 0): LibraryLabel => ({ id, name, count });
const LABELS = [
  label('s', 'statue', 1),
  label('l', 'lion', 2),
  label('b', 'Beast'),
  label('a', 'animal'),
];

function setup(
  inputs: {
    chosen?: { id: string; name: string }[];
    none?: string;
    showCounts?: boolean;
    clearable?: boolean;
    create?: ((name: string) => Promise<boolean>) | null;
    labels?: LibraryLabel[];
  } = {},
) {
  const fixture = TestBed.createComponent(LabelPicker);
  fixture.componentRef.setInput('labels', inputs.labels ?? LABELS);
  fixture.componentRef.setInput('chosen', inputs.chosen ?? []);
  for (const key of ['none', 'showCounts', 'clearable', 'create'] as const) {
    if (key in inputs) {
      fixture.componentRef.setInput(key, inputs[key]);
    }
  }
  const added: string[] = [];
  const removed: string[] = [];
  let cleared = 0;
  fixture.componentInstance.added.subscribe((id) => added.push(id));
  fixture.componentInstance.removed.subscribe((id) => removed.push(id));
  fixture.componentInstance.cleared.subscribe(() => cleared++);
  const el: HTMLElement = fixture.nativeElement;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const matches = () => [...el.querySelectorAll('.match')].map((m) => m.textContent?.trim());
  const search = () => el.querySelector('input[type="search"]') as HTMLInputElement;
  const newField = () => el.querySelector('input[name="newLabel"]') as HTMLInputElement | null;
  const plus = () => el.querySelector('button[aria-label="New label"]') as HTMLButtonElement | null;
  const type = async (input: HTMLInputElement, text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  const press = async (input: HTMLElement, key: string) => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key }));
    await settle();
  };
  return {
    fixture,
    el,
    added,
    removed,
    cleared: () => cleared,
    settle,
    matches,
    search,
    newField,
    plus,
    type,
    press,
  };
}

describe('LabelPicker', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('lists the labels not chosen, A to Z, and narrows them as you type', async () => {
    const { search, settle, matches, type } = setup({ chosen: [{ id: 'l', name: 'lion' }] });
    await settle();

    expect(matches()).toEqual(['animal', 'Beast', 'statue']);
    await type(search(), 'A');
    expect(matches()).toEqual(['animal', 'Beast', 'statue']);
    await type(search(), 'st');
    expect(matches()).toEqual(['Beast', 'statue']);
  });

  it('adds a match with a click or Enter for the first, and empties the search', async () => {
    const { el, added, search, settle, matches, type, press } = setup();
    await settle();

    (el.querySelector('.match') as HTMLButtonElement).click();
    expect(added).toEqual(['a']);

    await type(search(), 'st');
    await press(search(), 'Enter');
    expect(added).toEqual(['a', 'b']);
    expect(search().value).toBe('');
    expect(matches()).toHaveLength(4);

    await type(search(), 'zebra');
    expect(matches()).toEqual([]);
    expect(el.querySelector('.matches')?.textContent).toContain('No label matches.');
    await press(search(), 'Enter');
    expect(added).toEqual(['a', 'b']);
  });

  it('shows the chosen labels as tags to take off, and clears them all when clearable', async () => {
    const chosen = [
      { id: 'l', name: 'lion' },
      { id: 's', name: 'statue' },
    ];
    const plain = setup({ chosen });
    await plain.settle();
    const remove = plain.el.querySelector('button[aria-label="Remove lion"]') as HTMLButtonElement;
    expect(remove.title).toBe('Remove lion');
    expect(remove.closest('.tag')?.textContent).toContain('lion');
    expect(plain.el.textContent).not.toContain('Clear labels');
    (plain.el.querySelector('button[aria-label="Remove statue"]') as HTMLButtonElement).click();
    expect(plain.removed).toEqual(['s']);
    TestBed.resetTestingModule();

    const clearable = setup({ chosen, clearable: true });
    await clearable.settle();
    (
      [...clearable.el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Clear labels',
      ) as HTMLButtonElement
    ).click();
    expect(clearable.cleared()).toBe(1);
  });

  it('says when none is chosen only when told what to say', async () => {
    const quiet = setup();
    await quiet.settle();
    expect(quiet.el.querySelector('.chosen')).toBeNull();
    TestBed.resetTestingModule();

    const told = setup({ none: 'No labels yet.' });
    await told.settle();
    expect(told.el.querySelector('.chosen')?.textContent).toContain('No labels yet.');
  });

  it('shows how many pictures carry each label only when asked', async () => {
    const without = setup();
    await without.settle();
    expect(without.matches()).toContain('lion');
    TestBed.resetTestingModule();

    const counted = setup({ showCounts: true });
    await counted.settle();
    expect(counted.matches().map((m) => m?.replace(/\s+/g, ' '))).toContain('lion 2');
    // The matches are buttons shaped as the global tags.
    expect(counted.el.querySelector('button.match')?.classList).toContain('tag');
  });

  it('shows at most the limit, the most used when nothing is typed, and says how many more', async () => {
    const { el, fixture, search, settle, matches, type } = setup();
    fixture.componentRef.setInput('limit', 2);
    await settle();

    // lion (2) and statue (1) are used most.
    expect(matches()).toEqual(['lion', 'statue']);
    expect(el.querySelector('.matches')?.textContent).toContain('and 2 more — type to narrow');

    await type(search(), 'a');
    // animal starts with "a"; then the most used of those containing it.
    expect(matches()).toEqual(['animal', 'statue']);
  });

  describe('with no label to offer', () => {
    const said = (el: HTMLElement) =>
      el.querySelector('.matches .hint')?.textContent?.replace(/\s+/g, ' ').trim();

    it('says there are no labels yet, and how to make one when it can', async () => {
      const viewer = setup({ labels: [] });
      await viewer.settle();
      expect(said(viewer.el)).toBe('No labels yet.');
      TestBed.resetTestingModule();

      const editor = setup({ labels: [], create: vi.fn(async () => true) });
      await editor.settle();
      expect(said(editor.el)).toBe('No labels yet. Use + to create one.');
    });

    it('says every label is chosen when they all are', async () => {
      const { el, settle } = setup({ chosen: LABELS.map(({ id, name }) => ({ id, name })) });
      await settle();
      expect(said(el)).toBe('Every label is chosen.');
    });
  });

  it('has no + without a way to create labels', async () => {
    const { plus, settle } = setup();
    await settle();
    expect(plus()).toBeNull();
  });

  describe('creating a label', () => {
    it('opens a field filled in with the search, and creates the label with Enter', async () => {
      const create = vi.fn(async () => true);
      const { el, search, settle, plus, newField, type } = setup({ create });
      await settle();
      await type(search(), 'griffin');
      expect(el.querySelector('.matches')?.textContent).toContain('Use + to create “griffin”');
      expect(plus()!.title).toBe('New label');

      plus()!.click();
      await settle();
      expect(newField()?.value).toBe('griffin');
      expect(document.activeElement).toBe(newField());
      expect(
        (el.querySelector('button[aria-label="Create label"]') as HTMLButtonElement).title,
      ).toBe('Create label');

      newField()!.form!.dispatchEvent(new Event('submit'));
      await settle();
      expect(create).toHaveBeenCalledWith('griffin');
      expect(newField()).toBeNull();
      expect(search().value).toBe('');
      expect(document.activeElement).toBe(search());
    });

    it('uses the label there is by that name, in any case, instead of creating it again', async () => {
      const create = vi.fn(async () => true);
      const { added, search, settle, plus, newField, type } = setup({ create });
      await settle();
      plus()!.click();
      await settle();

      await type(newField()!, ' Lion ');
      newField()!.form!.dispatchEvent(new Event('submit'));
      await settle();

      expect(create).not.toHaveBeenCalled();
      expect(added).toEqual(['l']);
      expect(newField()).toBeNull();
      expect(search().value).toBe('');
    });

    it('just closes the field when the label by that name is already chosen', async () => {
      const create = vi.fn(async () => true);
      const { el, added, search, settle, plus, newField, type } = setup({
        create,
        chosen: [{ id: 'l', name: 'lion' }],
      });
      await settle();
      await type(search(), 'lion');
      expect(el.querySelector('.matches')?.textContent).toContain('lion is already chosen.');

      plus()!.click();
      await settle();
      newField()!.form!.dispatchEvent(new Event('submit'));
      await settle();

      expect(create).not.toHaveBeenCalled();
      expect(added).toEqual([]);
      expect(newField()).toBeNull();
    });

    it('creates a label once when submitted again while waiting for the server', async () => {
      let answer: (created: boolean) => void = () => undefined;
      const create = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
      const { settle, plus, newField, type } = setup({ create });
      await settle();
      plus()!.click();
      await settle();
      await type(newField()!, 'griffin');

      newField()!.form!.dispatchEvent(new Event('submit'));
      newField()!.form!.dispatchEvent(new Event('submit'));
      answer(true);
      await settle();

      expect(create).toHaveBeenCalledTimes(1);
      expect(newField()).toBeNull();
    });

    it('keeps the field open with the name when creating fails', async () => {
      const create = vi.fn(async () => false);
      const { settle, plus, newField, type } = setup({ create });
      await settle();
      plus()!.click();
      await settle();

      await type(newField()!, 'griffin');
      newField()!.form!.dispatchEvent(new Event('submit'));
      await settle();

      expect(create).toHaveBeenCalledWith('griffin');
      expect(newField()?.value).toBe('griffin');
    });

    it('closes the field on Escape, or when left empty, without creating', async () => {
      const create = vi.fn(async () => true);
      const { settle, plus, newField, press } = setup({ create });
      await settle();

      plus()!.click();
      await settle();
      await press(newField()!, 'Escape');
      expect(newField()).toBeNull();
      expect(document.activeElement).toBe(plus());

      plus()!.click();
      await settle();
      newField()!.dispatchEvent(new Event('blur'));
      await settle();
      expect(newField()).toBeNull();

      plus()!.click();
      await settle();
      newField()!.form!.dispatchEvent(new Event('submit'));
      await settle();
      expect(create).not.toHaveBeenCalled();
    });
  });
});
