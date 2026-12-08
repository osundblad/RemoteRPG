import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FileButton } from './file-button';
import { Menu, MenuItem } from './menu';

@Component({
  imports: [FileButton, Menu, MenuItem],
  template: `
    <app-menu label="Import / Export" icon="export" title="Files and templates">
      <p class="menu-heading">Start from</p>
      <button appMenuItem (click)="chosen.push('one')">One</button>
      <button appMenuItem disabled>Off</button>
      <button appMenuItem (click)="chosen.push('two')">Two</button>
      <div role="separator"></div>
      <button
        appMenuItem
        appFileButton
        accept=".yaml"
        fileInputName="layoutFile"
        (picked)="files.push($event)"
      >
        Upload
      </button>
    </app-menu>
    <button type="button" class="outside">Elsewhere</button>
  `,
})
class Host {
  readonly chosen: string[] = [];
  readonly files: File[][] = [];
}

describe('Menu', () => {
  afterEach(() => document.body.replaceChildren());

  async function create() {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector<HTMLButtonElement>('.menu-trigger')!;
    const panel = root.querySelector<HTMLElement>('[role=menu]')!;
    const items = () => [...root.querySelectorAll<HTMLButtonElement>('[role=menuitem]')];
    const render = () => {
      fixture.detectChanges();
      vi.runAllTimers();
    };
    const key = (target: HTMLElement, name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      render();
      return event;
    };
    return { fixture, root, trigger, panel, items, render, key, host: fixture.componentInstance };
  }

  afterEach(() => vi.useRealTimers());

  it('is a button that says what it holds, with the list hidden until pressed', async () => {
    const { trigger, panel, items } = await create();
    expect(trigger.textContent).toContain('Import / Export');
    expect(trigger.title).toBe('Files and templates');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.hidden).toBe(true);
    expect(panel.getAttribute('aria-label')).toBe('Import / Export');
    expect(items().map((i) => i.textContent!.trim())).toEqual(['One', 'Off', 'Two', 'Upload']);
    expect(items().every((i) => i.tabIndex === -1 && i.type === 'button')).toBe(true);
  });

  it('opens at the first item, and closes when an item is chosen', async () => {
    const { trigger, panel, items, render, host } = await create();
    trigger.click();
    render();
    expect(panel.hidden).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(items()[0]);

    items()[2].click();
    render();
    expect(host.chosen).toEqual(['two']);
    expect(panel.hidden).toBe(true);
  });

  it('closes when pressed again, or on a click outside it', async () => {
    const { root, trigger, panel, render } = await create();
    trigger.click();
    render();
    trigger.click();
    render();
    expect(panel.hidden).toBe(true);

    trigger.click();
    render();
    root.querySelector<HTMLButtonElement>('.outside')!.click();
    render();
    expect(panel.hidden).toBe(true);
  });

  it('goes round the items with the arrow keys, past the ones turned off', async () => {
    const { trigger, items, key } = await create();
    key(trigger, 'ArrowDown');
    expect(document.activeElement).toBe(items()[0]);
    key(items()[0], 'ArrowDown');
    expect(document.activeElement).toBe(items()[2]);
    key(items()[2], 'End');
    expect(document.activeElement).toBe(items()[3]);
    key(items()[3], 'ArrowDown');
    expect(document.activeElement).toBe(items()[0]);
    key(items()[0], 'ArrowUp');
    expect(document.activeElement).toBe(items()[3]);
    key(items()[3], 'Home');
    expect(document.activeElement).toBe(items()[0]);
  });

  it('closes on Escape, giving the focus back to its button and keeping the key from the page', async () => {
    const { root, trigger, panel, items, key } = await create();
    const pageKeys = vi.fn();
    root.addEventListener('keydown', pageKeys);
    key(trigger, 'ArrowDown');
    pageKeys.mockClear();
    const escape = key(items()[0], 'Escape');
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    expect(escape.defaultPrevented).toBe(true);
    expect(pageKeys).not.toHaveBeenCalled();
  });

  it('closes on Tab, as the focus leaves it', async () => {
    const { trigger, panel, items, key } = await create();
    key(trigger, 'ArrowDown');
    key(items()[0], 'Tab');
    expect(panel.hidden).toBe(true);
  });

  it('keeps a file item in the page when closed, so the file chosen still arrives', async () => {
    const { root, trigger, items, render, host } = await create();
    trigger.click();
    render();
    const input = root.querySelector<HTMLInputElement>('input[name=layoutFile]')!;
    const opened = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    items()[3].click();
    render();
    expect(opened).toHaveBeenCalled();

    const file = new File(['a: 1'], 'layout.yaml');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    expect(host.files).toEqual([[file]]);
  });
});
