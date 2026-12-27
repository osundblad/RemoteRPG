import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../../testing/api';
import { BUILT_IN_LIMITS } from '../../core/limits';
import { AdminLimit, ServerRole } from '../../core/models';
import { ConfirmService } from '../../ui/confirm';
import { NoticeService } from '../../ui/notices';
import { LIMIT_GROUPS, LimitKey } from './limit-texts';
import { LIMIT_FOLDS_KEY, LimitsPage } from './limits-page';

const MB = 1024 * 1024;

/** The server's limits, each at its default but for {@code current}, and from 1 (a megabyte for a file) to it. */
function limits(current: Partial<Record<LimitKey, number>> = {}): AdminLimit[] {
  return Object.entries(BUILT_IN_LIMITS).map(([key, value]) => ({
    key,
    current: current[key as LimitKey] ?? value,
    byDefault: value,
    min: key.endsWith('Bytes') ? MB : 1,
    max: value,
  }));
}

const refusal = (status: number, message?: string) =>
  throwError(() => new HttpErrorResponse({ status, error: message ? { message } : null }));

async function render(
  role: ServerRole = 'SUPERADMIN',
  current: Partial<Record<LimitKey, number>> = {},
) {
  vi.stubGlobal('fetch', async () => Response.json({}));
  const api = {
    limits: vi.fn(() => of(limits(current))),
    changeLimits: vi.fn((values: Record<string, number>, _was: Record<string, number>) =>
      of(limits({ ...current, ...values })),
    ),
    me: vi.fn(() => refusal(401)),
    authStatus: vi.fn(() =>
      of({ role, userId: 'me', signedIn: true, approved: true } as unknown as never),
    ),
  };
  TestBed.configureTestingModule({
    imports: [LimitsPage],
    providers: [provideRouter([]), provideApi(api as never)],
  });
  const fixture = TestBed.createComponent(LimitsPage);
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const field = (key: LimitKey) => root.querySelector<HTMLInputElement>(`input#${key}`)!;
  const row = (key: LimitKey) => root.querySelector(`#${key}`)?.closest('li') ?? null;
  const type = async (key: LimitKey, text: string) => {
    field(key).value = text;
    field(key).dispatchEvent(new Event('input'));
    await settle();
  };
  const button = (text: string, within: ParentNode = root) =>
    [...within.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
  const press = async (text: string, within?: ParentNode) => {
    button(text, within).click();
    await settle();
    await settle();
  };
  const search = async (text: string) => {
    const box = root.querySelector<HTMLInputElement>('app-search-field input')!;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    await settle();
  };
  const keys = () => [...root.querySelectorAll('details li code')].map((c) => c.textContent);
  return { fixture, root, api, field, row, type, button, press, search, keys, settle };
}

describe('LimitsPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows each limit with its default and what it can be set to, a file in megabytes', async () => {
    const { row, field, keys } = await render('SUPERADMIN', { tokensPerMap: 300 });
    expect(keys()).toHaveLength(Object.keys(BUILT_IN_LIMITS).length);
    expect(field('tokensPerMap').value).toBe('300');
    expect(row('tokensPerMap')!.textContent).toContain('Changed');
    expect(row('tokensPerMap')!.querySelector('.range')!.textContent).toMatch(
      /Default 500, can be 1 to\s+500/,
    );
    expect(field('uploadBytes').value).toBe('100');
    expect(row('uploadBytes')!.textContent).toContain('MB');
    expect(row('notesPerMap')!.textContent).not.toContain('Changed');
  });

  it('only shows them to an admin', async () => {
    const { root, button } = await render('ADMIN', { tokensPerMap: 300 });
    expect(root.textContent).toContain('Only superadmins can change the limits.');
    expect(root.querySelector('details input')).toBeNull();
    expect(root.querySelector('output#tokensPerMap')!.textContent).toBe('300');
    expect(button('Save')).toBeUndefined();
    expect(button('Set to default')).toBeUndefined();
  });

  it('says at a limit being changed what people will be told when they reach it', async () => {
    const { row, type } = await render();
    expect(row('tokensPerMap')!.textContent).not.toContain('People will be told');

    await type('tokensPerMap', '200');
    expect(row('tokensPerMap')!.querySelector('q')!.textContent).toBe(
      'This map has 200 tokens, the most it can have',
    );
    await type('playerPictureBytes', '5');
    expect(row('playerPictureBytes')!.querySelector('q')!.textContent).toBe(
      'A picture can be at most 5 MB',
    );

    await type('tokensPerMap', '9999'); // cannot be saved
    expect(row('tokensPerMap')!.querySelector('q')).toBeNull();
  });

  describe('folding', () => {
    afterEach(() => localStorage.clear());

    const group = (root: HTMLElement, name: string) =>
      [...root.querySelectorAll('details')].find(
        (d) => d.querySelector('h2')!.textContent === name,
      )!;
    /** As the browser does it: the group opens or closes, and then tells of it. */
    const toggle = async (fold: HTMLDetailsElement, settle: () => Promise<void>) => {
      fold.open = !fold.open;
      fold.dispatchEvent(new Event('toggle'));
      await settle();
    };

    it('starts with every group unfolded, and remembers those folded by hand', async () => {
      const first = await render();
      expect([...first.root.querySelectorAll('details')].every((d) => d.open)).toBe(true);

      await toggle(group(first.root, 'Names and texts'), first.settle);
      expect(JSON.parse(localStorage.getItem(LIMIT_FOLDS_KEY)!)).toEqual(['Names and texts']);

      TestBed.resetTestingModule();
      const again = await render();
      expect(group(again.root, 'Names and texts').open).toBe(false);
      expect(group(again.root, 'On a map').open).toBe(true);

      await toggle(group(again.root, 'Names and texts'), again.settle);
      expect(JSON.parse(localStorage.getItem(LIMIT_FOLDS_KEY)!)).toEqual([]);
    });

    it('unfolds a group where a limit was changed by somebody else meanwhile', async () => {
      const { root, api, type, press, settle } = await render();
      await type('tokensPerMap', '100');
      await toggle(group(root, 'On a map'), settle);
      await toggle(group(root, 'Files'), settle);
      api.changeLimits.mockReturnValueOnce(refusal(409, 'Changed') as never);
      api.limits.mockReturnValueOnce(of(limits({ tokensPerMap: 200 })));

      await press('Save');

      expect(group(root, 'On a map').open).toBe(true);
      expect(group(root, 'Files').open).toBe(false);
    });

    it('has an icon of its own for each group', async () => {
      const { root } = await render();
      const icons = [...root.querySelectorAll('summary app-icon svg')].map((svg) => svg.innerHTML);
      expect(icons).toHaveLength(LIMIT_GROUPS.length);
      expect(new Set(icons).size).toBe(LIMIT_GROUPS.length);
    });

    it('says at the heading what is folded away', async () => {
      const { root, type } = await render('SUPERADMIN', { notesPerMap: 100 });
      await type('tokensPerMap', '200');
      const said = group(root, 'On a map').querySelector('summary .hint')!.textContent!;
      expect(said).toMatch(/^\d+ limits, 1 changed, 1 not saved$/);
    });

    it('shows what is looked for in a folded group, which is folded again afterwards', async () => {
      localStorage.setItem(LIMIT_FOLDS_KEY, JSON.stringify(['On a map']));
      const { root, search, settle } = await render();
      expect(group(root, 'On a map').open).toBe(false);

      await search('walls');
      expect(group(root, 'On a map').open).toBe(true);
      await toggle(group(root, 'On a map'), settle); // while searching: not remembered

      await search('');
      expect(group(root, 'On a map').open).toBe(false);
      await search('');
      expect(JSON.parse(localStorage.getItem(LIMIT_FOLDS_KEY)!)).toEqual(['On a map']);
    });
  });

  it('writes large numbers with a comma, also those not saved yet, and what is no number as typed', async () => {
    const { root, type } = await render();
    const change = () =>
      root.querySelector('.changes li')!.textContent!.replace(/\s+/g, ' ').trim();
    await type('noteTextLength', '5000');
    expect(change()).toMatch(/: 10,000 → 5,000$/);
    await type('noteTextLength', '20000');
    expect(root.textContent).toContain('It can be from 1 to 10,000');
    await type('noteTextLength', '5k');
    expect(change()).toMatch(/: 10,000 → 5k$/);
  });

  it('lists what will change before it is saved, and sends it with the values it showed', async () => {
    const { root, api, type, press } = await render();
    await type('tokensPerMap', '200');
    await type('uploadBytes', '20');
    const changes = [...root.querySelectorAll('.changes li')].map((li) =>
      li.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(changes).toEqual(['Tokens on a map: 500 → 200', 'Any file uploaded: 100 → 20']);

    await press('Save');

    expect(api.changeLimits).toHaveBeenCalledExactlyOnceWith(
      { tokensPerMap: 200, uploadBytes: 20 * MB },
      { tokensPerMap: 500, uploadBytes: 100 * MB },
    );
    expect(root.querySelector('.changes li')).toBeNull();
  });

  it('puts the values back with Undo, unless somebody changed them since', async () => {
    const { api, type, press, settle, row, field } = await render();
    const notices = TestBed.inject(NoticeService);
    await type('tokensPerMap', '200');
    await press('Save');
    const notice = notices.notices()[0];
    expect(notice).toMatchObject({ text: 'Limits saved.', action: { label: 'Undo' } });

    notices.act(notice.id);
    await settle();
    expect(api.changeLimits).toHaveBeenLastCalledWith({ tokensPerMap: 500 }, { tokensPerMap: 200 });
    expect(field('tokensPerMap').value).toBe('500');
    expect(row('tokensPerMap')!.textContent).not.toContain('Put back');
  });

  it('keeps what a limit was beside it after the notice has gone', async () => {
    const { type, press, row, field } = await render();
    await type('tokensPerMap', '200');
    await press('Save');
    expect(row('tokensPerMap')!.textContent).toMatch(/Was 500 before your change/);

    await press('Put back', row('tokensPerMap')!);
    expect(field('tokensPerMap').value).toBe('500');
  });

  it('saves nothing over what somebody else changed meanwhile, and says so', async () => {
    const { api, type, press, row, field } = await render();
    await type('tokensPerMap', '100');
    await type('notesPerMap', '50');
    api.changeLimits.mockReturnValueOnce(
      refusal(409, 'Somebody else changed these limits') as never,
    );
    api.limits.mockReturnValueOnce(of(limits({ tokensPerMap: 200 })));

    await press('Save');

    expect(row('tokensPerMap')!.textContent).toMatch(/Changed to 200 meanwhile; you entered 100\./);
    expect(row('notesPerMap')!.textContent).not.toContain('meanwhile');
    expect(field('tokensPerMap').value).toBe('100');

    await press('Save');
    expect(api.changeLimits).toHaveBeenLastCalledWith(
      { tokensPerMap: 100, notesPerMap: 50 },
      { tokensPerMap: 200, notesPerMap: 200 },
    );
  });

  it.each([
    ['', 'Enter a whole number'],
    ['many', 'Enter a whole number'],
    ['2.5', 'Enter a whole number'],
    ['0', 'It can be from 1 to 500'],
    ['501', 'It can be from 1 to 500'],
  ])('says why "%s" cannot be saved', async (text, problem) => {
    const { api, type, row, field, button } = await render();
    await type('tokensPerMap', text);
    expect(row('tokensPerMap')!.textContent).toContain(problem);
    expect(field('tokensPerMap').getAttribute('aria-invalid')).toBe('true');
    expect(button('Save').disabled).toBe(true);

    field('tokensPerMap').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(api.changeLimits).not.toHaveBeenCalled();
  });

  it('asks once more before a limit is cut to less than a tenth', async () => {
    const { api, type, press } = await render();
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(false);
    await type('tokensPerMap', '49');
    await press('Save');
    expect(ask.mock.calls[0][0].message).toContain('Tokens on a map: 500 to 49');
    expect(api.changeLimits).not.toHaveBeenCalled();

    ask.mockResolvedValue(true);
    await press('Save');
    expect(api.changeLimits).toHaveBeenCalledOnce();

    ask.mockClear();
    await type('notesPerMap', '20');
    await press('Save');
    expect(ask).not.toHaveBeenCalled();
  });

  it('finds limits by their names and keys, and keeps those being edited in sight', async () => {
    const { root, type, search, keys } = await render();
    await type('notesPerMap', '50');
    await search('tokensPerMap');
    expect(keys()).toEqual(['tokensPerMap', 'notesPerMap']);
    expect(root.querySelector('p[role=status].sr-only')!.textContent).toBe('2 limits found');
    await search('nothing such');
    expect(keys()).toEqual(['notesPerMap']);
  });

  it('shows only the changed ones, with their values to copy as the code has them', async () => {
    const { fixture, root, keys, settle } = await render('SUPERADMIN', {
      tokensPerMap: 300,
      uploadBytes: 20 * MB,
    });
    root.querySelector<HTMLInputElement>('.find input[type=checkbox]')!.click();
    await settle();
    expect(keys()).toEqual(['tokensPerMap', 'uploadBytes']);
    const page = fixture.componentInstance as unknown as { changedText: () => string };
    expect(page.changedText()).toBe(`tokensPerMap: 300\nuploadBytes: ${20 * MB}`);
    expect(root.textContent).toContain('Copy changed values');
  });

  it('says so when no limit is changed', async () => {
    const { root, settle } = await render();
    root.querySelector<HTMLInputElement>('.find input[type=checkbox]')!.click();
    await settle();
    expect(root.textContent).toContain('All limits are the default.');
  });

  it('sets a limit to its default with the rest of the draft', async () => {
    const { api, press, row, field } = await render('SUPERADMIN', { tokensPerMap: 300 });
    await press('Set to default', row('tokensPerMap')!);
    expect(field('tokensPerMap').value).toBe('500');
    expect(api.changeLimits).not.toHaveBeenCalled();
    await press('Save');
    expect(api.changeLimits).toHaveBeenCalledWith({ tokensPerMap: 500 }, { tokensPerMap: 300 });
  });

  it('says where another limit makes one have no effect', async () => {
    const { row } = await render('SUPERADMIN', { uploadBytes: 5 * MB });
    expect(row('libraryPictureBytes')!.textContent).toContain(
      '"Any file uploaded" is 5 MB, so this has no effect above that.',
    );
    expect(row('tokensPerPlayer')!.textContent).not.toContain('no effect');
  });

  it('knows what is not saved until it is saved or reverted', async () => {
    const { fixture, type, press, field } = await render();
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    await type('tokensPerMap', '200');
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    await press('Revert');
    expect(field('tokensPerMap').value).toBe('500');
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
  });

  it('shows the limits as they are when a save got no answer', async () => {
    const { api, root, type, press, field } = await render();
    await type('tokensPerMap', '200');
    api.changeLimits.mockReturnValueOnce(refusal(0) as never);
    api.limits.mockReturnValueOnce(of(limits({ tokensPerMap: 200 })));

    await press('Save');

    expect(root.querySelector('app-save-bar [role=alert]')!.textContent).toContain(
      'it is not certain whether the limits were changed',
    );
    expect(field('tokensPerMap').value).toBe('200');
    expect(root.querySelector('.changes li')).toBeNull();
  });

  it('can be tried again when the limits did not load', async () => {
    const { api, press, fixture } = await render();
    api.limits.mockReturnValueOnce(refusal(503, 'The database is away') as never);
    fixture.destroy();
    const again = TestBed.createComponent(LimitsPage);
    await again.whenStable();
    again.detectChanges();
    const page = again.nativeElement as HTMLElement;
    expect(page.querySelector('[role=alert]')!.textContent).toBe('The database is away');
    await press('Try again', page);
    again.detectChanges();
    expect(page.querySelectorAll('details li').length).toBeGreaterThan(30);
  });
});
