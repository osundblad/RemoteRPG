import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Modal } from './modal';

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
    <app-modal heading="Second" />
  `,
})
class Host {
  readonly closeOnBackdrop = signal(true);
  cancels = 0;
}

describe('Modal', () => {
  function create(closeOnBackdrop = true) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.closeOnBackdrop.set(closeOnBackdrop);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { host: fixture.componentInstance, root, dialog: root.querySelector('[role=dialog]')! };
  }

  it('shows the heading, labelling the dialog, and the content under it', () => {
    const { root, dialog } = create();
    const heading = dialog.querySelector('h2')!;
    expect(heading.textContent).toBe('Edit table');
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(dialog.querySelector('.body')?.textContent).toBe('The content');
    const ids = [...root.querySelectorAll('h2')].map((h) => h.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('cancels with Escape and a click on the backdrop, not inside', () => {
    const { host, root, dialog } = create();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    (dialog as HTMLElement).click();
    (root.querySelector('.backdrop') as HTMLElement).click();
    expect(host.cancels).toBe(2);
  });

  it('can keep the backdrop from closing it', () => {
    const { host, root } = create(false);
    (root.querySelector('.backdrop') as HTMLElement).click();
    expect(host.cancels).toBe(0);
  });
});
