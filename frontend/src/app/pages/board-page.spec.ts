import { describe, expect, it } from 'vitest';
import { Token } from '../core/models';
import { pinnedSheetToken } from './board-page';

const base: Token = {
  id: 't',
  type: 'NPC',
  label: 'Orc',
  description: null,
  x: 0,
  y: 0,
  color: '#000000',
  ownerParticipantId: null,
  imageId: null,
  visionRadius: 6,
  revealed: true,
  characterId: 't',
  rotation: 0,
  acted: false,
  states: [],
  wounds: [],
};

describe('pinnedSheetToken', () => {
  const pip: Token = { ...base, id: 'pip', type: 'PC', label: 'Pip', ownerParticipantId: 'alice' };
  const ada: Token = { ...base, id: 'ada', type: 'PC', label: 'Ada', ownerParticipantId: 'alice' };
  const orc: Token = { ...base, id: 'orc' };

  it('takes the PC/NPC selected and keeps it when the selection is cleared', () => {
    expect(pinnedSheetToken(null, orc, [orc], true, null)).toBe(orc);
    expect(pinnedSheetToken(orc, null, [orc], true, null)).toBe(orc);
    expect(pinnedSheetToken(orc, pip, [orc, pip], true, null)).toBe(pip);
  });

  it('keeps the last one when it is not on the map shown, and follows changes to it when it is', () => {
    expect(pinnedSheetToken(orc, null, [], true, null)).toBe(orc);
    const renamed = { ...orc, label: 'Big orc' };
    expect(pinnedSheetToken(orc, null, [renamed], true, null)).toBe(renamed);
  });

  it('leaves a player their own PC when they select a token whose sheet they may not see', () => {
    expect(pinnedSheetToken(pip, orc, [pip, orc], false, 'alice')).toBe(pip);
    expect(pinnedSheetToken(pip, ada, [pip, ada], false, 'alice')).toBe(ada);
  });

  it('drops it once the viewer may no longer see its sheet', () => {
    expect(pinnedSheetToken(orc, null, [orc], false, 'alice')).toBeNull();
    const given = { ...pip, ownerParticipantId: 'bob' };
    expect(pinnedSheetToken(pip, null, [given], false, 'alice')).toBeNull();
  });
});
