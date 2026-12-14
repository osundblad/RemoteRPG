import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ItemLabel, countLabels } from '../core/labels';
import { ItemLabels } from './item-labels';

@Component({
  imports: [ItemLabels],
  template: `<app-item-labels
    [labels]="labels()"
    [known]="known"
    [disabled]="disabled()"
    disabledTitle="Fix the JSON first"
    (changed)="labels.set($event)"
  />`,
})
class Host {
  readonly labels = signal<readonly string[]>(['Svartfolk']);
  readonly known: ItemLabel[] = countLabels([
    ['Svartfolk'],
    ['Människor', 'Svartfolk'],
    ['Djurfolk'],
  ]);
  readonly disabled = signal(false);
}

function create() {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const host = fixture.componentInstance;
  const add = () => root.querySelector('button.add') as HTMLButtonElement;
  const find = () =>
    root.querySelector('input[aria-label="Find or create a label"]') as HTMLInputElement | null;
  const type = (text: string) => {
    find()!.value = text;
    find()!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const key = (k: string) => {
    find()!.dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true }));
    fixture.detectChanges();
  };
  const offered = () =>
    [...root.querySelectorAll('.match')].map((b) => b.textContent?.replace(/\s+/g, ' ').trim());
  const open = () => {
    add().click();
    fixture.detectChanges();
  };
  return { fixture, root, host, add, find, type, key, offered, open };
}

describe('ItemLabels', () => {
  it('shows the labels with a × each, which takes one off', () => {
    const { root, fixture, host } = create();
    const remove = root.querySelector(
      'button[aria-label="Remove label Svartfolk"]',
    ) as HTMLButtonElement;

    remove.click();
    fixture.detectChanges();

    expect(host.labels()).toEqual([]);
    expect(root.querySelector('.tag')).toBeNull();
  });

  it('offers the project labels the item lacks, with their counts, and puts a clicked one on', () => {
    const { root, fixture, host, add, find, offered, open } = create();
    expect(add().getAttribute('aria-expanded')).toBe('false');

    open();

    expect(add().getAttribute('aria-expanded')).toBe('true');
    expect(find()).not.toBeNull();
    expect(offered().sort()).toEqual(['Djurfolk 1', 'Människor 1']);
    (root.querySelector('.match') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.labels()).toHaveLength(2);
  });

  it('puts the first match on with Enter, else creates what was typed', () => {
    const { root, host, type, key, offered, open } = create();
    open();

    type('män');
    expect(offered()).toEqual(['Människor 1']);
    key('Enter');
    expect(host.labels()).toEqual(['Svartfolk', 'Människor']);

    type('Fällor');
    expect(root.querySelector('.create')?.textContent?.trim()).toBe('Create "Fällor"');
    key('Enter');
    expect(host.labels()).toEqual(['Svartfolk', 'Människor', 'Fällor']);

    // A label of the item, whatever its case, is not created again; a quote is refused.
    type('svartfolk');
    expect(root.querySelector('.create')).toBeNull();
    key('Enter');
    expect(host.labels()).toHaveLength(3);
    type('Ett "citat"');
    expect(root.querySelector('[role=status]')?.textContent).toContain("can't hold a quote");
    key('Enter');
    expect(host.labels()).toHaveLength(3);
  });

  it('closes the search on Escape, giving the focus back to its button', () => {
    const { find, key, add, open } = create();
    open();

    key('Escape');

    expect(find()).toBeNull();
    expect(document.activeElement).toBe(add());
  });

  it("can't be changed while the editor says why", () => {
    const { root, fixture, host, add } = create();
    host.disabled.set(true);
    fixture.detectChanges();

    expect(add().disabled).toBe(true);
    expect(add().title).toBe('Fix the JSON first');
    expect((root.querySelector('button.remove') as HTMLButtonElement).disabled).toBe(true);
  });
});
