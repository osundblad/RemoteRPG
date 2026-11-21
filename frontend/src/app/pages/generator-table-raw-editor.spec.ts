import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { GeneratorTableRawEditor } from './generator-table-raw-editor';

function create(error: string | null, readOnly = false) {
  const fixture = TestBed.createComponent(GeneratorTableRawEditor);
  fixture.componentRef.setInput('text', '{"name": "Towns"}');
  fixture.componentRef.setInput('error', error);
  fixture.componentRef.setInput('readOnly', readOnly);
  fixture.detectChanges();
  const changes: string[] = [];
  fixture.componentInstance.changed.subscribe((text) => changes.push(text));
  const root = fixture.nativeElement as HTMLElement;
  return {
    root,
    changes,
    area: root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Table JSON"]')!,
  };
}

describe('GeneratorTableRawEditor', () => {
  it('edits the table as JSON, reporting each change, and says when it is valid', () => {
    const { root, area, changes } = create(null);

    area.value = '{"name": "Villages"}';
    area.dispatchEvent(new Event('input'));

    expect(changes).toEqual(['{"name": "Villages"}']);
    expect(root.querySelector('.hint')?.textContent).toBe('Valid JSON');
    expect(area.getAttribute('aria-invalid')).toBeNull();
  });

  it('marks the text invalid and announces what is wrong with it', () => {
    const { root, area } = create('Unexpected end of JSON at line 3');

    expect(area.classList).toContain('invalid');
    expect(area.getAttribute('aria-invalid')).toBe('true');
    expect(root.querySelector('[role=alert]')?.textContent).toBe(
      'Unexpected end of JSON at line 3',
    );
    expect(root.querySelector('.hint')).toBeNull();
  });

  it('only shows the text when read only', () => {
    expect(create(null, true).area.readOnly).toBe(true);
  });
});
