import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ALL_TOOLS, BoardTool } from '../core/board-tools';
import { ToolDefaults } from '../core/tool-defaults';
import { NewCampaignTools } from './new-campaign-tools';

describe('NewCampaignTools', () => {
  function setup(start: BoardTool[], withAccount = true, compact = false) {
    const tools = signal<readonly BoardTool[]>(start);
    const known = signal(true);
    const defaults = {
      tools,
      known: computed(() => known()),
      savedWithAccount: signal(withAccount),
      load: vi.fn(() => Promise.resolve()),
      save: vi.fn((t: Iterable<BoardTool>) => {
        tools.set([...t]);
        return Promise.resolve();
      }),
    };
    TestBed.configureTestingModule({ providers: [{ provide: ToolDefaults, useValue: defaults }] });
    const fixture = TestBed.createComponent(NewCampaignTools);
    fixture.componentRef.setInput('compact', compact);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const box = (label: string) =>
      [...root.querySelectorAll('label')]
        .find((l) => l.querySelector('.name')?.textContent?.trim() === label)
        ?.querySelector('input') as HTMLInputElement;
    const click = (input: HTMLInputElement) => {
      input.click();
      fixture.detectChanges();
    };
    return { fixture, root, box, click, defaults, known };
  }

  it('reads the defaults, ticks them, and says where they are saved', () => {
    expect(setup([]).root.querySelector('.keeps')).toBeNull(); // the heading's words say it on Settings
    TestBed.resetTestingModule();
    const { root, box, defaults } = setup(['DRAW', 'SHEET']);
    expect(defaults.load).toHaveBeenCalled();
    expect(root.querySelector('h2')?.textContent).toBe('Tools on the board in new campaigns');
    expect(root.querySelector('.saved')?.textContent?.trim()).toBe('Saved with your account.');
    expect(box('Draw').checked).toBe(true);
    expect(box('Sheet').checked).toBe(true);
    expect(box('Walls').checked).toBe(false);
    expect(box('All tools').checked).toBe(false);
    expect(box('All tools').indeterminate).toBe(true);
  });

  it("says a guest's are saved in this browser", () => {
    expect(setup([], false).root.querySelector('.saved')?.textContent?.trim()).toBe(
      'Saved in this browser.',
    );
  });

  it('saves each tool ticked or unticked, and all or none with All tools', () => {
    const { box, click, defaults } = setup(['DRAW']);
    click(box('Clocks'));
    expect(defaults.save).toHaveBeenLastCalledWith(['DRAW', 'CLOCKS']);
    click(box('Draw'));
    expect(defaults.save).toHaveBeenLastCalledWith(['CLOCKS']);
    click(box('All tools'));
    expect(defaults.save).toHaveBeenLastCalledWith(ALL_TOOLS);
    expect(box('All tools').checked).toBe(true);
    click(box('All tools'));
    expect(defaults.save).toHaveBeenLastCalledWith([]);
  });

  it('cannot be changed until they are known', () => {
    const { box, known, fixture } = setup(['DRAW']);
    known.set(false);
    fixture.detectChanges();
    expect(box('Draw').disabled).toBe(true);
    expect(box('All tools').disabled).toBe(true);
  });

  it('is a fold naming the tools in the create form, without heading, words or purposes', () => {
    const { root, click, box, fixture } = setup(['SHEET', 'DRAW'], true, true);
    const summary = () => root.querySelector('details summary')?.textContent?.replace(/\s+/g, ' ');
    expect(summary()).toContain('Tools on the board: Draw and Sheet');
    expect(summary()).toContain('Change');
    expect(root.querySelector('h2')).toBeNull();
    expect(root.querySelector('label .hint')).toBeNull();
    expect(root.querySelector('details .saved')).not.toBeNull();
    // Changing them leaves the games made already as they are.
    expect(root.querySelector('details .keeps')?.textContent).toBe(
      'Each campaign keeps its own; change it on its Campaign page.',
    );
    click(box('All tools'));
    click(box('All tools'));
    fixture.detectChanges();
    expect(summary()).toContain('Tools on the board: none');
  });
});
