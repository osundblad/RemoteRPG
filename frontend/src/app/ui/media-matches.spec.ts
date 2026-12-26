import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mediaMatches } from './media-matches';

describe('mediaMatches', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('follows the window until what asked is gone', () => {
    const media = new EventTarget() as EventTarget & { matches: boolean };
    media.matches = true;
    vi.stubGlobal('matchMedia', () => media);
    const tell = (matches: boolean) =>
      media.dispatchEvent(Object.assign(new Event('change'), { matches }));

    const narrow = TestBed.runInInjectionContext(() => mediaMatches('(max-width: 1000px)'));
    expect(narrow()).toBe(true);
    tell(false);
    expect(narrow()).toBe(false);

    TestBed.resetTestingModule();
    tell(true);
    expect(narrow()).toBe(false);
  });

  it('is false where there are no media queries', () => {
    vi.stubGlobal('matchMedia', undefined);

    expect(TestBed.runInInjectionContext(() => mediaMatches('(max-width: 1px)'))()).toBe(false);
  });
});
