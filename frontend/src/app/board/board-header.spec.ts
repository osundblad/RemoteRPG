import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BoardHeader } from './board-header';

function render(isGm: boolean) {
  const fixture = TestBed.createComponent(BoardHeader);
  fixture.componentRef.setInput('sessionName', 'Campaign');
  fixture.componentRef.setInput('displayName', 'Alice');
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('connection', 'connected');
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

describe('BoardHeader admin access', () => {
  it('shows the admin button to a GM and emits when clicked', () => {
    const { fixture, root } = render(true);
    const opened: boolean[] = [];
    fixture.componentInstance.openAdmin.subscribe(() => opened.push(true));

    (root.querySelector('button[aria-label="Admin"]') as HTMLButtonElement).click();

    expect(opened).toEqual([true]);
  });

  it('does not show the admin button to a player', () => {
    expect(render(false).root.querySelector('button[aria-label="Admin"]')).toBeNull();
  });
});
