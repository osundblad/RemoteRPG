import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { anyModalOpen, Modal } from './modal';

@Component({
  imports: [Modal],
  template: `
    <app-modal
      heading="Edit table"
      [closeOnBackdrop]="closeOnBackdrop()"
      (cancelled)="cancels = cancels + 1"
    >
      <p class="body">The content</p>
    </app-modal>
    @if (second()) {
      <app-modal heading="Second" (cancelled)="secondCancels = secondCancels + 1">
        <button type="button" class="inside">Inside</button>
      </app-modal>
    }
  `,
})
class Host {
  readonly closeOnBackdrop = signal(true);
  readonly second = signal(false);
  cancels = 0;
  secondCancels = 0;
}

describe('Modal', () => {
  function create(closeOnBackdrop = true, second = false) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.closeOnBackdrop.set(closeOnBackdrop);
    fixture.componentInstance.second.set(second);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return {
      fixture,
      host: fixture.componentInstance,
      root,
      dialog: root.querySelector('[role=dialog]')!,
    };
  }

  const escape = (target: EventTarget) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

  it('shows the heading, labelling the dialog, and the content under it', () => {
    const { dialog } = create();
    const heading = dialog.querySelector('h2')!;
    expect(heading.textContent).toBe('Edit table');
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(dialog.querySelector('.body')?.textContent).toBe('The content');
  });

  it('gives each dialog a heading id of its own', () => {
    const { root } = create(true, true);
    const ids = [...root.querySelectorAll('h2')].map((h) => h.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('cancels with Escape and a click on the backdrop, not inside', () => {
    const { host, root, dialog } = create();
    escape(dialog);
    (dialog as HTMLElement).click();
    (root.querySelector('.backdrop') as HTMLElement).click();
    expect(host.cancels).toBe(2);
  });

  it('can keep the backdrop from closing it, Escape still cancelling with the focus outside', () => {
    const { host, root } = create(false);
    (root.querySelector('.backdrop') as HTMLElement).click();
    expect(host.cancels).toBe(0);
    (document.activeElement as HTMLElement | null)?.blur();
    escape(document.body);
    expect(host.cancels).toBe(1);
  });

  it('takes the focus when it opens, unless its content has it, and gives it back when it closes', async () => {
    const before = document.createElement('button');
    document.body.append(before);
    before.focus();
    const { fixture, root, dialog } = create();
    await fixture.whenStable();
    expect(document.activeElement).toBe(dialog);

    fixture.componentInstance.second.set(true);
    fixture.detectChanges();
    const inside = root.querySelector<HTMLButtonElement>('.inside')!;
    inside.focus();
    await fixture.whenStable();
    expect(document.activeElement).toBe(inside);

    fixture.componentInstance.second.set(false);
    fixture.detectChanges();
    expect(document.activeElement).toBe(dialog);
    fixture.destroy();
    expect(document.activeElement).toBe(before);
    before.remove();
  });

  it('tells the page whether any dialog is open, so its shortcuts can wait', () => {
    expect(anyModalOpen()).toBe(false);
    const { fixture, host } = create(true, true);
    expect(anyModalOpen()).toBe(true);

    host.second.set(false);
    fixture.detectChanges();
    expect(anyModalOpen()).toBe(true);
    fixture.destroy();
    expect(anyModalOpen()).toBe(false);
  });

  it('cancels only the top dialog with Escape', () => {
    const { host } = create(true, true);
    escape(document.body);
    expect(host.secondCancels).toBe(1);
    expect(host.cancels).toBe(0);
  });
});
