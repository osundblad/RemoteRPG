import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { GeneratorProject, GeneratorTable, RandomTable } from '../core/generator';
import { GeneratorApiService } from '../core/generator-api.service';
import { GeneratorProjectPage } from './generator-project-page';

const project: GeneratorProject = {
  id: 'p1',
  name: 'Enchanted wood',
  description: '',
  isPublic: false,
  ownerName: 'Olle',
  mine: true,
  tableCount: 2,
  updatedAt: '2026-11-09T20:00:00Z',
};

const paths: GeneratorTable = {
  name: 'paths',
  table: { name: 'paths', entries: [{ weight: 1, result: 'turns [direction]' }] },
  warnings: ['paths, row 1: no table called direction'],
  updatedAt: '',
};

async function render(mine = true) {
  const api = {
    project: vi.fn(() => of({ ...project, mine })),
    tables: vi.fn(() =>
      of([
        { name: 'paths', updatedAt: '' },
        { name: 'weather', updatedAt: '' },
      ]),
    ),
    table: vi.fn(() => of(paths)),
    saveTable: vi.fn((_: string, __: string, table: RandomTable) =>
      of({ ...paths, table, warnings: [] }),
    ),
    roll: vi.fn(() => of([{ result: 'turns left', attributes: { kind: ['path'] } }])),
    upload: vi.fn(() => of({ added: ['direction'], replaced: [], errors: [], conflicts: [] })),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: Router, useValue: { navigate: vi.fn(async () => true) } },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { paramMap: convertToParamMap({ projectId: 'p1' }) } },
      },
      { provide: GeneratorApiService, useValue: api },
    ],
  });
  const fixture = TestBed.createComponent(GeneratorProjectPage);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  fixture.detectChanges();
  await settle();
  const root = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as
      HTMLButtonElement | undefined;
  return { fixture, root, api, button, settle };
}

describe('GeneratorProjectPage', () => {
  it('opens the first table with its warnings', async () => {
    const { root, api } = await render();

    expect(api.table).toHaveBeenCalledWith('p1', 'paths');
    expect(root.querySelector('.table-button.active')?.textContent?.trim()).toBe('paths');
    expect(root.querySelector('ul.warnings')?.textContent).toContain('no table called direction');
    expect((root.querySelector('input.result') as HTMLInputElement).value).toBe(
      'turns [direction]',
    );
  });

  it('saves the changes to the table', async () => {
    const { root, api, fixture, button, settle } = await render();
    expect(button('Save')?.disabled).toBe(true);

    const result = root.querySelector('input.result') as HTMLInputElement;
    result.value = 'ends';
    result.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(root.querySelector('.unsaved')).not.toBeNull();
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    button('Save')!.click();
    await settle();

    expect(api.saveTable).toHaveBeenCalledWith('p1', 'paths', {
      name: 'paths',
      entries: [{ weight: 1, result: 'ends' }],
    });
    expect(root.querySelector('.unsaved')).toBeNull();
    expect(root.querySelector('ul.warnings')).toBeNull();
  });

  it('clears the warning once the missing table is uploaded, keeping unsaved changes', async () => {
    const { root, api, fixture, settle } = await render();
    const result = root.querySelector('input.result') as HTMLInputElement;
    result.value = 'turns [direction] twice';
    result.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    api.table.mockReturnValue(of({ ...paths, warnings: [] }));
    const input = root.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['{}'], 'direction.json')],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await settle();
    await settle();

    expect(api.upload).toHaveBeenCalled();
    expect(root.querySelector('ul.warnings')).toBeNull();
    expect((root.querySelector('input.result') as HTMLInputElement).value).toBe(
      'turns [direction] twice',
    );
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
  });

  it('shows what an upload added for a few seconds', async () => {
    const { root, fixture } = await render();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const input = root.querySelector('input[type=file]') as HTMLInputElement;
      Object.defineProperty(input, 'files', {
        value: [new File(['{}'], 'direction.json')],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      expect(root.textContent).toContain('Added direction.');

      await vi.advanceTimersByTimeAsync(2500);
      fixture.detectChanges();
      expect(root.textContent).not.toContain('Added direction.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('rechecks the warnings when the window gets focus', async () => {
    const { root, api, settle } = await render();
    api.table.mockReturnValue(of({ ...paths, warnings: [] }));
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(root.querySelector('ul.warnings')).toBeNull();
  });

  it('rolls and shows the results as JSON', async () => {
    const { root, api, settle } = await render();

    const times = root.querySelector('input[aria-label="Times"]') as HTMLInputElement;
    times.value = '3';
    times.dispatchEvent(new Event('input'));
    const parameters = root.querySelector('input[aria-label="Parameters"]') as HTMLInputElement;
    parameters.value = 'ras:alv, vapen';
    parameters.dispatchEvent(new Event('input'));
    (root.querySelector('.roll form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle();

    expect(api.roll).toHaveBeenCalledWith('p1', 'paths', 3, ['ras:alv', 'vapen']);
    expect(JSON.parse(root.querySelector('pre.results')?.textContent ?? '')).toEqual([
      { result: 'turns left', attributes: { kind: ['path'] } },
    ]);
  });

  it('only lets another game master read, roll and download', async () => {
    const { root, button } = await render(false);

    expect(root.textContent).toContain('By Olle, read only');
    expect(button('Save')).toBeUndefined();
    expect(button('Upload')).toBeUndefined();
    expect(button('Roll')).toBeDefined();
    expect(button('Download all')).toBeDefined();
    expect(root.querySelector('input.result')?.hasAttribute('readonly')).toBe(true);
  });
});
