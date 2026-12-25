import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { UnsavedWork } from './unsaved-work';

describe('UnsavedWork', () => {
  it('tells whether a draft anywhere is unsaved, until it is no longer followed', () => {
    const work = TestBed.inject(UnsavedWork);
    const sheet = signal(false);
    const settings = signal(false);
    work.trackDrafts(sheet);
    const untrack = work.trackDrafts(settings);
    expect(work.anyDraft()).toBe(false);

    settings.set(true);
    expect(work.anyDraft()).toBe(true);
    untrack();
    expect(work.anyDraft()).toBe(false);
  });

  it('tells whether something is open that a reload would lose, which is no draft, until no longer followed', () => {
    const work = TestBed.inject(UnsavedWork);
    const pictures = signal(false);
    const untrack = work.trackOpen(pictures);
    expect(work.anyOpen()).toBe(false);

    pictures.set(true);
    expect(work.anyOpen()).toBe(true);
    expect(work.anyDraft()).toBe(false);
    untrack();
    expect(work.anyOpen()).toBe(false);
  });

  it('saves at once what waits to save by itself, also when one save fails, until no longer followed', async () => {
    const work = TestBed.inject(UnsavedWork);
    const saved: string[] = [];
    work.trackPendingSave(async () => {
      saved.push('hp');
    });
    work.trackPendingSave(() => Promise.reject(new Error('offline')));
    const untrack = work.trackPendingSave(async () => {
      saved.push('other');
    });

    await work.saveAll();
    expect(saved).toEqual(['hp', 'other']);

    untrack();
    await work.saveAll();
    expect(saved).toEqual(['hp', 'other', 'hp']);
  });
});
