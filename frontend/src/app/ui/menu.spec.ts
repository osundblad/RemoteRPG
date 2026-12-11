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

/** A menu shown as an icon alone, its items values to pick from. */
@Component({
  imports: [Menu, MenuItem],
  template: `
    <app-menu
      label="Size"
      icon="ruler"
      iconOnly
      align="start"
      [buttonLabel]="'Size: ' + picked"
      title="Pick a size"
    >
      @for (size of sizes; track size) {
        <button appMenuItem [menuChecked]="picked === size" (click)="picked = size">
          {{ size }}
        </button>
      }
      <p class="menu-note">Only here.</p>
    </app-menu>
  `,
})
class PickHost {
  readonly sizes = ['Small', 'Large'];
  picked = 'Small';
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

  describe('its list, above everything so that no panel cuts it off', () => {
    /** The list as the browser shows it: a popover, 200 by 120 pixels, its button at the given place. */
    function lay(panel: HTMLElement, trigger: HTMLElement, button: DOMRect) {
      const popover = panel as HTMLElement & { showPopover: () => void; hidePopover: () => void };
      popover.showPopover = vi.fn();
      popover.hidePopover = vi.fn();
      Object.defineProperty(panel, 'offsetWidth', { value: 200, configurable: true });
      Object.defineProperty(panel, 'offsetHeight', { value: 120, configurable: true });
      const rect = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(button);
      return { popover, rect };
    }
    const at = (panel: HTMLElement) => [panel.style.left, panel.style.top];

    it('lies in the top layer under its button, lined up with its right edge, and leaves it when closed', async () => {
      const { trigger, panel, items, render } = await create();
      expect(panel.getAttribute('popover')).toBe('manual');
      const { popover } = lay(panel, trigger, new DOMRect(300, 100, 40, 30));

      trigger.click();
      render();
      expect(popover.showPopover).toHaveBeenCalledTimes(1);
      expect(at(panel)).toEqual(['140px', '134px']);

      items()[0].click();
      render();
      expect(popover.hidePopover).toHaveBeenCalledTimes(1);
      expect(panel.hidden).toBe(true);
    });

    it('goes above its button when there is no room below, and follows it as the page scrolls', async () => {
      const { trigger, panel, render } = await create();
      const { rect } = lay(panel, trigger, new DOMRect(300, innerHeight - 60, 40, 30));
      trigger.click();
      render();
      expect(at(panel)).toEqual(['140px', `${innerHeight - 60 - 120 - 4}px`]);

      rect.mockReturnValue(new DOMRect(250, 100, 40, 30));
      window.dispatchEvent(new Event('scroll'));
      render();
      expect(at(panel)).toEqual(['90px', '134px']);
    });

    it('lines up with the left edge of its button when it starts there', async () => {
      vi.useFakeTimers();
      const fixture = TestBed.createComponent(PickHost);
      document.body.append(fixture.nativeElement);
      fixture.detectChanges();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      const trigger = root.querySelector<HTMLButtonElement>('.menu-trigger')!;
      const panel = root.querySelector<HTMLElement>('[role=menu]')!;
      lay(panel, trigger, new DOMRect(300, 100, 40, 30));

      trigger.click();
      fixture.detectChanges();
      vi.runAllTimers();
      expect(at(panel)).toEqual(['300px', '134px']);
    });
  });

  describe('as an icon picking a value', () => {
    async function pick() {
      vi.useFakeTimers();
      const fixture = TestBed.createComponent(PickHost);
      document.body.append(fixture.nativeElement);
      fixture.detectChanges();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      const trigger = root.querySelector<HTMLButtonElement>('.menu-trigger')!;
      const items = () => [...root.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')];
      return { fixture, root, trigger, items };
    }

    it('shows the icon alone, its words and the value picked as its name, with no chevron', async () => {
      const { root, trigger } = await pick();
      expect(trigger.textContent!.trim()).toBe('');
      expect(trigger.getAttribute('aria-label')).toBe('Size: Small');
      expect(trigger.classList).toContain('icon');
      expect(trigger.classList).not.toContain('small');
      expect(trigger.querySelectorAll('app-icon')).toHaveLength(1);
      expect(root.querySelector('app-menu')?.classList).toContain('icon-only');
      expect(root.querySelector('[role=menu]')?.getAttribute('aria-label')).toBe('Size');
      expect(root.querySelector('.menu-note')?.textContent).toContain('Only here.');
    });

    it('marks the value picked, goes round the values with the arrow keys, and closes on a pick', async () => {
      const { fixture, trigger, items } = await pick();
      expect(items().map((i) => i.getAttribute('aria-checked'))).toEqual(['true', 'false']);

      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      fixture.detectChanges();
      vi.runAllTimers();
      expect(document.activeElement).toBe(items()[0]);
      items()[0].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
      );
      expect(document.activeElement).toBe(items()[1]);

      items()[1].click();
      fixture.detectChanges();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(items().map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'true']);
      expect(trigger.getAttribute('aria-label')).toBe('Size: Large');
    });
  });
});
