import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BoardHeader } from './board-header';
import { toolDisplay } from './board-toolbar';

function render(isGm: boolean) {
  const fixture = TestBed.createComponent(BoardHeader);
  fixture.componentRef.setInput('sessionName', 'Campaign');
  fixture.componentRef.setInput('displayName', 'Alice');
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('connection', 'connected');
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

describe('BoardHeader tool', () => {
  it('shows the tool in hand after the invite, with its color when it has one', () => {
    const { fixture, root } = render(true);
    fixture.componentRef.setInput('joinCode', 'ABCD');
    fixture.componentRef.setInput('tool', toolDisplay('door'));
    fixture.componentRef.setInput('toolColor', '#8b8680');
    fixture.detectChanges();
    const tool = root.querySelector('.tool')!;
    expect(tool.getAttribute('aria-label')).toBe('Tool: Door, color #8b8680');
    expect(tool.previousElementSibling?.classList).toContain('separator');
    expect(tool.querySelector('.tool-color')).not.toBeNull();

    fixture.componentRef.setInput('tool', toolDisplay('select'));
    fixture.componentRef.setInput('toolColor', null);
    fixture.detectChanges();
    expect(root.querySelector('.tool')!.getAttribute('aria-label')).toBe('Tool: Move');
    expect(root.querySelector('.tool-color')).toBeNull();
  });

  it('shows players the tool without a separator, as they have no invite before it', () => {
    const { fixture, root } = render(false);
    fixture.componentRef.setInput('tool', toolDisplay('pen'));
    fixture.detectChanges();
    expect(root.querySelector('.separator')).toBeNull();
    expect(root.querySelector('.tool')).not.toBeNull();
  });
});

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

  it('opens the random tables for a GM only', () => {
    const { fixture, root } = render(true);
    const opened: boolean[] = [];
    fixture.componentInstance.openGenerator.subscribe(() => opened.push(true));

    (root.querySelector('button[aria-label="Random tables"]') as HTMLButtonElement).click();

    expect(opened).toEqual([true]);
    expect(render(false).root.querySelector('button[aria-label="Random tables"]')).toBeNull();
  });
});

describe('BoardHeader player view switch', () => {
  const toggle = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('button.view-toggle');

  it('lets the GM switch to the player view and back', () => {
    const { fixture, root } = render(true);
    const switched: boolean[] = [];
    fixture.componentInstance.viewAsPlayersChange.subscribe((on) => switched.push(on));

    expect(toggle(root)?.textContent?.trim()).toBe('Player view');
    toggle(root)!.click();
    fixture.componentRef.setInput('viewAsPlayers', true);
    fixture.detectChanges();
    expect(toggle(root)?.textContent?.trim()).toBe('Back to GM view');
    expect(toggle(root)?.getAttribute('aria-pressed')).toBe('true');
    toggle(root)!.click();

    expect(switched).toEqual([true, false]);
  });

  it('is not offered to players', () => {
    expect(toggle(render(false).root)).toBeNull();
  });
});
