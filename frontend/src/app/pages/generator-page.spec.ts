import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { GeneratorProject } from '../core/generator-models';
import { GeneratorApiService } from '../core/generator-api.service';
import { GeneratorPage } from './generator-page';

const wood: GeneratorProject = {
  id: 'p1',
  name: 'Enchanted wood',
  description: 'Paths and weather',
  isPublic: false,
  ownerName: 'Olle',
  mine: true,
  tableCount: 9,
  formCount: 0,
  updatedAt: '2026-11-09T20:00:00Z',
};

const items: GeneratorProject = {
  ...wood,
  id: 'p2',
  name: 'Magic items',
  isPublic: true,
  ownerName: 'Morgan',
  mine: false,
  tableCount: 1,
  formCount: 2,
};

async function render(
  canOwn = true,
  mine: GeneratorProject[] = canOwn ? [wood] : [],
  publicOnes: GeneratorProject[] = [items],
) {
  const navigate = vi.fn(async () => true);
  const api = {
    myProjects: vi.fn(() => of({ canOwn, projects: mine })),
    searchPublic: vi.fn(() => of(publicOnes)),
    samples: vi.fn(() => of([{ name: 'Drakar & Demoner', tables: 4, forms: 2 }])),
    addSamples: vi.fn(() => of({ added: [], replaced: [] })),
    createProject: vi.fn(() => of({ ...wood, id: 'p3', name: 'Loot' })),
    updateProject: vi.fn(() => of({ ...wood, isPublic: true })),
    deleteProject: vi.fn(() => of(undefined)),
  };
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: GeneratorApiService, useValue: api }],
  });
  vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate);
  const fixture = TestBed.createComponent(GeneratorPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement, api, navigate };
}

describe('GeneratorPage', () => {
  it('lists my projects and the public ones of others', async () => {
    const { root } = await render();

    const names = [...root.querySelectorAll('ul.projects button.name')].map((b) =>
      b.textContent?.trim(),
    );
    expect(names).toEqual(['Enchanted wood', 'Magic items']);
    expect(root.textContent).toContain('by Morgan');
  });

  it('creates a project and opens it', async () => {
    const { root, api, navigate, fixture } = await render();

    const name = root.querySelector('input[aria-label="New project name"]') as HTMLInputElement;
    expect(name.placeholder).toBe('New project name'); // short enough to show whole
    name.value = ' Loot ';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (root.querySelector('form.create') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(api.createProject).toHaveBeenCalledWith({
      name: 'Loot',
      description: '',
      isPublic: false,
    });
    expect(navigate).toHaveBeenCalledWith(['/generator', 'p3']);
  });

  it('says beside the form why no more projects can be created', async () => {
    const { root, api, fixture } = await render(
      true,
      Array.from({ length: 100 }, (_, i) => ({ ...wood, id: `p${i}`, name: `Wood ${i}` })),
    );
    const submit = async (name: string) => {
      const field = root.querySelector('input[aria-label="New project name"]') as HTMLInputElement;
      field.value = name;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      (root.querySelector('form.create') as HTMLFormElement).dispatchEvent(new Event('submit'));
      await fixture.whenStable();
      fixture.detectChanges();
      return root.querySelector('form.create + .problem')?.textContent;
    };

    expect(await submit('Loot')).toBe(
      'You have 100 table projects, the most you can have. Delete one first',
    );
    expect(api.createProject).not.toHaveBeenCalled();
  });

  it('says beside the form why the server refused a new project', async () => {
    const { root, api, fixture } = await render();
    api.createProject.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'Not now' } })),
    );
    const field = root.querySelector('input[aria-label="New project name"]') as HTMLInputElement;
    field.value = 'Loot';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (root.querySelector('form.create') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector('form.create + .problem')?.textContent).toBe('Not now');
  });

  describe('with no projects of my own', () => {
    it('stays with why the sample tables could not be added, the project in the list', async () => {
      const { root, api, navigate, fixture } = await render(true, []);
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      api.addSamples.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'Too many' } })),
      );
      api.myProjects.mockReturnValue(of({ canOwn: true, projects: [wood] }));

      root.querySelector<HTMLButtonElement>('.samples button')!.click();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();

      expect(root.querySelector('.problem')?.textContent).toBe('Too many');
      expect(root.querySelector('ul.projects button.name')?.textContent?.trim()).toBe(wood.name);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('offers the sample tables, and starts a project from them', async () => {
      const { root, api, navigate, fixture } = await render(true, []);
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      expect(root.querySelector('section .empty')?.textContent?.trim()).toBe(
        'No projects yet: create one below, or use a public one.',
      );
      const sample = [...root.querySelectorAll<HTMLButtonElement>('.samples button')];
      expect(sample.map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
        'Drakar & Demoner: 4 tables, 2 forms',
      ]);

      sample[0].click();
      await fixture.whenStable();

      expect(api.createProject).toHaveBeenCalledWith({
        name: 'Drakar & Demoner',
        description: 'The sample tables that come with RemoteRPG',
        isPublic: false,
      });
      expect(api.addSamples).toHaveBeenCalledWith('p3', 'Drakar & Demoner');
      expect(navigate).toHaveBeenCalledWith(['/generator', 'p3']);
    });

    it('does not point to public projects when there are none', async () => {
      const { root } = await render(true, [], []);
      expect(root.querySelector('section .empty')?.textContent?.trim()).toBe(
        'No projects yet: create one below.',
      );
    });
  });

  it('offers no sample tables once there are projects of my own', async () => {
    const { root, api } = await render();
    expect(api.samples).not.toHaveBeenCalled();
    expect(root.querySelector('.samples')).toBeNull();
  });

  it('makes a project public', async () => {
    const { root, api, fixture } = await render();

    const box = root.querySelector('ul.projects .public input') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(api.updateProject).toHaveBeenCalledWith('p1', {
      name: 'Enchanted wood',
      description: 'Paths and weather',
      isPublic: true,
    });
  });

  it('searches the public projects as you type', async () => {
    vi.useFakeTimers();
    try {
      const { root, api } = await render();
      const search = root.querySelector('input[type=search]') as HTMLInputElement;
      search.value = 'magic';
      search.dispatchEvent(new Event('input'));
      await vi.advanceTimersByTimeAsync(400);

      expect(api.searchPublic).toHaveBeenLastCalledWith('magic');
    } finally {
      vi.useRealTimers();
    }
  });

  it('explains that owning projects needs a Google sign-in', async () => {
    const { root } = await render(false);

    expect(root.querySelector('.banner.warning')?.textContent).toContain(
      'Sign in on the start page',
    );
    expect(root.querySelector('form.create')).toBeNull();
  });
});
