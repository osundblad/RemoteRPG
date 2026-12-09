import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SaveBar } from './save-bar';
import { SaveRun } from './save-run';

/**
 * Gives the bar its inputs: {@code saving}, {@code saved} and {@code error} on its {@link SaveRun}, the others as
 * inputs of their own.
 */
function setInputs(
  fixture: ComponentFixture<SaveBar>,
  run: SaveRun,
  inputs: Record<string, unknown>,
): void {
  for (const [name, value] of Object.entries(inputs)) {
    if (name === 'saving' || name === 'saved') {
      run[name].set(value as boolean);
    } else if (name === 'error') {
      run.error.set(value as string | null);
    } else {
      fixture.componentRef.setInput(name, value);
    }
  }
}

describe('SaveBar', () => {
  function create(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(SaveBar);
    const run = new SaveRun();
    fixture.componentRef.setInput('run', run);
    setInputs(fixture, run, { dirty: false, ...inputs });
    fixture.detectChanges();
    const events: string[] = [];
    fixture.componentInstance.revert.subscribe(() => events.push('revert'));
    fixture.componentInstance.save.subscribe(() => events.push('save'));
    const root = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    return { root, events, button };
  }

  it('puts its buttons at the far end, after what it says, under a table', () => {
    const { root } = create({ dirty: true, problem: 'Name every stat.' });
    const parts = [...root.children].map((c) => c.className || c.textContent?.trim());
    expect(parts).toEqual(['spacer', 'problem', 'Revert', 'primary']);
    expect(root.classList).not.toContain('inline');
  });

  it('inline, after a single field: the buttons first, with nothing pushing them away, then what it says', () => {
    const { root } = create({ dirty: true, problem: 'The campaign needs a name.', inline: true });
    expect(root.classList).toContain('inline');
    const parts = [...root.children].map((c) => c.className || c.textContent?.trim());
    expect(parts).toEqual(['Revert', 'primary', 'problem']);
  });

  it('keeps Revert and Save disabled while nothing changed', () => {
    const { button } = create({ dirty: false });
    expect(button('Revert').disabled).toBe(true);
    expect(button('Save').disabled).toBe(true);
  });

  it('reverts and saves a changed draft', () => {
    const { button, events } = create({ dirty: true });
    button('Revert').click();
    button('Save').click();
    expect(events).toEqual(['revert', 'save']);
  });

  it('tells why the draft cannot be saved, and keeps Save disabled', () => {
    const { root, button } = create({ dirty: true, problem: 'Every stat needs a name.' });
    expect(root.querySelector('.problem[role=status]')?.textContent).toBe(
      'Every stat needs a name.',
    );
    expect(button('Save').disabled).toBe(true);
    expect(button('Revert').disabled).toBe(false);
  });

  it('shows why saving failed as an alert', () => {
    const { root } = create({ dirty: true, error: 'Could not save the stats.' });
    expect(root.querySelector('.problem[role=alert]')?.textContent).toBe(
      'Could not save the stats.',
    );
  });

  it('shows Saved until the draft changes again', () => {
    expect(create({ saved: true }).root.querySelector('.saved')?.textContent).toBe('Saved');
    expect(create({ saved: true, dirty: true }).root.querySelector('.saved')).toBeNull();
  });

  describe('Saved', () => {
    /** A bar whose inputs change as its parent's draft does. */
    function bar() {
      const fixture = TestBed.createComponent(SaveBar);
      const run = new SaveRun();
      fixture.componentRef.setInput('run', run);
      const set = (inputs: Record<string, unknown>) => {
        setInputs(fixture, run, inputs);
        fixture.detectChanges();
      };
      set({ dirty: false });
      const root = fixture.nativeElement as HTMLElement;
      const shown = () => root.querySelector('.saved') !== null;
      const click = (text: string) =>
        [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!.click();
      /** What a parent does on Save: saving, then saved with the draft as saved. */
      const save = () => {
        click('Save');
        set({ saving: true });
        set({ saving: false, saved: true, dirty: false });
      };
      return { set, shown, click, save };
    }

    it('shows after a save and goes once the draft changes', () => {
      const { set, shown, save } = bar();
      set({ dirty: true });
      save();
      expect(shown()).toBe(true);

      set({ dirty: true });
      expect(shown()).toBe(false);
    });

    it('stays away after Revert, until the next save', () => {
      const { set, shown, click, save } = bar();
      set({ dirty: true });
      save();
      set({ dirty: true });

      click('Revert');
      set({ dirty: false });
      expect(shown()).toBe(false);

      set({ dirty: true });
      save();
      expect(shown()).toBe(true);
    });

    it('stays away when the draft is changed back by hand', () => {
      const { set, shown, save } = bar();
      set({ dirty: true });
      save();
      set({ dirty: true });
      set({ dirty: false });
      expect(shown()).toBe(false);
    });

    it('shows after a save that is done before the bar sees it under way', () => {
      const { set, shown, click } = bar();
      set({ dirty: true });
      click('Save');
      set({ saved: true, dirty: false });
      expect(shown()).toBe(true);
    });

    it('shows after a save the parent starts itself, as with Enter in a field', () => {
      const { set, shown } = bar();
      set({ dirty: true });
      set({ saving: true });
      set({ saving: false, saved: true, dirty: false });
      expect(shown()).toBe(true);
    });

    it('stays away after a failed save is reverted', () => {
      const { set, shown, click, save } = bar();
      set({ dirty: true });
      save();
      set({ dirty: true });
      click('Save');
      set({ saving: true });
      set({ saving: false, error: 'Could not save the stats.' });
      click('Revert');
      set({ dirty: false, error: null });
      expect(shown()).toBe(false);
    });
  });

  it('disables both buttons while saving', () => {
    const { root } = create({ dirty: true, saving: true });
    const buttons = [...root.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Revert', 'Saving...']);
    expect(buttons.every((b) => b.disabled)).toBe(true);
  });
});
