import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { boardErrors, provideBoardStore } from '../../testing/board-store';
import { FilledForm } from '../core/generator-models';
import { PendingNewOnMap } from '../core/pending-new-on-map';
import { AddedToMap, MadeText } from './add-to-map';
import { MadeOnMap } from './made-on-map';

const orc: FilledForm = { form: 'orc normal.yaml', text: 'type: NPC\nname: Orc\n' };
const wolf: FilledForm = { form: 'wolf.yaml', text: 'type: NPC\n' };
const note: FilledForm = { form: 'note.txt', text: 'Beware' };

function added(names: string[], problems: AddedToMap['problems'] = []): AddedToMap {
  return {
    mapName: 'Town',
    names,
    counts: { PC: 0, NPC: names.length, OBJECT: 0 },
    placed: [],
    problems,
  };
}

describe('MadeOnMap', () => {
  function render(filled: FilledForm[], inputs: { texts?: boolean; tellErrors?: boolean } = {}) {
    const store = {
      activeMap: signal<unknown>({ id: 'm1', name: 'Town' }),
      ...boardErrors(),
    };
    TestBed.configureTestingModule({ providers: provideBoardStore(store) });
    const fixture = TestBed.createComponent(MadeOnMap);
    const add = vi.fn((made: readonly MadeText[]) => added(made.map((m) => m.fallbackName)));
    const addOrNot = add as unknown as ReturnType<
      typeof vi.fn<(made: readonly MadeText[]) => AddedToMap | null>
    >;
    const opened = vi.fn();
    fixture.componentInstance.opened.subscribe(opened);
    fixture.componentRef.setInput('filled', filled);
    fixture.componentRef.setInput('add', add);
    fixture.componentRef.setInput('texts', inputs.texts ?? false);
    fixture.componentRef.setInput('tellErrors', inputs.tellErrors ?? false);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    const click = (label: string) => {
      button(label)!.click();
      fixture.detectChanges();
    };
    const said = (role: string) =>
      [...root.querySelectorAll(`[role=${role}]`)].map((e) => e.textContent?.trim());
    return { fixture, root, store, add: addOrNot, opened, button, click, said };
  }

  it('says what was added once it is, when it first copies the hit location tables the NPCs name', async () => {
    const { fixture, root, said, click } = render([orc]);
    let done!: (added: AddedToMap) => void;
    fixture.componentRef.setInput(
      'add',
      () => new Promise<AddedToMap>((resolve) => (done = resolve)),
    );
    fixture.detectChanges();
    click('Add to Map');
    expect(root.querySelector('p')).toBeNull();

    done({ ...added(['Orc']), tables: ['with the hit location table Orcs (from Monsters)'] });
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    expect(said('status')).toEqual([
      'Added Orc to Town, with the hit location table Orcs (from Monsters).',
    ]);
  });

  it('adds all that the forms make, named after their forms when they give no name', () => {
    const { add, button, click, said } = render([orc, note, wolf]);
    expect(button('New on Map...')).toBeUndefined();
    expect(button('Add to Map')!.title).toBe('Add all 2 to Town, the map shown on the board');
    click('Add to Map');

    expect(add).toHaveBeenCalledWith([
      { kind: 'NPC', text: orc.text, fallbackName: 'orc normal' },
      { kind: 'NPC', text: wolf.text, fallbackName: 'wolf' },
    ]);
    expect(said('status')).toEqual(['Added 2 NPCs to Town.']);
  });

  it('says of which form something was left out or not added', () => {
    const { add, click, said } = render([orc, note, orc, wolf]);
    add.mockReturnValue(
      added(
        ['Orc'],
        [
          { index: 1, added: true, details: ['mood'] },
          { index: 2, added: false, details: ['Bad'] },
        ],
      ),
    );
    click('Add to Map');

    expect(said('status')).toEqual(['Added Orc to Town.', 'orc normal.yaml 2: Left out mood.']);
    expect(said('alert')).toEqual(['wolf.yaml: Not added. Bad']);
  });

  it('names no form when there is only one, and says only what is wrong when nothing was added', () => {
    const { add, click, said } = render([orc]);
    add.mockReturnValue(added([], [{ index: 0, added: false, details: ['Bad'] }]));
    click('Add to Map');

    expect(said('status')).toEqual([]);
    expect(said('alert')).toEqual(['Not added. Bad']);
  });

  it('adds nothing while the board is loading', () => {
    const { fixture, store, add, button, click, said } = render([orc]);
    add.mockReturnValue(null);
    click('Add to Map');
    expect(said('status')).toEqual([]);

    store.activeMap.set(null);
    fixture.detectChanges();
    expect(button('Add to Map')!.disabled).toBe(true);
    expect(button('Add to Map')!.title).toBe('The board is still loading');
  });

  it('opens a single one in the form for a new one', () => {
    const { opened, click } = render([note, orc]);
    click('New on Map...');

    expect(opened).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(PendingNewOnMap).takeSheet()?.name).toBe('orc normal-2.yaml');
  });

  it('says why one cannot be opened', () => {
    const { opened, click, said } = render([
      { form: 'chest.yaml', text: 'type: Object\nname: "Chest\n' },
    ]);
    click('New on Map...');

    expect(opened).not.toHaveBeenCalled();
    expect(said('alert')).toHaveLength(1);
  });

  it('forgets what it said when something else is made', () => {
    const { fixture, click, said } = render([orc]);
    click('Add to Map');
    fixture.componentRef.setInput('filled', [wolf]);
    fixture.detectChanges();
    expect(said('status')).toEqual([]);
  });

  it('tells what the server refuses instead of what was added, where asked to', () => {
    const { fixture, store, click, said } = render([orc], { tellErrors: true });
    store.latestError.set({ text: 'An old error' });
    fixture.detectChanges();
    expect(said('alert')).toEqual([]);
    click('Add to Map');
    expect(said('alert')).toEqual([]);

    store.latestError.set({ text: 'Too many tokens' });
    fixture.detectChanges();
    expect(said('alert')).toEqual(['Too many tokens']);
    expect(said('status')).toEqual([]);
  });

  it('leaves the errors to the board elsewhere', () => {
    const { fixture, store, click, said } = render([orc]);
    click('Add to Map');
    store.latestError.set({ text: 'Too many tokens' });
    fixture.detectChanges();

    expect(said('alert')).toEqual([]);
    expect(said('status')).toEqual(['Added orc normal to Town.']);
  });

  it('shows the texts folded, where asked to, also of forms that make nothing', () => {
    const { root, button } = render([note], { texts: true });
    expect(button('Add to Map')).toBeUndefined();
    expect(root.querySelector('summary')?.textContent).toBe('The form');
    expect(root.querySelector('details')!.open).toBe(false);
    expect(root.querySelector('pre')?.textContent).toBe('Beware');
    TestBed.resetTestingModule();

    const several = render([orc, orc], { texts: true }).root;
    expect(several.querySelector('summary')?.textContent).toBe('2 forms');
    expect([...several.querySelectorAll('pre')].map((p) => p.getAttribute('aria-label'))).toEqual([
      'orc normal.yaml 1',
      'orc normal.yaml 2',
    ]);
  });

  it('is nothing when the forms make nothing', () => {
    const { root } = render([note]);
    expect(root.textContent?.trim()).toBe('');
    expect(getComputedStyle(root).display).toBe('none');
  });
});
