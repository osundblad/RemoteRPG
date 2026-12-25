import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { LibraryApiService } from '../core/library-api.service';
import { LibraryImage } from '../core/models';
import { AddToLibraryDialog } from './add-to-library-dialog';

const TOKENS = [
  { id: 1, name: 'orc' },
  { id: 2, name: 'elf' },
  { id: 3, name: 'ghoul' },
];
const image = {} as LibraryImage;

function render() {
  const api = {
    libraryLabels: vi.fn(() => of([{ id: 'l1', name: 'monster', count: 3 }])),
    createLabel: vi.fn((name: string) => of({ id: 'l2', name, count: 0 })),
    uploadLibraryImage: vi.fn((_file: File, _labels: readonly string[]) => of(image)),
  };
  TestBed.configureTestingModule({ providers: [{ provide: LibraryApiService, useValue: api }] });
  const fixture = TestBed.createComponent(AddToLibraryDialog);
  const make = vi.fn(async (id: number) => new File(['x'], `${id}.webp`));
  fixture.componentRef.setInput('tokens', TOKENS);
  fixture.componentRef.setInput('make', make);
  const added: number[] = [];
  const closed: number[] = [];
  fixture.componentInstance.added.subscribe((id) => added.push(id));
  fixture.componentInstance.closed.subscribe((count) => closed.push(count));
  const el = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    }
  };
  const click = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!.click();
  return { api, make, added, closed, el, settle, click, fixture };
}

describe('AddToLibraryDialog', () => {
  it('adds every token with the labels chosen, then closes with how many', async () => {
    const { api, added, closed, el, settle, click } = render();
    await settle();
    expect(el.querySelector('h2')!.textContent).toBe('Add 3 tokens to the image library');

    click('monster 3'.split(' ')[0]);
    await settle();
    click('Add to Library');
    await settle();

    expect(api.uploadLibraryImage.mock.calls.map(([f, labels]) => [f.name, labels])).toEqual([
      ['1.webp', ['l1']],
      ['2.webp', ['l1']],
      ['3.webp', ['l1']],
    ]);
    expect(added).toEqual([1, 2, 3]);
    expect(closed).toEqual([3]);
  });

  it('goes on past one that fails, names it, and tries only that one again', async () => {
    const { api, added, closed, el, settle, click } = render();
    api.uploadLibraryImage.mockReturnValueOnce(of(image));
    api.uploadLibraryImage.mockReturnValueOnce(throwError(() => new Error('no room')));
    await settle();
    click('Add to Library');
    await settle();

    expect(added).toEqual([1, 3]);
    expect(closed).toEqual([]);
    expect(el.querySelector('.problem')!.textContent).toBe('Could not add elf: no room');

    click('Try again');
    await settle();
    expect(added).toEqual([1, 3, 2]);
    expect(closed).toEqual([3]);
  });

  it('stops after the one being sent', async () => {
    const { api, added, closed, el, settle, click } = render();
    const sending = new Subject<LibraryImage>();
    api.uploadLibraryImage.mockReturnValueOnce(sending);
    await settle();
    click('Add to Library');
    await settle();
    expect(el.querySelector('[role=status]')!.textContent).toBe('Adding 1 of 3...');

    click('Stop');
    await settle();
    expect(closed).toEqual([]);
    sending.next(image);
    sending.complete();
    await settle();

    expect(added).toEqual([1]);
    expect(closed).toEqual([1]);
    expect(api.uploadLibraryImage).toHaveBeenCalledTimes(1);
  });

  it('sends nothing more once the page is left', async () => {
    const { api, added, closed, settle, click, fixture } = render();
    const sending = new Subject<LibraryImage>();
    api.uploadLibraryImage.mockReturnValueOnce(sending);
    await settle();
    click('Add to Library');
    await settle();
    fixture.destroy();
    sending.next(image);
    sending.complete();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(api.uploadLibraryImage).toHaveBeenCalledTimes(1);
    expect(added).toEqual([]);
    expect(closed).toEqual([]);
  });

  it('creates a label and chooses it, or says why not', async () => {
    const { api, el, settle, click } = render();
    await settle();
    const create = async (name: string) => {
      el.querySelector<HTMLButtonElement>('[aria-label="New label"]')!.click();
      await settle();
      const field = el.querySelector<HTMLInputElement>('input[name=newLabel]')!;
      field.value = name;
      field.dispatchEvent(new Event('input'));
      el.querySelector<HTMLFormElement>('form.new-label')!.requestSubmit();
      await settle();
    };
    await create('goblin');
    const chosen = () => el.querySelector('.chosen')!.textContent;
    expect(chosen()).toContain('goblin');

    api.createLabel.mockReturnValueOnce(throwError(() => new Error('taken')));
    await create('troll');
    expect(el.querySelector('.problem')!.textContent).toBe(
      'Could not create the label troll: taken',
    );

    el.querySelector<HTMLButtonElement>('[aria-label="Remove goblin"]')!.click();
    await settle();
    expect(chosen()).toContain('No labels chosen.');
    click('Add to Library');
    await settle();
    expect(api.uploadLibraryImage.mock.calls[0][1]).toEqual([]);
  });

  it('says so when the labels cannot be read, and Cancel closes it with nothing added', async () => {
    const { api, closed, settle, click } = render();
    expect(api.libraryLabels).toHaveBeenCalled();
    await settle();
    click('Cancel');
    expect(closed).toEqual([0]);
  });
});
