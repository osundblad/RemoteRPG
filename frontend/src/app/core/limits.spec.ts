import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChangeNameDialog } from '../pages/home/change-name-dialog';
import {
  BUILT_IN_LIMITS,
  BUILT_IN_TRASH_DAYS,
  daysText,
  Limits,
  limitsFrom,
  limitsInterceptor,
  LimitsService,
} from './limits';

describe('limitsFrom', () => {
  it('takes the limits told, and keeps the built-in ones for the rest', () => {
    expect(limitsFrom({ tokensPerMap: 300, notesPerMap: 1 })).toEqual({
      ...BUILT_IN_LIMITS,
      tokensPerMap: 300,
      notesPerMap: 1,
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
        libraryPicturesPerChange: 0, // nothing goes on by none at a time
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

  it('has the days in the trash, those told once the server has answered', async () => {
    const { service } = answering(async () =>
      Response.json({ campaignTrashDays: 90, libraryTrashDays: 0 }),
    );
    expect(service.trashDays()).toEqual(BUILT_IN_TRASH_DAYS);

    await service.load();

    expect(service.trashDays()).toEqual({ ...BUILT_IN_TRASH_DAYS, campaignTrashDays: 90 });
    expect(service.limits()).toEqual(BUILT_IN_LIMITS);
    expect([daysText(1), daysText(90)]).toEqual(['1 day', '90 days']);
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

  describe('asked before something is sent', () => {
    const lowered = async (told: Partial<Limits>) => {
      const { service } = answering(async () => Response.json(told));
      await service.load();
      return service;
    };

    it('lets a text stay as long as it was, but not grow', async () => {
      const service = await lowered({ mapNameLength: 20 });
      const text = (length: number) => 'x'.repeat(length);
      const problem = 'Map name can be at most 20 characters';

      expect(service.lengthProblem('mapNameLength', 'Map name', text(20))).toBeNull();
      expect(service.lengthProblem('mapNameLength', 'Map name', text(21))).toBe(problem);
      expect(service.lengthProblem('mapNameLength', 'Map name', text(30), text(30))).toBeNull();
      expect(service.lengthProblem('mapNameLength', 'Map name', text(31), text(30))).toBe(problem);
    });

    it.each([
      ['tokensPerMap', 19, 1, null],
      ['tokensPerMap', 400, 0, null],
      ['tokensPerMap', 400, -1, null],
      ['tokensPerMap', 20, 1, 'This map has 20 tokens, the most it can have'],
      [
        'tokensPerMap',
        18,
        3,
        'This map has 18 tokens and can have at most 20, so 3 more are too many',
      ],
      [
        'tokensPerMap',
        400,
        1,
        'This map has 400 tokens and can have at most 20 now; those it has stay',
      ],
      ['mapsPerCampaign', 1, 1, 'This campaign has 1 map, the most it can have'],
      [
        'tokensPerPlayer',
        5,
        1,
        'You have 5 tokens on this map and can have at most 2 now; those you have stay',
      ],
    ] as const)(
      'says of %s with %i whether %i more find room',
      async (limit, present, more, said) => {
        const service = await lowered({ tokensPerMap: 20, mapsPerCampaign: 1, tokensPerPlayer: 2 });
        expect(service.roomProblem(limit, present, more)).toBe(said);
      },
    );

    it('says how large a file may be', async () => {
      const service = await lowered({ uploadBytes: 5 * 1024 * 1024 });
      expect(service.sizeProblem('uploadBytes', 5 * 1024 * 1024)).toBeNull();
      expect(service.sizeProblem('uploadBytes', 5 * 1024 * 1024 + 1)).toBe(
        'A file can be at most 5 MB',
      );
    });
  });

  describe('when the server refuses a change', () => {
    afterEach(() => vi.useRealTimers());

    const refusing = (status: number, limit?: boolean) => {
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(withInterceptors([limitsInterceptor])),
          provideHttpClientTesting(),
        ],
      });
      const { fetched } = answering(async () => Response.json({}));
      const request = () => {
        TestBed.inject(HttpClient)
          .post('/api/x', {})
          .subscribe({ error: () => undefined });
        TestBed.inject(HttpTestingController)
          .expectOne('/api/x')
          .flush({ message: 'No', limit }, { status, statusText: 'No' });
      };
      return { fetched, request };
    };

    it.each([400, 409, 413])('asks for the limits again (%i), but not at every one', (status) => {
      vi.useFakeTimers();
      const { fetched, request } = refusing(status, true);
      request();
      request();
      expect(fetched).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(5_000);
      request();
      expect(fetched).toHaveBeenCalledTimes(2);
    });

    it('does not ask when it was about something else', () => {
      const { fetched, request } = refusing(400);
      request();
      expect(fetched).not.toHaveBeenCalled();
    });
  });
});
