import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CreatureLibrary } from '../core/creature-library';
import {
  BoardSnapshot,
  CharacterSheet,
  Creature,
  CreatureChanges,
  HitPoints,
  Token,
} from '../core/models';
import { NoticeService } from '../ui/notices';
import { CreatureSaving } from './creature-saving';

const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: false,
  tables: [],
  locationsReduceTotal: false,
};

const board = {
  stats: [{ id: 's1', name: 'Strength', abbreviation: 'STR' }],
  skills: [],
  hitPoints,
  fields: [],
} as unknown as BoardSnapshot;

/** A wounded orc's sheet as the server has it. */
const sheet: CharacterSheet = {
  characterId: 'c',
  tokenIds: ['t1'],
  stats: [{ statId: 's1', value: 12 }],
  skills: [{ name: 'Axe', value: 40, experience: 3, heldExperience: 1 }],
  total: { max: 10, current: 3 },
  locations: [],
  description: 'Grumpy',
};

/** The server refusing a call, with its reason. */
const refusal = (message: string) => new HttpErrorResponse({ status: 400, error: { message } });

const token = {
  id: 't1',
  type: 'NPC',
  label: 'Orc 3',
  color: '#556b2f',
  imageId: 'img',
  size: 2,
} as Token;

/** The newest notice, kind and words. */
function told(): string | undefined {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`)
    .at(-1);
}

describe('CreatureSaving', () => {
  let library: Creature[];
  let saved: CreatureChanges[];
  let refuse: HttpErrorResponse | null;
  const loadSheet = vi.fn(async () => sheet);

  beforeEach(() => {
    vi.useFakeTimers();
    library = [];
    saved = [];
    refuse = null;
    loadSheet.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({ board: signal(board), loadSheet }),
        {
          provide: CreatureLibrary,
          useValue: {
            creatures: () => library,
            load: vi.fn(async () => library),
            save: vi.fn(async (changes: CreatureChanges) => {
              if (refuse) {
                throw refuse;
              }
              saved.push(changes);
              return library;
            }),
          },
        },
      ],
    });
    return TestBed.inject(CreatureSaving);
  };

  it('saves an NPC under its name without its number, at full health, with its look', async () => {
    const saving = setup();
    await saving.saveToken(token);

    expect(loadSheet).toHaveBeenCalledWith('t1');
    expect(saved).toEqual([
      {
        saved: [
          {
            id: null,
            name: 'Orc',
            sheet: expect.objectContaining({
              stats: { STR: 12 },
              skills: { Axe: 40 },
              hp: expect.objectContaining({ total: 10 }),
              description: 'Grumpy',
            }),
            size: 2,
            color: '#556b2f',
            imageId: 'img',
            form: null,
          },
        ],
        removed: [],
      },
    ]);
    // Without the Axe's experience: the NPCs added from it start without any.
    expect(saved[0].saved[0].sheet).not.toHaveProperty('experience');
    expect(saved[0].saved[0].sheet).not.toHaveProperty('heldExperience');
    expect(told()).toBe('success: Saved Orc to the creature library (Campaign › Creatures).');
  });

  it('takes the sheet the panel shows when it is given, and cuts a long name to fit', async () => {
    const saving = setup();
    const long = { ...token, label: `${'Ancient red dragon of the '.repeat(2)}deep` } as Token;
    await saving.saveToken(long, { ...sheet, skills: [] });

    expect(loadSheet).not.toHaveBeenCalled();
    const creature = saved[0].saved[0];
    expect(creature.name).toHaveLength(40);
    expect(creature.name).toBe('Ancient red dragon of the Ancient red dr');
    expect(creature.sheet.skills).toEqual({});
  });

  it('asks before replacing a creature of the name, and replaces it keeping its id', async () => {
    library = [{ ...({} as Creature), id: 'c1', name: 'orc' }];
    const saving = setup();
    await saving.saveToken(token);

    expect(saved).toEqual([]);
    expect(saving.clash()).toMatchObject({ creature: { name: 'Orc' }, existing: { id: 'c1' } });

    await saving.replace();
    expect(saving.clash()).toBeNull();
    expect(saved[0].saved[0]).toMatchObject({ id: 'c1', name: 'Orc' });
    expect(told()).toContain('success: Saved Orc');
  });

  it('saves under another name, and keeps asking when that is refused', async () => {
    library = [{ ...({} as Creature), id: 'c1', name: 'Orc' }];
    const saving = setup();
    await saving.saveToken(token);

    refuse = refusal('There are two creatures called Orc chief');
    await expect(saving.saveAs(' Orc chief ')).rejects.toThrow();
    expect(saving.clash()).not.toBeNull();

    refuse = null;
    await saving.saveAs(' Orc chief ');
    expect(saved[0].saved[0]).toMatchObject({ id: null, name: 'Orc chief' });
    expect(saving.clash()).toBeNull();
    expect(told()).toContain('success: Saved Orc chief');

    await saving.saveAs('Nothing waits');
    expect(saved).toHaveLength(1);
  });

  it('drops the creature waiting on Cancel', async () => {
    library = [{ ...({} as Creature), id: 'c1', name: 'Orc' }];
    const saving = setup();
    await saving.saveToken(token);
    saving.cancel();
    expect(saving.clash()).toBeNull();
    await saving.replace();
    expect(saved).toEqual([]);
  });

  it('tells why a save failed', async () => {
    const saving = setup();
    refuse = refusal('At most 200 creatures');
    await saving.saveToken(token);
    expect(told()).toBe('error: At most 200 creatures');

    loadSheet.mockRejectedValueOnce(new Error('offline'));
    await saving.saveToken(token);
    expect(told()).toBe('error: Could not save Orc to the library.');
  });
});
