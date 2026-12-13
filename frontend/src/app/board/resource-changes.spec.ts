import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CharacterSheet, ResourceChanged, SetResourceRequest } from '../core/models';
import { NoticeService } from '../ui/notices';
import { ResourceChanges } from './resource-changes';

const bennies = { id: 'b', name: 'Bennies', current: 2, max: 3 };

const sheetWith = (current: number): CharacterSheet => ({
  characterId: 'c',
  tokenIds: ['t1'],
  stats: [],
  skills: [],
  total: null,
  locations: [],
  resources: [{ ...bennies, current }],
});

function setup(answer: (change: SetResourceRequest) => ResourceChanged) {
  const setResource = vi.fn(async (_tokenId: string, change: SetResourceRequest) => answer(change));
  TestBed.configureTestingModule({ providers: provideBoardStore({ setResource }) });
  const notices = TestBed.inject(NoticeService);
  return { changes: TestBed.inject(ResourceChanges), setResource, notices };
}

describe('ResourceChanges', () => {
  it('saves a change, and tells one the Dice log got with Undo, which puts back what it had', async () => {
    const { changes, setResource, notices } = setup((change) =>
      change.undo
        ? { sheet: sheetWith(2), line: null, from: null }
        : { sheet: sheetWith(3), line: 'l1', from: 2 },
    );

    await changes.change('t1', 'Vasana', bennies, { add: 1 });

    expect(setResource).toHaveBeenCalledWith('t1', { resourceId: 'b', add: 1 });
    const [notice] = notices.notices();
    expect(notice.text).toBe('Vasana · Bennies 2 → 3');
    expect(notice.action?.label).toBe('Undo');

    notices.act(notice.id);
    await Promise.resolve();
    expect(setResource).toHaveBeenLastCalledWith('t1', { resourceId: 'b', value: 2, undo: 'l1' });
  });

  it('tells a change no one else sees with Undo too, which puts back what it had', async () => {
    const { changes, setResource, notices } = setup((change) => ({
      sheet: sheetWith(change.value ?? 0),
      line: null,
      from: null,
    }));

    await changes.change('t1', 'Vasana', bennies, { value: 0 });

    const [notice] = notices.notices();
    expect(notice.text).toBe('Vasana · Bennies 2 → 0');
    notices.act(notice.id);
    await Promise.resolve();
    expect(setResource).toHaveBeenLastCalledWith('t1', { resourceId: 'b', value: 2 });
  });

  it('keeps one notice for a run of changes, whose Undo goes back to where it began', async () => {
    const now = new Map([
      ['t1', 4],
      ['t2', 4],
    ]);
    const setResource = vi.fn(async (tokenId: string, change: SetResourceRequest) => {
      now.set(tokenId, change.value ?? now.get(tokenId)! + (change.add ?? 0));
      return { sheet: sheetWith(now.get(tokenId)!), line: null, from: null };
    });
    TestBed.configureTestingModule({ providers: provideBoardStore({ setResource }) });
    const notices = TestBed.inject(NoticeService);
    const changes = TestBed.inject(ResourceChanges);
    const slots = { ...bennies, max: 4 };

    await changes.change('t1', 'Vasana', { ...slots, current: 4 }, { add: -1 });
    await changes.change('t1', 'Vasana', { ...slots, current: 3 }, { add: -1 });
    await changes.change('t2', 'Brom', { ...slots, current: 4 }, { add: -1 });

    expect(notices.notices().map((n) => n.text)).toEqual([
      'Vasana · Bennies 4 → 2',
      'Brom · Bennies 4 → 3',
    ]);
    notices.act(notices.notices()[0].id);
    await Promise.resolve();
    expect(setResource).toHaveBeenLastCalledWith('t1', { resourceId: 'b', value: 4 });
  });

  it('tells nothing when a change no one else sees ends where the run began', async () => {
    let now = 2;
    const { changes, notices } = setup((change) => {
      now += change.add ?? 0;
      return { sheet: sheetWith(now), line: null, from: null };
    });

    await changes.change('t1', 'Vasana', { ...bennies, current: 2 }, { add: 1 });
    await changes.change('t1', 'Vasana', { ...bennies, current: 3 }, { add: -1 });

    expect(notices.notices()).toEqual([]);
  });

  it('tells a refusal', async () => {
    let refuse = false;
    const { changes, notices } = setup(() => {
      if (refuse) {
        throw new HttpErrorResponse({ status: 400, error: { message: 'No such resource' } });
      }
      return { sheet: sheetWith(5), line: null, from: null };
    });

    await changes.change('t1', 'Vasana', bennies, { value: 5 });
    notices.clear();

    refuse = true;
    await changes.change('t1', 'Vasana', bennies, { value: 5 });
    expect(notices.notices().map((n) => `${n.kind}: ${n.text}`)).toEqual([
      'error: No such resource',
    ]);
  });

  it('tells when the change could not be taken back', async () => {
    const { changes, notices } = setup((change) => {
      if (change.undo) {
        throw new HttpErrorResponse({ status: 404 });
      }
      return { sheet: sheetWith(1), line: 'l1', from: 2 };
    });
    await changes.change('t1', 'Vasana', bennies, { add: -1 });
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(notices.notices().map((n) => n.kind)).toEqual(['error']));
  });
});
