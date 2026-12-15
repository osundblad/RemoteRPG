import { ElementRef, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignDraft, CampaignListDraft } from './campaign-draft';

interface Row {
  id: string | null;
  name: string;
}

describe('CampaignDraft', () => {
  it('starts from a copy of what is saved, and is dirty only while it differs in content', () => {
    const saved = signal({ name: 'Total HP', used: true });
    const draft = new CampaignDraft(
      () => saved(),
      (value) => ({ ...value }),
    );
    expect(draft.draft()).toEqual({ name: 'Total HP', used: true });
    expect(draft.draft()).not.toBe(saved());
    expect(draft.dirty()).toBe(false);

    draft.draft.update((d) => ({ ...d, used: false }));
    expect(draft.dirty()).toBe(true);
    draft.draft.update((d) => ({ ...d, used: true }));
    expect(draft.dirty()).toBe(false);
  });

  it('is not dirty for the same content with its fields in another order, as the server sends a layout back', () => {
    // The client builds a part with its minimum width last; the server writes it before the part.
    const saved = signal<Record<string, unknown>>({
      id: 'f1',
      kind: 'part',
      minWidth: 100,
      part: 'stats',
    });
    const draft = new CampaignDraft(
      () => saved(),
      (value) => ({ ...value }),
    );

    draft.draft.set({ id: 'f1', kind: 'part', part: 'stats', minWidth: 100 });
    expect(draft.dirty()).toBe(false);
    draft.draft.set({ id: 'f1', kind: 'part', part: 'stats', minWidth: 120 });
    expect(draft.dirty()).toBe(true);
  });

  it('keeps the draft when the same content is saved again, and starts again from anything else saved', () => {
    const saved = signal<string[]>(['a']);
    const draft = new CampaignDraft(
      () => saved(),
      (list) => [...list],
    );
    draft.draft.set(['a', 'b']);

    // A resync after a reconnect: new objects, the same content.
    saved.set(['a']);
    expect(draft.draft()).toEqual(['a', 'b']);
    expect(draft.dirty()).toBe(true);

    saved.set(['c']);
    expect(draft.draft()).toEqual(['c']);
    expect(draft.dirty()).toBe(false);
  });

  it('keeps its changes over what is saved meanwhile when the editor can, and else starts again', () => {
    const saved = signal<string[]>(['a']);
    const rebase = vi.fn((draft: string[], before: string[], now: string[]) =>
      now.slice(0, before.length).join() === before.join()
        ? [...draft, ...now.slice(before.length)]
        : null,
    );
    const draft = new CampaignDraft(
      () => saved(),
      (list) => [...list],
      rebase,
    );

    // Without changes of its own the draft starts again, the editor not asked.
    saved.set(['a', 'b']);
    expect(draft.draft()).toEqual(['a', 'b']);
    expect(rebase).not.toHaveBeenCalled();

    draft.draft.set(['a', 'b', 'mine']);
    saved.set(['a', 'b', 'added']);
    expect(draft.draft()).toEqual(['a', 'b', 'mine', 'added']);
    expect(rebase).toHaveBeenCalledWith(['a', 'b', 'mine'], ['a', 'b'], ['a', 'b', 'added']);

    saved.set(['x']);
    expect(draft.draft()).toEqual(['x']);
    expect(draft.dirty()).toBe(false);
  });

  it('compares the draft with the copy, which may fill in what the saved value leaves out', () => {
    const saved = signal<{ name: string; box?: number | null }>({ name: 'Arm' });
    const draft = new CampaignDraft(
      () => saved(),
      (value) => ({ ...value, box: value.box ?? null }),
    );
    expect(draft.draft()).toEqual({ name: 'Arm', box: null });
    expect(draft.dirty()).toBe(false);
  });

  it('reverts to what is saved', () => {
    const saved = signal(false);
    const draft = new CampaignDraft(() => saved());
    draft.draft.set(true);
    expect(draft.dirty()).toBe(true);

    draft.revert();
    expect(draft.draft()).toBe(false);
    expect(draft.dirty()).toBe(false);
  });
});

describe('CampaignListDraft', () => {
  afterEach(() => vi.useRealTimers());

  function list(...names: string[]) {
    const saved = signal<Row[]>(names.map((name, i) => ({ id: `s${i}`, name })));
    return { saved, rows: new CampaignListDraft<Row>(() => saved()) };
  }
  const names = (rows: CampaignListDraft<Row>) => rows.draft().map((r) => r.name);

  it('edits copies of the saved rows', () => {
    const { saved, rows } = list('Strength');
    expect(rows.draft()[0]).not.toBe(saved()[0]);

    rows.update(0, { name: 'Brawn' });
    expect(rows.draft()).toEqual([{ id: 's0', name: 'Brawn' }]);
    expect(saved()[0].name).toBe('Strength');
    expect(rows.dirty()).toBe(true);
  });

  it('changes, removes and moves rows by their place', () => {
    const { rows } = list('Strength', 'Dexterity', 'Wisdom');

    rows.update(1, { name: 'Agility' });
    expect(names(rows)).toEqual(['Strength', 'Agility', 'Wisdom']);
    rows.move(2, 0);
    expect(names(rows)).toEqual(['Wisdom', 'Strength', 'Agility']);
    rows.remove(1);
    expect(names(rows)).toEqual(['Wisdom', 'Agility']);

    rows.revert();
    expect(names(rows)).toEqual(['Strength', 'Dexterity', 'Wisdom']);
    expect(rows.dirty()).toBe(false);
  });

  it('adds a row at the end and then puts the cursor in its field', () => {
    vi.useFakeTimers();
    const { rows } = list('Strength');
    const first = document.createElement('input');
    const added = document.createElement('input');
    document.body.append(first, added);
    try {
      const fields = signal<ElementRef<HTMLInputElement>[]>([new ElementRef(first)]);

      rows.addAndFocus({ id: null, name: '' }, fields);
      expect(rows.draft()).toEqual([
        { id: 's0', name: 'Strength' },
        { id: null, name: '' },
      ]);
      // The new row's field is there once the list has been drawn again.
      fields.set([new ElementRef(first), new ElementRef(added)]);
      vi.runAllTimers();

      expect(document.activeElement).toBe(added);
    } finally {
      first.remove();
      added.remove();
    }
  });

  it('copies the rows with the copy it is given', () => {
    const saved = signal([{ name: 'Sword', tags: ['sharp'] }]);
    const rows = new CampaignListDraft(
      () => saved(),
      (row) => ({ ...row, tags: [...row.tags] }),
    );
    expect(rows.draft()[0].tags).not.toBe(saved()[0].tags);
    expect(rows.dirty()).toBe(false);
  });
});
