import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { GeneratorFormEditor } from './generator-form-editor';

function create(readOnly: boolean) {
  const fixture = TestBed.createComponent(GeneratorFormEditor);
  fixture.componentRef.setInput('text', 'Name: $[names]');
  fixture.componentRef.setInput('readOnly', readOnly);
  fixture.detectChanges();
  const changes: string[] = [];
  fixture.componentInstance.changed.subscribe((text) => changes.push(text));
  const root = fixture.nativeElement as HTMLElement;
  return {
    root,
    changes,
    area: root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Form text"]')!,
  };
}

describe('GeneratorFormEditor', () => {
  it('edits the form as text, reporting each change', () => {
    const { area, changes } = create(false);
    expect(area.value).toBe('Name: $[names]');

    area.value = 'Name: $[names] of $[towns]';
    area.dispatchEvent(new Event('input'));

    expect(changes).toEqual(['Name: $[names] of $[towns]']);
  });

  it('says how roll tags, expressions and their escapes are written', () => {
    const text = create(false).root.querySelector('.hint')!.textContent!;

    expect(text).toContain('$[table.attribute]');
    expect(text).toContain('${nd(3, 6)}');
    expect(text).toContain("${$sty > 15 ? 'stark' : 'svag'}");
    expect(text).toContain('$$[');
    expect(text).toContain('$${');
  });

  it('only shows the text when read only', () => {
    expect(create(true).area.readOnly).toBe(true);
  });
});
