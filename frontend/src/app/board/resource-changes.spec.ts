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

  it('tells nothing of a change no one else sees, and tells a refusal', async () => {
    let refuse = false;
    const { changes, notices } = setup(() => {
      if (refuse) {
        throw new HttpErrorResponse({ status: 400, error: { message: 'No such resource' } });
      }
      return { sheet: sheetWith(5), line: null, from: null };
    });

    await changes.change('t1', 'Vasana', bennies, { value: 5 });
    expect(notices.notices()).toEqual([]);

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
