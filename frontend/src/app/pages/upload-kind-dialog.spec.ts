import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { UploadFileKind } from '../core/generator-models';
import { UploadKindDialog } from './upload-kind-dialog';

function render(skip = false) {
  const fixture = TestBed.createComponent(UploadKindDialog);
  fixture.componentRef.setInput('skip', skip);
  fixture.componentRef.setInput('files', [
    { file: 'loot.json5', reason: 'not valid JSON5 (line 1, column 9: oops)' },
    { file: 'list.json', reason: 'valid JSON, but it has no table entries' },
  ]);
  const chosen: Record<string, UploadFileKind>[] = [];
  let cancelled = 0;
  fixture.componentInstance.chosen.subscribe((kinds) => chosen.push(kinds));
  fixture.componentInstance.cancelled.subscribe(() => cancelled++);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
  return { fixture, root, button, chosen, cancelled: () => cancelled };
}

describe('UploadKindDialog', () => {
  it('lists each file with why it is in doubt, as a table to begin with', () => {
    const { root } = render();

    expect([...root.querySelectorAll('legend')].map((l) => l.textContent)).toEqual([
      'loot.json5',
      'list.json',
    ]);
    expect(root.textContent).toContain('line 1, column 9');
    expect(root.textContent).toContain('no table entries');
    const radios = [...root.querySelectorAll('input[type=radio]')] as HTMLInputElement[];
    expect(radios.map((r) => r.checked)).toEqual([true, false, true, false]);
  });

  it('hands back what each file is', () => {
    const { root, fixture, button, chosen } = render();

    const listAsForm = root.querySelectorAll('input[type=radio]')[3] as HTMLInputElement;
    listAsForm.checked = true;
    listAsForm.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    button('Upload').click();

    expect(chosen).toEqual([{ 'loot.json5': 'TABLE', 'list.json': 'FORM' }]);
  });

  it('offers to skip the files when more was uploaded', () => {
    const { root, button, cancelled } = render(true);

    expect(root.textContent).toContain('or skip them and upload the rest');
    button('Skip').click();

    expect(cancelled()).toBe(1);
  });

  it('can be cancelled', () => {
    const { button, cancelled, chosen } = render();

    button('Cancel').click();

    expect(cancelled()).toBe(1);
    expect(chosen).toEqual([]);
  });
});
