import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ImportableToken, NewToken, Participant } from '../../core/models';
import { AddTokenPanel } from './add-token-panel';

const alice: Participant = { id: 'alice', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED' };

function setup(isGm: boolean) {
  const fixture = TestBed.createComponent(AddTokenPanel);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('players', [alice]);
  fixture.detectChanges();
  const emitted: NewToken[] = [];
  fixture.componentInstance.tokenAdded.subscribe((t) => emitted.push(t));
  const root = fixture.nativeElement as HTMLElement;
  const name = root.querySelector('input[maxlength]') as HTMLInputElement;
  name.value = 'Pip';
  name.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  (root.querySelector('button') as HTMLButtonElement).click();
  return { emitted, root };
}

describe('AddTokenPanel', () => {
  it('lets the game master pick the owner, defaulting to the first player', () => {
    const { emitted, root } = setup(true);
    expect(root.textContent).toContain('Controlled by');
    expect(emitted).toMatchObject([{ type: 'PC', label: 'Pip', ownerParticipantId: 'alice' }]);
  });

  it('gives players only a name and color, and never sends an owner or a type choice', () => {
    const { emitted, root } = setup(false);
    expect(root.textContent).not.toContain('Controlled by');
    expect(root.textContent).not.toContain('Type');
    expect(emitted).toMatchObject([
      { type: 'PC', label: 'Pip', ownerParticipantId: null, image: null },
    ]);
  });

  it('lets the GM copy chosen tokens from other maps, and hides the box for players', () => {
    const importable: ImportableToken[] = [
      { id: 'a', label: 'Rat', type: 'NPC', mapName: 'Cave' },
      { id: 'b', label: 'Bat', type: 'NPC', mapName: 'Cave' },
    ];
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('importable', importable);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const imported: string[][] = [];
    fixture.componentInstance.tokensImported.subscribe((ids) => imported.push(ids));

    expect(root.textContent).toContain('Copy from other maps');
    const boxes = root.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    expect(boxes.length).toBe(2);
    const copy = [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Copy to this map',
    ) as HTMLButtonElement;
    expect(copy.disabled).toBe(true);

    boxes[1].click();
    fixture.detectChanges();
    expect(copy.disabled).toBe(false);
    copy.click();
    expect(imported).toEqual([['b']]);
  });

  it('shows no import box for players', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', false);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('importable', [
      { id: 'a', label: 'Rat', type: 'NPC', mapName: 'Cave' },
    ]);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain(
      'Copy from other maps',
    );
  });
});
