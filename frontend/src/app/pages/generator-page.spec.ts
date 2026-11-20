import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { GeneratorProject } from '../core/generator';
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

async function render(canOwn = true) {
  const navigate = vi.fn(async () => true);
  const api = {
    myProjects: vi.fn(() => of({ canOwn, projects: canOwn ? [wood] : [] })),
    searchPublic: vi.fn(() => of([items])),
    createProject: vi.fn(() => of({ ...wood, id: 'p3', name: 'Loot' })),
    updateProject: vi.fn(() => of({ ...wood, isPublic: true })),
    deleteProject: vi.fn(() => of(undefined)),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: Router, useValue: { navigate } },
      { provide: GeneratorApiService, useValue: api },
    ],
  });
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

    expect(root.querySelector('.notice')?.textContent).toContain('Sign in with Google');
    expect(root.querySelector('form.create')).toBeNull();
  });
});
