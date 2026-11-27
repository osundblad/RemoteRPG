import { HttpErrorResponse } from '@angular/common/http';
import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TableVariable } from '../core/generator-models';
import { GeneratorApiService } from '../core/generator-api.service';
import { TableVariablesField } from './table-variables-field';

const value: TableVariable = { name: 'value', required: true, text: false };
const ras: TableVariable = { name: 'ras', required: false, text: true };

@Component({
  imports: [TableVariablesField],
  template: `<app-table-variables
    [projectId]="projectId()"
    [table]="table()"
    [version]="version()"
    [always]="always()"
    (entered)="entered()"
  />`,
})
class Owner {
  readonly projectId = signal('p1');
  readonly table = signal<string | null>('moves');
  readonly version = signal(0);
  readonly always = signal(false);
  readonly entered = vi.fn();
  readonly field = viewChild.required(TableVariablesField);
}

/** The server's refusal of a roll; for the variables unless {@code field} says otherwise. */
function refusal(message: string, field: string | undefined = 'variables'): HttpErrorResponse {
  return new HttpErrorResponse({ status: 400, error: { message, field } });
}

describe('TableVariablesField', () => {
  let shown: HTMLElement | null = null;
  afterEach(() => {
    shown?.remove();
    shown = null;
  });

  function render(
    variables: (projectId: string, table: string) => Observable<TableVariable[]> = (_, table) =>
      of(table === 'moves' ? [value, ras] : []),
    always = false,
  ) {
    const api = { tableVariables: vi.fn(variables) };
    TestBed.configureTestingModule({
      providers: [{ provide: GeneratorApiService, useValue: api }],
    });
    const fixture = TestBed.createComponent(Owner);
    const owner = fixture.componentInstance;
    owner.always.set(always);
    const root = fixture.nativeElement as HTMLElement;
    shown = root;
    document.body.append(root);
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const box = () => root.querySelector<HTMLInputElement>('input[aria-label="Variables"]');
    const type = async (text: string) => {
      box()!.value = text;
      box()!.dispatchEvent(new Event('input'));
      await settle();
    };
    const choose = async (table: string | null) => {
      owner.table.set(table);
      await settle();
    };
    const note = () => root.querySelector('.hint')?.textContent;
    const error = () => root.querySelector('[role=alert]')?.textContent;
    const fail = async (failure: unknown, table = 'moves') => {
      const taken = owner.field().takeError(failure, 'p1', table);
      await settle();
      return taken;
    };
    return { root, api, owner, settle, box, type, choose, note, error, fail };
  }

  describe('what the table reads', () => {
    it('is hinted at, and told by whether a roll needs it', async () => {
      const { api, settle, box, note, root } = render();
      await settle();

      expect(api.tableVariables).toHaveBeenCalledWith('p1', 'moves');
      expect(box()!.placeholder).toBe("value=?, ras='?'");
      expect(note()).toBe('Needs value. Can use ras.');
      expect(box()!.getAttribute('aria-describedby')).toBe(root.querySelector('.hint')!.id);
      expect(root.querySelector('label')?.textContent?.trim()).toBe('Variables');
    });

    it('decides whether there is a field, unless it is always there', async () => {
      const sometimes = render();
      await sometimes.choose('weather');
      expect(sometimes.box()).toBeNull();
      expect(getComputedStyle(sometimes.root.querySelector('app-table-variables')!).display).toBe(
        'none',
      );
      sometimes.root.remove();
      TestBed.resetTestingModule();

      const { choose, box, note } = render(undefined, true);
      await choose('weather');
      expect(box()!.placeholder).toBe('none used');
      expect(box()!.hasAttribute('aria-describedby')).toBe(false);
      expect(note()).toBeUndefined();

      await choose(null);
      expect(box()).toBeNull();
    });

    it('is not asked for without a table', async () => {
      const { api, owner, settle, box } = render();
      owner.table.set(null);
      await settle();
      expect(api.tableVariables).not.toHaveBeenCalled();
      expect(box()).toBeNull();
    });

    it('may be anything when it cannot be loaded: the field shows an example', async () => {
      const { settle, box, note, error } = render(() => throwError(() => new Error('down')));
      await settle();
      expect(box()!.placeholder).toBe('value=31, STO=nd(3,6)');
      expect(note()).toBeUndefined();
      expect(error()).toBeUndefined();
    });

    it('is asked for again when the tables change, keeping the hint meanwhile', async () => {
      const again = new Subject<TableVariable[]>();
      const answers: Observable<TableVariable[]>[] = [of([value]), again];
      const { api, owner, settle, note } = render(() => answers.shift()!);
      await settle();
      owner.version.set(1);
      await settle();
      expect(api.tableVariables).toHaveBeenCalledTimes(2);
      expect(note()).toBe('Needs value.');

      again.next([ras]);
      await settle();
      expect(note()).toBe('Can use ras.');
    });

    it('is forgotten for another table, and a late answer about the first dropped', async () => {
      const late = new Subject<TableVariable[]>();
      const { settle, choose, box } = render((_, table) => (table === 'moves' ? late : of([])));
      await settle();
      expect(box()).toBeNull();
      await choose('weather');
      late.next([value]);
      await settle();

      expect(box()).toBeNull();
    });
  });

  describe('what is typed', () => {
    it('is given without spaces around, and kept for each table apart', async () => {
      const { owner, settle, type, choose, box } = render((_, table) =>
        of(table === 'moves' ? [value] : [ras]),
      );
      await settle();
      expect(owner.field().text()).toBe('');
      await type(' value=50 ');
      expect(owner.field().text()).toBe('value=50');

      await choose('weapons');
      expect(box()!.value).toBe('');
      expect(owner.field().text()).toBe('');
      await choose(null);
      expect(owner.field().text()).toBe('');
      await choose('moves');
      expect(box()!.value).toBe(' value=50 ');

      owner.projectId.set('p2');
      await settle();
      expect(box()!.value).toBe('');
    });

    it('tells when Enter is pressed', async () => {
      const { owner, settle, box } = render();
      await settle();
      box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(owner.entered).toHaveBeenCalledTimes(1);
    });
  });

  describe('an error', () => {
    it('about the variables shows in the field, which gets the cursor, also with something typed', async () => {
      const { settle, type, fail, error, box, root } = render();
      await settle();
      await type('valeu=3');
      expect(await fail(refusal('The table moves needs the variable value'))).toBe(true);

      expect(error()).toBe('The table moves needs the variable value');
      expect(box()!.getAttribute('aria-invalid')).toBe('true');
      expect(box()!.getAttribute('aria-describedby')?.split(' ')).toEqual([
        root.querySelector('[role=alert]')!.id,
        root.querySelector('.hint')!.id,
      ]);
      expect(document.activeElement).toBe(box());
    });

    it('is scrolled into view with the field, not only the box the cursor is in', async () => {
      const { root, settle, fail, error } = render();
      await settle();
      const host = root.querySelector('app-table-variables')!;
      let errorThen: string | null | undefined;
      host.scrollIntoView = vi.fn(() => (errorThen = error()));
      await fail(refusal('no'));

      expect(host.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
      expect(errorThen).toBe('no');
    });

    it('goes when something is typed, another table is chosen or a new roll starts', async () => {
      const { owner, settle, type, choose, fail, error, box } = render();
      await settle();
      await fail(refusal('no'));
      await type('value=3');
      expect(error()).toBeUndefined();
      expect(box()!.hasAttribute('aria-invalid')).toBe(false);

      await fail(refusal('no'));
      await choose('weather');
      await choose('moves');
      expect(error()).toBeUndefined();

      await fail(refusal('no'));
      owner.field().clearError();
      await settle();
      expect(error()).toBeUndefined();
    });

    it('of a table that seemed to read none brings up the field, which then stays', async () => {
      const { choose, type, fail, error, box } = render();
      await choose('weather');
      expect(box()).toBeNull();
      await fail(refusal('The table rain needs the variable x'), 'weather');
      expect(error()).toBe('The table rain needs the variable x');
      expect(document.activeElement).toBe(box());

      await type('x=1');
      await type('');
      expect(box()).not.toBeNull();
      await fail(refusal('again'), 'weather');
      expect(error()).toBe('again');
      await choose('moves');
      await choose('weather');
      expect(box()).not.toBeNull();
    });

    it('about anything else, or another table, is left to the owner', async () => {
      const { settle, fail, error } = render();
      await settle();

      expect(await fail(refusal('No table called x', ''))).toBe(false);
      expect(await fail(refusal('too many', 'times'))).toBe(false);
      expect(await fail(refusal(''))).toBe(false);
      expect(await fail(new Error('down'))).toBe(false);
      expect(await fail(refusal('no'), 'weather')).toBe(false);
      expect(error()).toBeUndefined();
    });
  });
});
