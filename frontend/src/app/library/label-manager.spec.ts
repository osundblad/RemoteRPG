import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LibraryLabel } from '../core/models';
import { LabelManager } from './label-manager';

const label = (id: string, name: string, count = 0): LibraryLabel => ({ id, name, count });
const LION = label('l', 'lion', 2);
const STONE = label('s', 'stone', 1);
const OLD = label('o', 'old', 0);
const SPARE = label('p', 'spare', 0);

function setup(labels: LibraryLabel[] = [LION, STONE, OLD, SPARE]) {
  const fixture = TestBed.createComponent(LabelManager);
  const rename = vi.fn(async () => true);
  const remove = vi.fn(async () => true);
  const removeUnused = vi.fn(async () => true);
  fixture.componentRef.setInput('labels', labels);
  fixture.componentRef.setInput('rename', rename);
  fixture.componentRef.setInput('remove', remove);
  fixture.componentRef.setInput('removeUnused', removeUnused);
  const shown: string[] = [];
  fixture.componentInstance.show.subscribe((id) => shown.push(id));
  const el: HTMLElement = fixture.nativeElement;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const chips = () =>
    [...el.querySelectorAll('.match')].map((m) => m.textContent?.replace(/\s+/g, ' ').trim());
  const chip = (name: string) =>
    [...el.querySelectorAll('.match')].find((m) =>
      m.textContent?.trim().startsWith(name),
    ) as HTMLButtonElement;
  /** The button with exactly this text, or else the first that starts with it. */
  const button = (text: string) => {
    const all = [...el.querySelectorAll('button')];
    return (all.find((b) => b.textContent?.trim() === text) ??
      all.find((b) => b.textContent?.trim().startsWith(text))) as HTMLButtonElement;
  };
  const type = async (text: string) => {
    const search = el.querySelector('input[name="manageLabelSearch"]') as HTMLInputElement;
    search.value = text;
    search.dispatchEvent(new Event('input'));
    await settle();
  };
  const unusedOnly = async (on: boolean) => {
    const box = el.querySelector('input[name="unusedOnly"]') as HTMLInputElement;
    box.checked = on;
    box.dispatchEvent(new Event('change'));
    await settle();
  };
  return {
    fixture,
    el,
    rename,
    remove,
    removeUnused,
    shown,
    settle,
    chips,
    chip,
    button,
    type,
    unusedOnly,
  };
}

describe('LabelManager', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('lists the labels A to Z with how many pictures carry them, and narrows them as you type', async () => {
    const { settle, chips, type } = setup();
    await settle();

    expect(chips()).toEqual(['lion 2', 'old 0', 'spare 0', 'stone 1']);
    await type('S');
    expect(chips()).toEqual(['spare 0', 'stone 1']);
  });

  it('shows a screenful of labels and says how many more match', async () => {
    const many = Array.from({ length: 40 }, (_, i) => label(`m${i}`, `label ${i}`));
    const { el, settle, chips } = setup(many);
    await settle();

    expect(chips()).toHaveLength(30);
    expect(el.querySelector('.matches')?.textContent).toContain('and 10 more — type to narrow');
  });

  it('lists only the unused labels when asked, and deletes them all after asking', async () => {
    const { el, removeUnused, settle, chips, button, unusedOnly } = setup();
    await settle();
    expect(button('Delete all')).toBeUndefined();

    await unusedOnly(true);
    expect(chips()).toEqual(['old 0', 'spare 0']);

    button('Delete all 2 unused labels').click();
    await settle();
    expect(removeUnused).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Delete all 2 labels that are on no picture?');
    button('Delete').click();
    await settle();
    expect(removeUnused).toHaveBeenCalledTimes(1);
  });

  it('selects a label for the tools, and lets go of it with another click', async () => {
    const { el, settle, chip } = setup();
    await settle();
    expect(el.querySelector('input[name="labelName"]')).toBeNull();

    chip('lion').click();
    await settle();
    expect(chip('lion').getAttribute('aria-pressed')).toBe('true');
    // Shown as the active button, like every selected toggle; the labels are the global tags.
    expect(chip('lion').classList).toContain('active');
    expect(chip('lion').classList).toContain('tag');
    expect(chip('old').classList).not.toContain('active');
    expect((el.querySelector('input[name="labelName"]') as HTMLInputElement).value).toBe('lion');
    expect(el.querySelector('.usage')?.textContent).toContain('On 2 pictures');

    chip('old').click();
    await settle();
    expect((el.querySelector('input[name="labelName"]') as HTMLInputElement).value).toBe('old');
    expect(el.querySelector('.usage')?.textContent).toContain('On no pictures');

    chip('old').click();
    await settle();
    expect(el.querySelector('input[name="labelName"]')).toBeNull();
  });

  it('lets go of a label in use when listing only the unused', async () => {
    const { el, settle, chip, unusedOnly } = setup();
    await settle();
    chip('lion').click();
    await settle();

    await unusedOnly(true);

    expect(el.querySelector('input[name="labelName"]')).toBeNull();
  });

  it('renames the selected label, and Escape puts its name back', async () => {
    const { el, rename, settle, chip } = setup();
    await settle();
    chip('lion').click();
    await settle();
    const name = el.querySelector('input[name="labelName"]') as HTMLInputElement;

    name.value = 'big cat';
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(name.value).toBe('lion');

    name.value = ' big cat ';
    name.dispatchEvent(new Event('change'));
    await settle();
    expect(rename).toHaveBeenCalledWith(LION, 'big cat');
  });

  it('shows the pictures that carry the selected label', async () => {
    const { shown, settle, chip, button } = setup();
    await settle();
    chip('lion').click();
    await settle();

    button('show them').click();

    expect(shown).toEqual(['l']);
  });

  it('deletes an unused label at once', async () => {
    const { el, remove, settle, chip } = setup();
    await settle();
    chip('old').click();
    await settle();

    const trash = el.querySelector('button[aria-label="Delete label old"]') as HTMLButtonElement;
    expect(trash.classList).toContain('trash');
    expect(trash.title).toBe('Delete label old');
    expect(trash.querySelector('app-icon')).not.toBeNull();
    trash.click();
    await settle();

    expect(remove).toHaveBeenCalledWith(OLD);
  });

  it('deletes a label in use only after saying on how many pictures', async () => {
    const { el, remove, settle, chip, button } = setup();
    await settle();
    chip('lion').click();
    await settle();

    (el.querySelector('button[aria-label="Delete label lion"]') as HTMLButtonElement).click();
    await settle();
    expect(remove).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Delete lion? It is on 2 pictures');

    button('Delete').click();
    await settle();
    expect(remove).toHaveBeenCalledWith(LION);
  });

  it('says one picture when a label is on one', async () => {
    const { el, settle, chip } = setup();
    await settle();
    chip('stone').click();
    await settle();

    (el.querySelector('button[aria-label="Delete label stone"]') as HTMLButtonElement).click();
    await settle();

    expect(el.querySelector('.usage')?.textContent).toContain('On 1 picture —');
    expect(el.textContent).toContain('Delete stone? It is on one picture, which keeps');
  });
});
