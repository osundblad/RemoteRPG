import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import { Resource, Rest } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { offeredRests, RestButton } from './rest-button';

const resource = (name: string, rest: string | null): Resource => ({
  id: name,
  name,
  max: 3,
  formula: null,
  ownMax: false,
  pcsOnly: false,
  rest,
  restEmpties: false,
  everyone: false,
});
const short: Rest = { name: 'Short rest', heals: false };
const long: Rest = { name: 'Long rest', heals: true };
const resources = [
  resource('Ki', 'short rest'),
  resource('Slots', 'Long rest'),
  resource('Luck', null),
];

describe('offeredRests', () => {
  it('bring back what comes back with them or a rest before them, and say when they heal', () => {
    expect(offeredRests([short, long], resources).map((o) => [o.fills, o.problem])).toEqual([
      ['Ki', null],
      ['Ki, Slots · heals fully', null],
    ]);
  });

  it('say why a rest that brings nothing back cannot be given', () => {
    expect(offeredRests([{ name: 'Nap', heals: false }], resources)[0]).toEqual({
      rest: { name: 'Nap', heals: false },
      fills: '',
      problem: 'Nap brings nothing back: no resource comes back with it',
    });
  });
});

describe('RestButton', () => {
  function create(rests: Rest[], pcs: string[], refuse = false) {
    const rest = vi.fn(async (name: string) => {
      if (refuse) {
        throw new HttpErrorResponse({ status: 409, error: { message: 'Not during a fight' } });
      }
      return { undoId: 'u1', rest: name, names: pcs };
    });
    const undoRest = vi.fn(async () => 1);
    TestBed.configureTestingModule({ providers: provideBoardStore({ rest, undoRest }) });
    const fixture = TestBed.createComponent(RestButton);
    fixture.componentRef.setInput('rests', rests);
    fixture.componentRef.setInput('resources', resources);
    fixture.componentRef.setInput('pcs', pcs);
    fixture.componentRef.setInput('mapId', 'm1');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const notices = TestBed.inject(NoticeService);
    return { fixture, root, rest, undoRest, notices };
  }

  it('is a button named as the campaign names its one rest, which rests the PCs and offers Undo', async () => {
    const { root, rest, undoRest, notices } = create([short], ['Brom', 'Vasana']);
    const button = root.querySelector('button')!;
    expect(button.textContent?.trim()).toBe('Short rest');
    expect(button.title).toBe('Short rest for Brom, Vasana: Ki');

    button.click();
    await vi.waitFor(() => expect(notices.notices()).toHaveLength(1));
    expect(rest).toHaveBeenCalledWith('Short rest', 'm1');
    const [notice] = notices.notices();
    expect(notice.text).toBe('Short rest: Brom, Vasana');
    notices.act(notice.id);
    expect(undoRest).toHaveBeenCalledWith('u1');
  });

  it('is off without PCs on the map, and says why', () => {
    const { root } = create([short, long], []);
    const button = root.querySelector('button')!;
    expect(button.textContent?.trim()).toBe('Rest');
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('There are no PCs on this map to rest');
  });

  it('is a menu of the rests, naming the PCs and what each brings back', async () => {
    const { root, fixture, rest } = create([short, long, { name: 'Nap', heals: false }], ['Brom']);
    root.querySelector<HTMLButtonElement>('.menu-trigger')!.click();
    fixture.detectChanges();
    expect(root.querySelector('.menu-heading')?.textContent?.trim()).toBe('For Brom');
    const items = [...root.querySelectorAll<HTMLButtonElement>('[role=menuitem]')];
    const text = (i: HTMLElement, part: string) => i.querySelector(part)?.textContent?.trim();
    expect(items.map((i) => [text(i, '.rest-name'), text(i, '.fills')])).toEqual([
      ['Short rest', 'Ki'],
      ['Long rest', 'Ki, Slots · heals fully'],
      ['Nap', 'Ki, Slots · heals fully'],
    ]);

    items[1].click();
    await vi.waitFor(() => expect(rest).toHaveBeenCalledWith('Long rest', 'm1'));
  });

  it('tells a refusal', async () => {
    const { root, notices } = create([short], ['Brom'], true);
    root.querySelector('button')!.click();
    await vi.waitFor(() =>
      expect(notices.notices().map((n) => `${n.kind}: ${n.text}`)).toEqual([
        'error: Not during a fight',
      ]),
    );
  });
});
