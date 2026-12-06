import { describe, expect, it } from 'vitest';
import { HitLocationTable, HitPoints, Token } from '../../../core/models';
import { armorUsed, canSeeSheet, gearLocationsOf } from './sheet-rules';

const table: HitLocationTable = {
  id: 'h',
  name: 'Humanoid',
  rolls: [{ name: 'Melee', die: 20 }],
  locations: [
    { id: 'l1', number: 1, name: 'Head', rolls: [{ from: 20, to: 20 }], box: null },
    { id: 'l2', number: null, name: 'Not numbered yet', rolls: [{ from: 1, to: 1 }], box: null },
    { id: null, number: 3, name: 'Not saved', rolls: [{ from: 2, to: 2 }], box: null },
  ],
  totalBox: null,
};

const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [table],
  locationsReduceTotal: false,
  armorEnabled: true,
};

describe('canSeeSheet', () => {
  const pc = { id: 't1', type: 'PC', label: 'Hero', ownerParticipantId: 'p1' } as Token;

  it('shows the GM every sheet, and a player those of the PCs they control', () => {
    expect(canSeeSheet({ ...pc, type: 'NPC' } as Token, true, null)).toBe(true);
    expect(canSeeSheet(pc, false, 'p1')).toBe(true);
    expect(canSeeSheet(pc, false, 'p2')).toBe(false);
    expect(canSeeSheet({ ...pc, type: 'NPC' } as Token, false, 'p1')).toBe(false);
  });

  it('shows nobody but the GM the sheet of a PC without a player', () => {
    const unowned = { ...pc, ownerParticipantId: null } as unknown as Token;
    expect(canSeeSheet(unowned, false, null)).toBe(false);
    expect(canSeeSheet(unowned, false, undefined)).toBe(false);
  });
});

describe('armorUsed', () => {
  it('needs hit points and armor both on', () => {
    expect(armorUsed(hitPoints)).toBe(true);
    expect(armorUsed({ ...hitPoints, enabled: false })).toBe(false);
    expect(armorUsed({ ...hitPoints, armorEnabled: undefined })).toBe(false);
  });
});

describe('gearLocationsOf', () => {
  it('gives the saved, numbered locations of the table when the campaign uses hit locations', () => {
    expect(gearLocationsOf(hitPoints, table).map((l) => l.name)).toEqual(['Head']);
    expect(gearLocationsOf(hitPoints, null)).toEqual([]);
    expect(gearLocationsOf({ ...hitPoints, hitLocationsUsed: false }, table)).toEqual([]);
    expect(gearLocationsOf({ ...hitPoints, enabled: false }, table)).toEqual([]);
  });
});
