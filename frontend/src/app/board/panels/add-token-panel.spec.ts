import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { NewToken, Participant } from '../../core/models';
import { AddTokenPanel } from './add-token-panel';

const alice: Participant = { id: 'alice', displayName: 'Alice', role: 'PLAYER' };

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

  it('gives players only a name and colour, and never sends an owner or a type choice', () => {
    const { emitted, root } = setup(false);
    expect(root.textContent).not.toContain('Controlled by');
    expect(root.textContent).not.toContain('Type');
    expect(emitted).toMatchObject([
      { type: 'PC', label: 'Pip', ownerParticipantId: null, image: null },
    ]);
  });
});
