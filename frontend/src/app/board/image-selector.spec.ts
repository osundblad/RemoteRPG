import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ImageInfo } from '../core/models';
import { ImageSelector } from './image-selector';

const images: ImageInfo[] = [
  { id: 'i1', name: 'Dark Cave', type: 'TOKEN', contentType: 'image/png', createdAt: '' },
  { id: 'i2', name: 'Forest Clearing', type: 'TOKEN', contentType: 'image/png', createdAt: '' },
  { id: 'i3', name: 'Dungeon Entrance', type: 'TOKEN', contentType: 'image/png', createdAt: '' },
];

async function setup(configure?: (fixture: ReturnType<typeof TestBed.createComponent<ImageSelector>>) => void) {
  const fixture = TestBed.createComponent(ImageSelector);
  fixture.componentRef.setInput('imageType', 'TOKEN');
  fixture.componentRef.setInput('loadImages', () => Promise.resolve(images));
  fixture.componentRef.setInput('imageUrl', (id: string) => `/img/${id}`);
  configure?.(fixture);
  fixture.detectChanges();
  const chosen: string[] = [];
  const files: string[] = [];
  fixture.componentInstance.imageChosen.subscribe((image) => chosen.push(image.id));
  fixture.componentInstance.fileChosen.subscribe((file) => files.push(file.name));
  const el: HTMLElement = fixture.nativeElement;
  const field = el.querySelector('input[type=search]') as HTMLInputElement;
  field.dispatchEvent(new Event('focus'));
  await fixture.whenStable();
  fixture.detectChanges();
  const type = (value: string) => {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  return { fixture, el, chosen, files, type };
}

describe('ImageSelector', () => {
  it('filters the images by a regular expression on the name', async () => {
    const { el, type } = await setup();
    type('^d');
    const items = Array.from(el.querySelectorAll('ul.images li'));
    expect(items.map((li) => li.textContent?.trim())).toEqual(['Dark Cave', 'Dungeon Entrance']);
  });

  it('reports an invalid pattern without crashing', async () => {
    const { el, type } = await setup();
    type('(');
    expect(el.querySelector('ul.images')).toBeNull();
    expect(el.textContent).toContain('Invalid search pattern.');
  });

  it('shows nothing until something is typed', async () => {
    const { el } = await setup();
    expect(el.querySelector('ul.images')).toBeNull();
  });

  it('emits the chosen existing image', async () => {
    const { el, chosen, type } = await setup();
    type('forest');
    (el.querySelector('ul.images button') as HTMLButtonElement).click();
    expect(chosen).toEqual(['i2']);
  });

  it('emits an uploaded file', async () => {
    const { el, files } = await setup();
    const input = el.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'goblin.png', { type: 'image/png' })],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    expect(files).toEqual(['goblin.png']);
  });

  it('shows an uploaded file under the DB name, without its extension', async () => {
    const { fixture, el } = await setup((f) => f.componentRef.setInput('title', 'Picture'));
    const input = el.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'Red Dragon.png', { type: 'image/png' })],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Picture: Red Dragon');
  });

  it('labels the file picker "Select File"', async () => {
    const { el } = await setup();
    expect(el.querySelector('.file-button')?.textContent?.trim().startsWith('Select File')).toBe(
      true,
    );
  });

  it('shows no heading without a title', async () => {
    const { el } = await setup();
    expect(el.querySelector('.hint')).toBeNull();
  });

  it('adds the chosen image name after the title', async () => {
    const { fixture, el, type } = await setup((f) => f.componentRef.setInput('title', 'Picture'));
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Picture');
    type('forest');
    (el.querySelector('ul.images button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Picture: Forest Clearing');
  });

  it('keeps a picked name through a momentary null reset key, until the key truly changes', async () => {
    const { fixture, el, type } = await setup((f) => {
      f.componentRef.setInput('title', 'Picture');
      f.componentRef.setInput('resetKey', 't1');
    });
    type('forest');
    (el.querySelector('ul.images button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Picture: Forest Clearing');

    // A momentary null (a resync) keeps the name.
    fixture.componentRef.setInput('resetKey', null);
    fixture.detectChanges();
    fixture.componentRef.setInput('resetKey', 't1');
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Picture: Forest Clearing');

    // A different key forgets it.
    fixture.componentRef.setInput('resetKey', 't2');
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Picture');
  });

  it('shows the trashcan only when the image can be cleared', async () => {
    const { fixture, el } = await setup();
    expect(el.querySelector('button.trash')).toBeNull();
    fixture.componentRef.setInput('clearable', true);
    fixture.detectChanges();
    expect(el.querySelector('.file-row button.trash')).toBeTruthy();
  });

  it('clears the image only after the warning is confirmed', async () => {
    const { fixture, el } = await setup((f) => {
      f.componentRef.setInput('imageType', 'BACKGROUND');
      f.componentRef.setInput('clearable', true);
    });
    let cleared = 0;
    fixture.componentInstance.cleared.subscribe(() => cleared++);
    const dialog = () => el.querySelector('[role=dialog]');

    (el.querySelector('button.trash') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(dialog()?.textContent).toContain('Remove background?');
    (dialog()?.querySelector('button:not(.danger)') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(dialog()).toBeNull();
    expect(cleared).toBe(0);

    (el.querySelector('button.trash') as HTMLButtonElement).click();
    fixture.detectChanges();
    (dialog()?.querySelector('button.danger') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(dialog()).toBeNull();
    expect(cleared).toBe(1);
  });

  it('names the current image in the heading once the list is loaded', async () => {
    const fixture = TestBed.createComponent(ImageSelector);
    fixture.componentRef.setInput('imageType', 'TOKEN');
    fixture.componentRef.setInput('title', 'Picture');
    fixture.componentRef.setInput('loadImages', () => Promise.resolve(images));
    fixture.componentRef.setInput('currentImageId', 'i3');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Picture: Dungeon Entrance');
  });
});
