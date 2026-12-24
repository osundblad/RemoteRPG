import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionSettings } from '../core/models';
import { provideBoardActions, providedBoardActions } from '../../testing/board-actions';
import { NoticeService } from '../ui/notices';
import { PlayerRules, RULES_NOTICE_DELAY_MS } from './player-rules';

const settings = (over: Partial<SessionSettings> = {}): SessionSettings => ({
  playersMoveAnyPc: false,
  playersAddTokens: true,
  playersDraw: true,
  doorThickness: 16,
  tokenSnap: 'FREE',
  ...over,
});

function setup(role: 'GM' | 'PLAYER', start: SessionSettings = settings()) {
  const actions = provideBoardActions();
  const changes: Partial<SessionSettings>[] = [];
  actions.updateSettings.mockImplementation((c) => changes.push(c));
  const fixture = TestBed.createComponent(PlayerRules);
  fixture.componentRef.setInput('settings', start);
  fixture.componentRef.setInput('canChange', role === 'GM');
  fixture.componentRef.setInput('isGm', role === 'GM');
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const pill = root.querySelector<HTMLButtonElement>('.pill')!;
  const set = (s: SessionSettings) => {
    fixture.componentRef.setInput('settings', s);
    fixture.detectChanges();
  };
  const open = () => {
    pill.click();
    fixture.detectChanges();
  };
  const offGlyphs = () =>
    [...pill.querySelectorAll('.glyph')].map((g) => g.classList.contains('off'));
  const sentences = () => [...root.querySelectorAll('.sentence')].map((p) => p.textContent?.trim());
  const notices = () => TestBed.inject(NoticeService).notices();
  return { fixture, root, pill, set, open, offGlyphs, sentences, changes, notices };
}

describe('PlayerRules', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows everybody the three rules, one struck through while it is off', () => {
    const view = setup('PLAYER', settings({ playersDraw: false }));
    expect(view.offGlyphs()).toEqual([false, false, true]);
    expect(view.pill.title).toContain('Players move their own PCs');
    expect(view.pill.title).toContain("Players can't draw");

    view.set(settings({ playersFrozen: true }));
    // Paused: no PCs move, and none are added meanwhile.
    expect(view.offGlyphs()).toEqual([true, true, false]);
  });

  it('leaves drawing out of the rules in a campaign without the Draw tool', () => {
    const view = setup('GM', settings({ tools: ['SHEET'] }));
    expect(view.offGlyphs()).toEqual([false, false]);
    expect(view.pill.title).not.toContain('draw');
    view.open();
    expect(view.root.querySelector('[aria-label="Drawing"]')).toBeNull();
    expect(view.sentences()).toHaveLength(2);
  });

  it('draws all PCs apart from own PCs', () => {
    const view = setup('PLAYER');
    const own = view.pill.querySelector('.glyph app-icon')!.innerHTML;
    view.set(settings({ playersMoveAnyPc: true }));
    expect(view.pill.querySelector('.glyph app-icon')!.innerHTML).not.toBe(own);
  });

  it('tells a player the rules in words, with nothing to change', () => {
    const view = setup('PLAYER', settings({ playersMoveAnyPc: true, playersAddTokens: false }));
    view.open();
    expect(view.sentences()).toEqual([
      'Players move all PCs',
      "Players can't add PCs",
      'Players can draw on the maps',
    ]);
    expect(view.root.querySelector('app-segmented-control')).toBeNull();
    expect(view.root.querySelector('input')).toBeNull();
    expect(view.pill.classList).toContain('info');
  });

  it('lets the GM pick which PCs players move, and turn adding and drawing on and off', () => {
    const view = setup('GM');
    view.open();
    const radios = view.root.querySelectorAll<HTMLInputElement>('app-segmented-control input');
    expect([...radios].map((r) => r.getAttribute('aria-label'))).toEqual([
      'No PCs',
      'Own PCs',
      'All PCs',
    ]);
    expect(radios[1].checked).toBe(true);

    radios[0].dispatchEvent(new Event('change'));
    radios[2].dispatchEvent(new Event('change'));
    const boxes = view.root.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    boxes[1].checked = false;
    boxes[1].dispatchEvent(new Event('change'));

    expect(view.changes).toEqual([
      { playersFrozen: true },
      { playersFrozen: false, playersMoveAnyPc: true },
      { playersDraw: false },
    ]);
  });

  it('marks the paused moves for the GM, so they are not left on', () => {
    const view = setup('GM', settings({ playersFrozen: true }));
    expect(view.pill.querySelector('.glyph')!.classList).toContain('paused');
  });

  it('closes with Escape, back on the pill, and with a press elsewhere', () => {
    const view = setup('GM');
    document.body.appendChild(view.root);
    view.open();
    view.root
      .querySelector('.rules-box')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    view.fixture.detectChanges();
    expect(view.root.querySelector('.rules-box')).toBeNull();
    expect(document.activeElement).toBe(view.pill);

    view.open();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    view.fixture.detectChanges();
    expect(view.root.querySelector('.rules-box')).toBeNull();
    view.root.remove();
  });

  describe('telling everybody', () => {
    it('tells a player once the rules have stayed so for a moment, in one notice of what changed', () => {
      const view = setup('PLAYER');
      view.set(settings({ playersFrozen: true }));
      vi.advanceTimersByTime(RULES_NOTICE_DELAY_MS / 2);
      view.set(settings({ playersFrozen: true, playersDraw: false }));
      vi.advanceTimersByTime(RULES_NOTICE_DELAY_MS - 1);
      expect(view.notices()).toEqual([]);

      vi.advanceTimersByTime(1);
      expect(view.notices().map((n) => [n.text, n.action])).toEqual([
        ["The GM paused the players' moves and turned drawing off.", null],
      ]);
    });

    it('tells nothing of the rules found on arriving, nor of a rule turned off and on again', () => {
      const view = setup('PLAYER', settings({ playersFrozen: true }));
      vi.advanceTimersByTime(RULES_NOTICE_DELAY_MS * 2);
      view.set(settings({ playersFrozen: true, playersDraw: false }));
      view.set(settings({ playersFrozen: true }));
      vi.advanceTimersByTime(RULES_NOTICE_DELAY_MS);
      expect(view.notices()).toEqual([]);
    });

    it('tells the GM too, with Undo putting back what changed', () => {
      const view = setup('GM');
      providedBoardActions().takeChangedRules.mockReturnValue(true);
      view.set(settings({ playersFrozen: true, playersDraw: false }));
      vi.advanceTimersByTime(RULES_NOTICE_DELAY_MS);

      const [notice] = view.notices();
      expect(notice.text).toBe("You paused the players' moves and turned drawing off.");
      expect(notice.action?.label).toBe('Undo');
      notice.action!.run();
      expect(view.changes).toEqual([{ playersFrozen: false, playersDraw: true }]);
    });

    it('does not tell a GM that they made a change another GM made', () => {
      const view = setup('GM');
      view.set(settings({ playersFrozen: true }));
      vi.advanceTimersByTime(RULES_NOTICE_DELAY_MS);
      expect(view.notices().map((n) => [n.text, n.action?.label])).toEqual([
        ["A GM paused the players' moves.", 'Undo'],
      ]);
    });

    it('tells the players that the GM is away when the moves are paused, and only then', () => {
      const view = setup('PLAYER');
      view.fixture.componentRef.setInput('gmAway', true);
      view.set(settings({ playersFrozen: true }));
      vi.advanceTimersByTime(RULES_NOTICE_DELAY_MS);
      view.set(settings({ playersFrozen: true, playersDraw: false }));
      vi.advanceTimersByTime(RULES_NOTICE_DELAY_MS);
      expect(view.notices().map((n) => n.text)).toEqual([
        "The GM is away for a moment and paused the players' moves.",
        'The GM turned drawing off.',
      ]);
    });
  });
});
