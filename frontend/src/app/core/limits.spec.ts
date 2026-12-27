import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChangeNameDialog } from '../pages/home/change-name-dialog';
import { BUILT_IN_LIMITS, limitsFrom, LimitsService } from './limits';

describe('limitsFrom', () => {
  it('takes the limits told, and keeps the built-in ones for the rest', () => {
    expect(limitsFrom({ tokensPerMap: 300, notesPerMap: 0 })).toEqual({
      ...BUILT_IN_LIMITS,
      tokensPerMap: 300,
      notesPerMap: 0,
    });
  });

  it('passes over limits it does not know and values that are none', () => {
    expect(
      limitsFrom({
        lampsPerMap: 5,
        tokensPerMap: '300',
        wallsPerMap: -1,
        mapSquares: 1.5,
        titleLength: null,
      }),
    ).toEqual(BUILT_IN_LIMITS);
  });

  it.each([[null], ['limits'], [7], [[]], [undefined]])('is the built-in ones for %j', (answer) => {
    expect(limitsFrom(answer)).toEqual(BUILT_IN_LIMITS);
  });
});

describe('LimitsService', () => {
  afterEach(() => vi.unstubAllGlobals());

  const answering = (answer: () => Promise<Response>) => {
    const fetched = vi.fn(answer);
    vi.stubGlobal('fetch', fetched);
    return { fetched, service: TestBed.inject(LimitsService) };
  };

  it('has the built-in limits until the server has told its own', async () => {
    const { fetched, service } = answering(async () => Response.json({ mapSquares: 120 }));
    expect(service.limits()).toEqual(BUILT_IN_LIMITS);

    await service.load();

    expect(service.limits()).toEqual({ ...BUILT_IN_LIMITS, mapSquares: 120 });
    expect(fetched).toHaveBeenCalledExactlyOnceWith('/api/limits', {
      cache: 'no-store',
      credentials: 'omit',
    });
  });

  it.each([
    ['is away', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['refuses', async () => Response.json({ mapSquares: 1 }, { status: 503 })],
    ['answers a page', async () => new Response('<html></html>')],
  ])('keeps the limits it has when the server %s', async (_, answer) => {
    const { service } = answering(answer);

    await service.load();

    expect(service.limits()).toEqual(BUILT_IN_LIMITS);
  });

  it("sets what a page's field takes, also on a page open when the server answers", async () => {
    const { service } = answering(async () => Response.json({ displayNameLength: 30 }));
    const fixture = TestBed.createComponent(ChangeNameDialog);
    fixture.componentRef.setInput('value', 'Ada');
    fixture.detectChanges();
    const field = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    expect(field.maxLength).toBe(BUILT_IN_LIMITS.displayNameLength);

    await service.load();
    fixture.detectChanges();

    expect(field.maxLength).toBe(30);
  });
});
