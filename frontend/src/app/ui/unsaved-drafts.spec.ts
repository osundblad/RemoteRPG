import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmService } from './confirm';
import { HasUnsavedChanges, UnsavedDrafts, unsavedChangesGuard } from './unsaved-drafts';
import { UnsavedWork } from './unsaved-work';

describe('UnsavedDrafts', () => {
  afterEach(() => vi.restoreAllMocks());

  function create() {
    TestBed.configureTestingModule({ providers: [UnsavedDrafts] });
    return TestBed.inject(UnsavedDrafts);
  }

  /** Whether the browser would ask before the tab is closed or reloaded. */
  function unloadAsks(): boolean {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('tells whether any draft is unsaved, until it is no longer followed', () => {
    const drafts = create();
    const name = signal(false);
    const stats = signal(false);
    drafts.track(name);
    const untrack = drafts.track(stats);
    expect(drafts.any()).toBe(false);

    stats.set(true);
    expect(drafts.any()).toBe(true);
    untrack();
    expect(drafts.any()).toBe(false);
  });

  it("tells the app's unsaved work its drafts while the page lives", () => {
    const drafts = create();
    const work = TestBed.inject(UnsavedWork);
    const name = signal(false);
    drafts.track(name);
    expect(work.anyDraft()).toBe(false);

    name.set(true);
    expect(work.anyDraft()).toBe(true);

    TestBed.resetTestingModule(); // the page goes, and with it its drafts
    expect(work.anyDraft()).toBe(false);
  });

  it('has the browser ask before closing the tab while a draft is unsaved', () => {
    const drafts = create();
    const dirty = signal(false);
    drafts.track(dirty);
    TestBed.tick();
    expect(unloadAsks()).toBe(false);

    dirty.set(true);
    TestBed.tick();
    expect(unloadAsks()).toBe(true);

    dirty.set(false);
    TestBed.tick();
    expect(unloadAsks()).toBe(false);
  });

  it('listens for the tab closing only while something is unsaved', () => {
    const added = vi.spyOn(window, 'addEventListener');
    const drafts = create();
    const dirty = signal(false);
    drafts.track(dirty);
    TestBed.tick();
    expect(added).not.toHaveBeenCalledWith('beforeunload', expect.anything());

    dirty.set(true);
    TestBed.tick();
    expect(added).toHaveBeenCalledWith('beforeunload', expect.any(Function));
  });

  it('stops listening when the page is left', () => {
    const drafts = create();
    drafts.track(signal(true));
    TestBed.tick();
    expect(unloadAsks()).toBe(true);

    TestBed.resetTestingModule();
    expect(unloadAsks()).toBe(false);
  });
});

describe('unsavedChangesGuard', () => {
  function guard(unsaved: boolean) {
    const page: HasUnsavedChanges = { hasUnsavedChanges: () => unsaved };
    return TestBed.runInInjectionContext(() =>
      unsavedChangesGuard(page, null as never, null as never, null as never),
    );
  }

  it('lets the user leave without asking while everything is saved', () => {
    expect(guard(false)).toBe(true);
    expect(TestBed.inject(ConfirmService).question()).toBeNull();
  });

  it('asks in a dialog before leaving with changes unsaved, and leaves only when confirmed', async () => {
    const confirm = TestBed.inject(ConfirmService);
    const stay = guard(true);
    expect(confirm.question()).toEqual({
      heading: 'Leave without saving the changes?',
      message: 'What is not saved on this page is lost.',
      confirmLabel: 'Leave',
    });
    confirm.answer(false);
    await expect(stay).resolves.toBe(false);

    const leave = guard(true);
    confirm.answer(true);
    await expect(leave).resolves.toBe(true);
  });

  it("never uses the browser's own dialog", () => {
    const browser = vi.spyOn(window, 'confirm');
    void guard(true);
    expect(browser).not.toHaveBeenCalled();
    browser.mockRestore();
  });
});
