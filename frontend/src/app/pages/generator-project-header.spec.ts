import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { GeneratorProject } from '../core/generator-models';
import { GeneratorApiService } from '../core/generator-api.service';
import { UnsavedDrafts } from '../ui/unsaved-drafts';
import { GeneratorProjectHeader } from './generator-project-header';

const project: GeneratorProject = {
  id: 'p1',
  name: 'Enchanted wood',
  description: 'Paths and weather',
  isPublic: false,
  ownerName: 'Olle',
  mine: true,
  tableCount: 2,
  formCount: 1,
  updatedAt: '',
};

function render(shown: GeneratorProject | null = project) {
  const updateProject = vi.fn((_id: string, changes: Partial<GeneratorProject>) =>
    of({ ...project, ...changes }),
  );
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      UnsavedDrafts,
      { provide: GeneratorApiService, useValue: { updateProject } },
    ],
  });
  const fixture = TestBed.createComponent(GeneratorProjectHeader);
  fixture.componentRef.setInput('project', shown);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const field = (label: string) =>
    root.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  const edit = () => root.querySelector<HTMLButtonElement>('[aria-label="Edit project"]');
  return { fixture, root, updateProject, field, edit, drafts: TestBed.inject(UnsavedDrafts) };
}

describe('GeneratorProjectHeader', () => {
  it("shows the project's name and description, and whether others can use it", () => {
    const { fixture, root } = render();
    expect(root.querySelector('h1')?.textContent).toBe('Enchanted wood');
    expect(root.querySelector('app-page-header p')?.textContent).toBe('Paths and weather');
    expect(root.querySelector('.meta')?.textContent).toBe('Private');

    fixture.componentRef.setInput('project', { ...project, isPublic: true });
    fixture.detectChanges();
    expect(root.querySelector('.meta')?.textContent).toBe('Public');
  });

  it("shows another game master's project as theirs, read only, with nothing to edit", () => {
    const { root, edit } = render({ ...project, mine: false });

    expect(root.querySelector('.meta')?.textContent).toBe('By Olle, read only');
    expect(edit()).toBeNull();
  });

  it('shows nothing of a project still loading', () => {
    const { root, edit } = render(null);

    expect(root.querySelector('h1')).toBeNull();
    expect(root.querySelector('.meta')).toBeNull();
    expect(edit()).toBeNull();
  });

  it('counts the changes being made as unsaved until they are saved, and then shows the saved project', async () => {
    const { fixture, root, updateProject, field, edit, drafts } = render();
    edit()!.click();
    fixture.detectChanges();
    expect(drafts.any()).toBe(false);

    field('Project name')!.value = ' Dark wood ';
    field('Project name')!.dispatchEvent(new Event('input'));
    (root.querySelector('input[type=checkbox]') as HTMLInputElement).click();
    fixture.detectChanges();
    expect(drafts.any()).toBe(true);

    root.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(updateProject).toHaveBeenCalledWith('p1', {
      name: 'Dark wood',
      description: 'Paths and weather',
      isPublic: true,
    });
    expect(fixture.componentInstance.project()?.name).toBe('Dark wood');
    expect(root.querySelector('h1')?.textContent).toBe('Dark wood');
    expect(root.querySelector('.meta')?.textContent).toBe('Public');
    expect(drafts.any()).toBe(false);
  });

  it('stops counting as unsaved once it is gone', () => {
    const { fixture, field, edit, drafts } = render();
    edit()!.click();
    fixture.detectChanges();
    field('Project name')!.value = 'Dark wood';
    field('Project name')!.dispatchEvent(new Event('input'));
    expect(drafts.any()).toBe(true);

    fixture.destroy();
    expect(drafts.any()).toBe(false);
  });
});
