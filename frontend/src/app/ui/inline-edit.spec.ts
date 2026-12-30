import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { InlineEdit, InlineEditTrigger } from './inline-edit';

@Component({
  imports: [InlineEdit],
  template: `
    @for (row of rows; track row) {
      <app-inline-edit
        [trigger]="trigger()"
        [value]="value()"
        [label]="'New name of ' + row"
        [triggerLabel]="
          trigger() === 'button' ? 'Rename ' + row : row + ': double-click or press F2 to change'
        "
        name="name"
        [maxLength]="50"
        [required]="true"
        [busy]="busy()"
        [error]="error()"
        [editing]="editing() === row"
        (editingChange)="editing.set($event ? row : null)"
        (save)="saved.push(row + '=' + $event)"
        (canceled)="cancels.push(row)"
        ><strong>{{ value() }}</strong></app-inline-edit
      >
    }
    <button type="button" class="elsewhere">Elsewhere</button>
  `,
})
class Host {
  readonly rows = ['Ada', 'Bo'];
  readonly trigger = signal<InlineEditTrigger>('button');
  readonly value = signal('Ada');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** The row being edited, as a page with a list keeps it. */
  readonly editing = signal<string | null>(null);
  readonly saved: string[] = [];
  readonly cancels: string[] = [];
}

describe('InlineEdit', () => {
  let fixture: ComponentFixture<Host>;
  let root: HTMLElement;

  async function create(trigger: InlineEditTrigger = 'button') {
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.trigger.set(trigger);
    root = fixture.nativeElement as HTMLElement;
    // Attached, so the focus can be checked.
    document.body.appendChild(root);
    await settle();
    return fixture.componentInstance;
  }

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  afterEach(() => root.remove());

  const field = (row = 'Ada') =>
    root.querySelector<HTMLInputElement>(`input[aria-label="New name of ${row}"]`);
  const button = (text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  const pressKey = (target: Element, key: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

  describe('started by a button', () => {
    it('shows the value with a worded button, and opens a field with the value in it, selected', async () => {
      await create();
      const rename = root.querySelector<HTMLButtonElement>('[aria-label="Rename Ada"]')!;
      expect(rename.textContent?.trim()).toBe('Change');
      expect(rename.closest('app-inline-edit')?.querySelector('strong')?.textContent).toBe('Ada');

      rename.click();
      await settle();

      const input = field()!;
      expect(input.value).toBe('Ada');
      expect(input.name).toBe('name');
      expect(input.maxLength).toBe(50);
      expect(document.activeElement).toBe(input);
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3]);
      expect(input.closest('app-inline-edit')?.classList).toContain('editing');
      // The other row stays as it was.
      expect(field('Bo')).toBeNull();
    });

    it('hands the typed value to the page on Enter, which closes the edit; the focus goes back to the button', async () => {
      const host = await create();
      root.querySelector<HTMLButtonElement>('[aria-label="Rename Ada"]')!.click();
      await settle();

      field()!.value = '  Ada Lovelace ';
      field()!.form!.requestSubmit();
      await settle();
      expect(host.saved).toEqual(['Ada=  Ada Lovelace ']);
      expect(field()).not.toBeNull(); // open until the page has saved it

      host.value.set('Ada Lovelace');
      host.editing.set(null);
      await settle();
      expect(field()).toBeNull();
      expect(root.textContent).toContain('Ada Lovelace');
      expect(document.activeElement).toBe(root.querySelector('[aria-label="Rename Ada"]'));
    });

    it('closes without saving on Escape or Cancel, with the focus back on the button', async () => {
      const host = await create();
      root.querySelector<HTMLButtonElement>('[aria-label="Rename Ada"]')!.click();
      await settle();
      field()!.value = 'Typed';

      pressKey(field()!, 'Escape');
      await settle();
      expect(field()).toBeNull();
      expect(host.editing()).toBeNull();
      expect(host.cancels).toEqual(['Ada']);
      expect(document.activeElement).toBe(root.querySelector('[aria-label="Rename Ada"]'));

      root.querySelector<HTMLButtonElement>('[aria-label="Rename Ada"]')!.click();
      await settle();
      expect(field()!.value).toBe('Ada'); // the typed text is gone
      button('Cancel')!.click();
      await settle();
      expect(field()).toBeNull();
      expect(host.cancels).toEqual(['Ada', 'Ada']);
      expect(host.saved).toEqual([]);
      expect(document.activeElement).toBe(root.querySelector('[aria-label="Rename Ada"]'));
    });

    it('keeps the focus where it went when the edit closes, e.g. in the edit of another row', async () => {
      await create();
      root.querySelector<HTMLButtonElement>('[aria-label="Rename Ada"]')!.click();
      await settle();

      root.querySelector<HTMLButtonElement>('[aria-label="Rename Bo"]')!.click();
      await settle();
      expect(field()).toBeNull();
      expect(document.activeElement).toBe(field('Bo'));

      root.querySelector<HTMLButtonElement>('.elsewhere')!.focus();
      fixture.componentInstance.editing.set(null);
      await settle();
      expect(document.activeElement).toBe(root.querySelector('.elsewhere'));
    });
  });

  describe('started by double-click', () => {
    it('shows the value with no button, marked and described, and opens on a double-click or F2', async () => {
      await create('double-click');
      const shown = root.querySelector<HTMLElement>(
        '[aria-label="Ada: double-click or press F2 to change"]',
      )!;
      expect(shown.tabIndex).toBe(0);
      expect(shown.title).toBe('Double-click to change');
      expect(shown.textContent).toBe('Ada');
      expect(button('Change')).toBeUndefined();

      shown.dispatchEvent(new MouseEvent('dblclick'));
      await settle();
      expect(document.activeElement).toBe(field());

      pressKey(field()!, 'Escape');
      await settle();
      const again = root.querySelector<HTMLElement>(
        '[aria-label="Ada: double-click or press F2 to change"]',
      )!;
      expect(document.activeElement).toBe(again);

      pressKey(again, 'F2');
      await settle();
      expect(document.activeElement).toBe(field());
    });

    it('does not open on a single click', async () => {
      await create('double-click');
      root.querySelector<HTMLElement>('.value')!.click();
      await settle();
      expect(field()).toBeNull();
    });
  });

  it('keeps what is typed when the value changes meanwhile, and starts with the new one the next time', async () => {
    const host = await create();
    button('Change')!.click();
    await settle();
    field()!.value = 'Adalina';

    host.value.set('Ada of the Reload');
    await settle();
    expect(field()!.value).toBe('Adalina');

    button('Cancel')!.click();
    await settle();
    button('Change')!.click();
    await settle();
    expect(field()!.value).toBe('Ada of the Reload');
  });

  it('waits while the page saves, and shows why the server refused the value', async () => {
    const host = await create();
    host.editing.set('Ada');
    await settle();

    host.busy.set(true);
    await settle();
    const save = root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(save.disabled).toBe(true);
    expect(save.textContent?.trim()).toBe('Saving...');
    field()!.form!.requestSubmit();
    expect(host.saved).toEqual([]);

    host.busy.set(false);
    host.error.set('That name is taken.');
    await settle();
    expect(save.disabled).toBe(false);
    expect(save.textContent?.trim()).toBe('Save');
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('That name is taken.');
    expect(field()).not.toBeNull();
  });

  it('saves no blank value when one is required', async () => {
    const host = await create();
    host.editing.set('Ada');
    await settle();

    field()!.value = '   ';
    field()!.form!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(host.saved).toEqual([]);
  });
});
