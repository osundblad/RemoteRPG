import { describe, expect, it } from 'vitest';
import { CampaignState, Token, Wound } from '../core/models';
import {
  badgeIcon,
  badgesSignature,
  TokenBadge,
  tokenBadges,
  totalHpWound,
  WOUND_BADGE,
  woundLevel,
} from './state-badges';

const state = (id: string, icon: string): CampaignState => ({
  id,
  name: id,
  icon,
  hasDuration: true,
  mayAct: true,
});

const stunned = state('stunned', 'stun');
const prone = state('prone', 'down');
const blinded = state('blinded', 'blind');
/** The campaign's order: stunned, prone, blinded. */
const campaign = [stunned, prone, blinded];

const wound = (name: string, fields: Partial<Wound> = {}): Wound => ({
  name,
  down: false,
  currentHp: 8,
  maxHp: 12,
  level: 'WOUNDED',
  ...fields,
});

const token = (states: Token['states'], wounds: Wound[] = []): Token =>
  ({ id: 't1', states, wounds }) as unknown as Token;

describe('tokenBadges', () => {
  /** Got prone first, then blinded, then stunned. */
  const orc = token([
    { stateId: 'prone', turnsLeft: 2 },
    { stateId: 'blinded', turnsLeft: null },
    { stateId: 'stunned', turnsLeft: 1 },
  ]);

  it("shows the states in the campaign's order, not the order the token got them, with the turns they have left", () => {
    expect(tokenBadges(orc, campaign, true, true, false)).toEqual([
      { key: 'stunned', state: stunned, turnsLeft: 1 },
      { key: 'prone', state: prone, turnsLeft: 2 },
      { key: 'blinded', state: blinded, turnsLeft: null },
    ]);
  });

  it('puts the Total HP wound before the states', () => {
    const hurt = wound('Total HP');
    const badges = tokenBadges({ ...orc, wounds: [hurt] }, campaign, true, true, true);
    expect(badges.map((b) => b.key)).toEqual([WOUND_BADGE, 'stunned', 'prone', 'blinded']);
    expect(badges[0]).toEqual({ key: WOUND_BADGE, wound: hurt });
  });

  it('shows the wound also on a map that does not show states, and nothing else there', () => {
    const hurt = token([{ stateId: 'prone', turnsLeft: null }], [wound('Total HP')]);
    expect(tokenBadges(hurt, campaign, false, true, true).map((b) => b.key)).toEqual([WOUND_BADGE]);
    expect(tokenBadges(orc, campaign, false, true, true)).toEqual([]);
  });

  it('leaves out how many turns are left when the viewer is not told', () => {
    const turns = tokenBadges(orc, campaign, true, false, false).map((b) =>
      'turnsLeft' in b ? b.turnsLeft : 'wound',
    );
    expect(turns).toEqual([null, null, null]);
  });

  it('leaves out a state the campaign no longer has, and one without an id', () => {
    const gone = token([{ stateId: 'gone', turnsLeft: 1 }]);
    expect(tokenBadges(gone, [...campaign, { ...prone, id: null }], true, true, false)).toEqual([]);
  });
});

describe('totalHpWound', () => {
  it('is the first wound, named Total HP, while the campaign tracks Total HP', () => {
    const total = wound('Total HP');
    expect(totalHpWound(token([], [total, wound('Head')]), true)).toBe(total);
    expect(totalHpWound(token([], [total]), false)).toBeNull();
  });

  it('is none for a token that has lost no Total HP, also when a hurt hit location has that name', () => {
    expect(totalHpWound(token([], []), true)).toBeNull();
    expect(totalHpWound(token([], [wound('Head'), wound('Total HP')]), true)).toBeNull();
    expect(totalHpWound({ id: 't1', states: [] } as unknown as Token, true)).toBeNull();
  });
});

describe('woundLevel and badgeIcon', () => {
  it('fills the blood drop more the more HP is lost; a disabled location is down whatever its level', () => {
    const icon = (w: Wound) => badgeIcon({ key: WOUND_BADGE, wound: w });
    expect(icon(wound('Total HP', { level: 'LIGHT' }))).toBe('state-bleeding');
    expect(icon(wound('Total HP', { level: 'WOUNDED' }))).toBe('blood-drop-half');
    expect(icon(wound('Total HP', { level: 'HEAVY' }))).toBe('blood-drop-most');
    expect(icon(wound('Total HP', { down: true, level: 'HEAVY' }))).toBe('blood-drop-full');
    expect(woundLevel(wound('Total HP', { level: undefined }))).toBe('LIGHT');
  });

  it("shows a state's own icon", () => {
    expect(badgeIcon({ key: 'blinded', state: blinded, turnsLeft: null })).toBe('state-blind');
  });
});

describe('badgesSignature', () => {
  it('changes with the icons, the turns left and the wound, so the badges are made again only then', () => {
    const badge = (s: CampaignState, turnsLeft: number | null): TokenBadge => ({
      key: s.id!,
      state: s,
      turnsLeft,
    });
    const now = badgesSignature([badge(prone, 2)]);
    expect(badgesSignature([badge(prone, 2)])).toBe(now);
    expect(badgesSignature([badge(prone, 1)])).not.toBe(now);
    expect(badgesSignature([badge(stunned, 2)])).not.toBe(now);
    const wounded = badgesSignature([{ key: WOUND_BADGE, wound: wound('Total HP') }]);
    const heavy = badgesSignature([
      { key: WOUND_BADGE, wound: wound('Total HP', { level: 'HEAVY' }) },
    ]);
    expect(heavy).not.toBe(wounded);
    expect(badgesSignature([])).toBe('');
  });
});
