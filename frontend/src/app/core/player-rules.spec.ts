import { describe, expect, it } from 'vitest';
import {
  addSentence,
  drawSentence,
  movesSentence,
  pcMovesChange,
  pcMovesOf,
  PlayerRules,
  playerRulesOf,
  playersMayAdd,
  rulesChangeText,
  rulesUndo,
} from './player-rules';
import { SessionSettings } from './models';

const rules = (over: Partial<PlayerRules> = {}): PlayerRules => ({
  playersMoveAnyPc: false,
  playersAddTokens: true,
  playersDraw: true,
  playersFrozen: false,
  ...over,
});

describe('pcMovesOf and pcMovesChange', () => {
  it('reads No PCs while paused, whatever all PCs says, else Own or All', () => {
    expect(pcMovesOf(rules({ playersFrozen: true, playersMoveAnyPc: true }))).toBe('NONE');
    expect(pcMovesOf(rules())).toBe('OWN');
    expect(pcMovesOf(rules({ playersMoveAnyPc: true }))).toBe('ALL');
  });

  it('pauses without touching all PCs, so letting them move again gives it back', () => {
    expect(pcMovesChange('NONE')).toEqual({ playersFrozen: true });
    expect(pcMovesChange('OWN')).toEqual({ playersFrozen: false, playersMoveAnyPc: false });
    expect(pcMovesChange('ALL')).toEqual({ playersFrozen: false, playersMoveAnyPc: true });
  });
});

describe('playersMayAdd', () => {
  it('lets players add PCs when the GM allows it and their moves are not paused', () => {
    expect(playersMayAdd(rules())).toBe(true);
    expect(playersMayAdd(rules({ playersAddTokens: false }))).toBe(false);
    expect(playersMayAdd(rules({ playersFrozen: true }))).toBe(false);
    expect(playersMayAdd(null)).toBe(false);
  });
});

describe('the sentences', () => {
  it('says all PCs, never any PC, and what a pause holds back', () => {
    expect(movesSentence('ALL')).toBe('Players move all PCs');
    expect(movesSentence('OWN')).toBe('Players move their own PCs');
    expect(movesSentence('NONE')).toContain("can't move, turn, light or add PCs, or move objects");
    expect([movesSentence('ALL'), movesSentence('OWN'), movesSentence('NONE')].join()).not.toMatch(
      /any PC/,
    );
  });

  it('tells adding and drawing, and that adding waits for the moves', () => {
    expect(addSentence(rules())).toBe('Players can add their own PCs');
    expect(addSentence(rules({ playersAddTokens: false }))).toBe("Players can't add PCs");
    expect(addSentence(rules({ playersFrozen: true }))).toContain('once their moves are back');
    expect(drawSentence(rules())).toBe('Players can draw on the maps');
    expect(drawSentence(rules({ playersDraw: false }))).toBe("Players can't draw");
  });
});

describe('rulesChangeText', () => {
  it('tells nothing when nothing changed for the players, such as a rule turned off and on', () => {
    expect(rulesChangeText(rules(), rules())).toBeNull();
    // While paused, whether all PCs move shows nowhere yet.
    expect(
      rulesChangeText(
        rules({ playersFrozen: true }),
        rules({ playersFrozen: true, playersMoveAnyPc: true }),
      ),
    ).toBeNull();
  });

  it('tells each kind of change of the moves', () => {
    expect(rulesChangeText(rules(), rules({ playersFrozen: true }))).toBe(
      "paused the players' moves",
    );
    expect(rulesChangeText(rules({ playersFrozen: true }), rules())).toBe(
      'let players move their own PCs again',
    );
    expect(
      rulesChangeText(
        rules({ playersFrozen: true, playersMoveAnyPc: true }),
        rules({ playersMoveAnyPc: true }),
      ),
    ).toBe('let players move again, all PCs');
    expect(rulesChangeText(rules(), rules({ playersMoveAnyPc: true }))).toBe(
      'let players move all PCs',
    );
    expect(rulesChangeText(rules({ playersMoveAnyPc: true }), rules())).toBe(
      'let players move only their own PCs',
    );
  });

  it('joins several changes into one sentence', () => {
    expect(
      rulesChangeText(
        rules(),
        rules({ playersFrozen: true, playersAddTokens: false, playersDraw: false }),
      ),
    ).toBe("paused the players' moves, turned adding PCs off and turned drawing off");
    expect(rulesChangeText(rules({ playersAddTokens: false }), rules({ playersDraw: false }))).toBe(
      'let players add PCs and turned drawing off',
    );
  });
});

describe('rulesUndo', () => {
  it('puts back only what changed, as it was', () => {
    expect(rulesUndo(rules(), rules({ playersFrozen: true, playersDraw: false }))).toEqual({
      playersFrozen: false,
      playersDraw: true,
    });
    expect(rulesUndo(rules({ playersMoveAnyPc: true }), rules())).toEqual({
      playersMoveAnyPc: true,
    });
    expect(rulesUndo(rules(), rules())).toEqual({});
  });
});

describe('playerRulesOf', () => {
  it('takes only the player rules, a missing pause as none', () => {
    const settings = {
      playersMoveAnyPc: true,
      playersAddTokens: false,
      playersDraw: true,
      doorThickness: 16,
      tokenSnap: 'FREE',
    } as SessionSettings;
    expect(playerRulesOf(settings)).toEqual({
      playersMoveAnyPc: true,
      playersAddTokens: false,
      playersDraw: true,
      playersFrozen: false,
    });
  });
});
