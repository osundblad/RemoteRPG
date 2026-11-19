import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../core/api.service';
import { LibraryImage, LibraryLabel } from '../core/models';
import { LibraryBrowser } from './library-browser';

const LION: LibraryLabel = { id: 'l1', name: 'lion', count: 2 };
const STATUE: LibraryLabel = { id: 'l2', name: 'statue', count: 1 };

const image = (id: string, name: string, labels: LibraryLabel[] = []): LibraryImage => ({
  id,
  name,
  contentType: 'image/png',
  width: 10,
  height: 10,
  labels: labels.map(({ id, name }) => ({ id, name })),
  createdAt: '',
});

function setup(options: { canEdit?: boolean; pick?: boolean; more?: boolean } = {}) {
  const api = {
    libraryLabels: vi.fn(() => of([LION, STATUE])),
    libraryImages: vi.fn((_name: string, _labels: readonly string[], page: number) =>
      of({
        images:
          page === 0
            ? [image('a', 'Stone lion', [LION, STATUE]), image('b', 'Lion')]
            : [image('c', 'Old lion')],
        more: page === 0 && !!options.more,
      }),
    ),
    libraryImageUrl: (id: string, size?: number) => `/lib/${id}?size=${size}`,
    uploadLibraryImage: vi.fn(() => of(image('n', 'New'))),
    renameLibraryImage: vi.fn((id: string, name: string) => of(image(id, name))),
    deleteLibraryImage: vi.fn(() => of(undefined)),
    addLibraryLabel: vi.fn((id: string) => of(image(id, 'Lion', [LION]))),
    removeLibraryLabel: vi.fn((id: string) => of(image(id, 'Stone lion', [STATUE]))),
    createLabel: vi.fn((name: string) => of({ id: 'l3', name, count: 0 })),
    renameLabel: vi.fn((id: string, name: string) => of({ id, name, count: 2 })),
    deleteLabel: vi.fn(() => of(undefined)),
  };
  TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
  const fixture = TestBed.createComponent(LibraryBrowser);
  fixture.componentRef.setInput('canEdit', !!options.canEdit);
  fixture.componentRef.setInput('pick', !!options.pick);
  const picked: LibraryImage[] = [];
  fixture.componentInstance.picked.subscribe((i) => picked.push(i));
  const el: HTMLElement = fixture.nativeElement;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.trim().startsWith(text),
    ) as HTMLButtonElement;
  const names = () =>
    [...el.querySelectorAll('.card .name')].map(
      (n) => (n as HTMLInputElement).value || n.textContent?.trim(),
    );
  return { fixture, el, api, picked, settle, button, names };
}

describe('LibraryBrowser', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('shows the labels and the pictures, newest first, with their labels', async () => {
    const { el, settle, names } = setup();
    await settle();

    expect(
      [...el.querySelectorAll('.chip')].map((c) => c.textContent?.replace(/\s+/g, ' ').trim()),
    ).toEqual(['lion 2', 'statue 1']);
    expect(names()).toEqual(['Stone lion', 'Lion']);
    expect(el.querySelector('.card img')?.getAttribute('src')).toBe('/lib/a?size=256');
    expect([...el.querySelectorAll('.card')][0].querySelectorAll('.tag')).toHaveLength(2);
    expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
  });

  it('searches by the chosen labels, and by name after a pause in typing', async () => {
    const { el, api, settle, button } = setup();
    await settle();

    button('lion').click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l1'], 0);
    button('statue').click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('', ['l1', 'l2'], 0);

    const search = el.querySelector('input[name="libraryName"]') as HTMLInputElement;
    search.value = 'stone';
    search.dispatchEvent(new Event('input'));
    expect(api.libraryImages).not.toHaveBeenLastCalledWith('stone', expect.anything(), 0);
    await vi.advanceTimersByTimeAsync(300);
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('stone', ['l1', 'l2'], 0);

    button('Clear labels').click();
    await settle();
    expect(api.libraryImages).toHaveBeenLastCalledWith('stone', [], 0);
  });

  it('shows more pictures on request', async () => {
    const { settle, button, names } = setup({ more: true });
    await settle();

    button('Show more').click();
    await settle();

    expect(names()).toEqual(['Stone lion', 'Lion', 'Old lion']);
    expect(button('Show more')).toBeUndefined();
  });

  it('chooses a picture with a click when picking, with no tools for changing the library', async () => {
    const { el, picked, settle } = setup({ pick: true, canEdit: true });
    await settle();

    (el.querySelector('button[aria-label="Choose Lion"]') as HTMLButtonElement).click();

    expect(picked.map((i) => i.id)).toEqual(['b']);
    expect(el.querySelector('input[name="libraryUpload"]')).toBeNull();
  });

  describe('for an admin', () => {
    it('uploads pictures with the chosen labels', async () => {
      const { el, api, settle, button } = setup({ canEdit: true });
      await settle();
      button('lion').click();
      await settle();

      const input = el.querySelector('input[name="libraryUpload"]') as HTMLInputElement;
      const files = [new File(['x'], 'a.png'), new File(['y'], 'b.png')];
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
      await settle();

      expect(api.uploadLibraryImage).toHaveBeenCalledTimes(2);
      expect(api.uploadLibraryImage).toHaveBeenCalledWith(files[0], ['l1']);
    });

    it('renames, labels and deletes a picture', async () => {
      const { el, api, settle, button, names } = setup({ canEdit: true });
      await settle();

      const name = el.querySelector('input[aria-label="Name of Lion"]') as HTMLInputElement;
      name.value = 'Big lion';
      name.dispatchEvent(new Event('change'));
      await settle();
      expect(api.renameLibraryImage).toHaveBeenCalledWith('b', 'Big lion');
      expect(names()).toContain('Big lion');

      const add = el.querySelector(
        'select[aria-label="Add a label to Big lion"]',
      ) as HTMLSelectElement;
      add.value = 'l1';
      add.dispatchEvent(new Event('change'));
      await settle();
      expect(api.addLibraryLabel).toHaveBeenCalledWith('b', 'l1');

      (
        el.querySelector('button[aria-label="Take lion off Stone lion"]') as HTMLButtonElement
      ).click();
      await settle();
      expect(api.removeLibraryLabel).toHaveBeenCalledWith('a', 'l1');

      (el.querySelector('button[aria-label="Delete Stone lion"]') as HTMLButtonElement).click();
      await settle();
      button('Delete').click();
      // Deleting waits for the server, then reloads the labels.
      await settle();
      await settle();
      expect(api.deleteLibraryImage).toHaveBeenCalledWith('a');
      expect(names()).not.toContain('Stone lion');
    });

    it('adds, renames and deletes labels', async () => {
      const { el, api, settle, button } = setup({ canEdit: true });
      await settle();

      const add = el.querySelector('input[name="newLabel"]') as HTMLInputElement;
      add.value = 'stone';
      add.form!.dispatchEvent(new Event('submit'));
      await settle();
      expect(api.createLabel).toHaveBeenCalledWith('stone');
      expect(add.value).toBe('');

      const rename = el.querySelector('input[aria-label="Name of label lion"]') as HTMLInputElement;
      rename.value = 'big cat';
      rename.dispatchEvent(new Event('change'));
      await settle();
      expect(api.renameLabel).toHaveBeenCalledWith('l1', 'big cat');

      (el.querySelector('button[aria-label="Delete label statue"]') as HTMLButtonElement).click();
      await settle();
      button('Delete').click();
      await settle();
      expect(api.deleteLabel).toHaveBeenCalledWith('l2');
    });

    it('says when a change fails', async () => {
      const { el, api, settle } = setup({ canEdit: true });
      api.createLabel.mockReturnValue(throwError(() => new Error('conflict')));
      await settle();

      const add = el.querySelector('input[name="newLabel"]') as HTMLInputElement;
      add.value = 'lion';
      add.form!.dispatchEvent(new Event('submit'));
      await settle();

      expect(el.querySelector('.error')?.textContent).toContain('Could not add the label lion');
    });
  });
});
