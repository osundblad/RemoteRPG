import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { FormTextEditor } from './form-text-editor';

describe('FormTextEditor', () => {
  function setup(value: string) {
    const fixture = TestBed.createComponent(FormTextEditor);
    fixture.componentRef.setInput('value', value);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const area = root.querySelector('textarea')!;
    const changes: string[] = [];
    let rolls = 0;
    fixture.componentInstance.valueChange.subscribe((v) => changes.push(v));
    fixture.componentInstance.roll.subscribe(() => rolls++);
    return { fixture, root, area, changes, rolls: () => rolls };
  }

  it('numbers the lines beside the text, which is not wrapped', () => {
    const { root, area, fixture } = setup('stats:\n  STR: 12\n');
    expect(root.querySelector('.gutter')?.textContent).toBe('1\n2\n3\n4');
    expect(area.getAttribute('wrap')).toBe('off');
    expect(area.rows).toBe(8); // at least 8
    fixture.componentRef.setInput('value', 'a\n'.repeat(40));
    fixture.detectChanges();
    expect(area.rows).toBe(24); // at most 24, scrolling beyond
  });

  it('reports what is typed', () => {
    const { area, changes } = setup('');
    area.value = 'hp:\n  total: 9';
    area.dispatchEvent(new Event('input'));
    expect(changes).toEqual(['hp:\n  total: 9']);
  });

  it('asks for a sample on Ctrl or Cmd+Enter, and leaves Enter alone', () => {
    const { area, rolls } = setup('');
    const enter = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...init });
      area.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(enter({})).toBe(false);
    expect(rolls()).toBe(0);
    expect(enter({ ctrlKey: true })).toBe(true);
    expect(enter({ metaKey: true })).toBe(true);
    expect(rolls()).toBe(2);
  });

  it('turns the tabs of a pasted text into spaces, as YAML takes no tabs', () => {
    const { area, changes } = setup('');
    area.value = 'stats:\n';
    area.setSelectionRange(7, 7);
    const paste = (text: string) => {
      const event = new Event('paste', { cancelable: true }) as ClipboardEvent;
      Object.defineProperty(event, 'clipboardData', {
        value: { getData: () => text },
      });
      area.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(paste('plain')).toBe(false); // the browser pastes it
    expect(changes).toEqual([]);
    expect(paste('\tSTR: 12')).toBe(true);
    expect(changes).toEqual(['stats:\n  STR: 12']);
  });
});
