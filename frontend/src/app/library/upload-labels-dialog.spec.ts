import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { OfferedLabels } from './offered-labels';
import { UploadLabelsDialog } from './upload-labels-dialog';

const LABELS: OfferedLabels = {
  offered: [
    { name: 'Cave', pictures: 1, isNew: true },
    { name: 'Goblin', pictures: 12, isNew: false },
  ],
  tooLong: [],
  noRoom: [],
  room: 400,
};

async function setup(labels: Partial<OfferedLabels> = {}, filterLabels: string[] = []) {
  const fixture = TestBed.createComponent(UploadLabelsDialog);
  fixture.componentRef.setInput('pictures', 15);
  fixture.componentRef.setInput('labeled', 12);
  fixture.componentRef.setInput('labels', { ...LABELS, ...labels });
  fixture.componentRef.setInput('filterLabels', filterLabels);
  const confirmed: string[][] = [];
  let canceled = 0;
  fixture.componentInstance.confirmed.subscribe((names) => confirmed.push([...names]));
  fixture.componentInstance.canceled.subscribe(() => canceled++);
  document.body.append(fixture.nativeElement);
  await fixture.whenStable();
  const el: HTMLElement = fixture.nativeElement;
  const click = async (text: string) => {
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!.click();
    await fixture.whenStable();
  };
  const text = () => el.textContent!.replace(/\s+/g, ' ');
  return { el, click, text, confirmed, canceled: () => canceled, fixture };
}

describe('UploadLabelsDialog', () => {
  it('offers the labels ticked, the new ones first, with the upload button ready', async () => {
    const { el, text, click, confirmed } = await setup();

    expect(text()).toContain('12 of 15 pictures came with labels.');
    expect([...el.querySelectorAll('legend')].map((l) => l.textContent)).toEqual([
      'New labels (1)',
      'Labels you have (1)',
    ]);
    expect(document.activeElement?.textContent?.trim()).toBe('Upload 15 pictures');

    await click('Upload 15 pictures');
    expect(confirmed).toEqual([['cave', 'goblin']]);
  });

  it.each([
    [81, 81, 'All 81 pictures came with labels.'],
    [1, 1, 'The picture came with labels.'],
    [1, 3, '1 of 3 pictures came with labels.'],
  ])('says that %i of %i came with labels', async (labeled, pictures, said) => {
    const { fixture, text } = await setup();
    fixture.componentRef.setInput('labeled', labeled);
    fixture.componentRef.setInput('pictures', pictures);
    await fixture.whenStable();

    expect(text()).toContain(said);
  });

  it('says how much the ZIP files hold, when there are any', async () => {
    const { fixture, text } = await setup();
    expect(text()).not.toContain('ZIP');

    fixture.componentRef.setInput('zipped', 'The ZIP files you chose hold 15 pictures.');
    await fixture.whenStable();

    expect(text()).toContain('The ZIP files you chose hold 15 pictures.');
  });

  it('puts on only those left ticked', async () => {
    const { el, click, confirmed, fixture } = await setup();
    const boxes = () => [...el.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];

    boxes()[0].click();
    await fixture.whenStable();
    await click('Upload 15 pictures');
    await click('None');
    expect(boxes().map((b) => b.checked)).toEqual([false, false]);
    await click('Upload 15 pictures');
    boxes()[0].click();
    await fixture.whenStable();
    await click('Upload 15 pictures');
    await click('All');
    expect(boxes().map((b) => b.checked)).toEqual([true, true]);

    expect(confirmed).toEqual([['goblin'], [], ['cave']]);
  });

  it('takes no answer from Enter still held from choosing the files', async () => {
    await setup();
    const enter = (repeat: boolean) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true }),
      );

    expect(document.activeElement?.textContent?.trim()).toBe('Upload 15 pictures');
    expect(enter(true)).toBe(false);
    expect(enter(false)).toBe(true);
  });

  it('uploads nothing when canceled', async () => {
    const { click, confirmed, canceled } = await setup();

    await click('Cancel');

    expect(canceled()).toBe(1);
    expect(confirmed).toEqual([]);
  });

  it('says which labels every picture gets, and which are left out', async () => {
    const noRoom = Array.from({ length: 12 }, (_, i) => `n${i}`);
    const { text } = await setup({ noRoom, room: 1, tooLong: ['long one'] }, ['lion', 'statue']);

    expect(text()).toContain('All 15 also get: lion and statue.');
    expect(text()).toContain('The library has room for 1 more label; left out: n0, n1,');
    expect(text()).toContain('n9 and 2 more.');
    expect(text()).toContain('Too long for a label, left out: long one.');
  });

  it('has no list when none of the labels can be put on', async () => {
    const { el, text } = await setup({ offered: [], noRoom: ['a'], room: 0 });

    expect(el.querySelector('fieldset')).toBeNull();
    expect(text()).toContain('The library has no room for more labels; left out: a.');
  });
});
