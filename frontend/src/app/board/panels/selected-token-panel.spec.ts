import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Participant, Token } from '../../core/models';
import { SelectedTokenPanel } from './selected-token-panel';

const alice: Participant = { id: 'alice', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED' };

const npc: Token = {
  id: 'n1',
  type: 'NPC',
  label: 'Goblin',
  description: 'Guards the gate',
  x: 0,
  y: 0,
  color: '#00ff00',
  ownerParticipantId: null,
  imageId: null,
  visionRadius: 6,
};

function setup(token: Token | null, isGm = true) {
  const fixture = TestBed.createComponent(SelectedTokenPanel);
  fixture.componentRef.setInput('token', token);
  fixture.componentRef.setInput('players', [alice]);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const field = (el: HTMLElement, label: string) => {
  const wrap = Array.from(el.querySelectorAll('label')).find((l) =>
    l.textContent?.trim().startsWith(label),
  );
  return wrap?.querySelector('input, textarea') as HTMLInputElement | HTMLTextAreaElement;
};

describe('SelectedTokenPanel', () => {
  it('prefills the name and description and emits both together on change', () => {
    const { fixture, el } = setup(npc);
    const edits: { tokenId: string; label: string; description: string }[] = [];
    fixture.componentInstance.edited.subscribe((e) => edits.push(e));

    const name = field(el, 'Name') as HTMLInputElement;
    expect(name.value).toBe('Goblin');
    name.value = 'Orc';
    name.dispatchEvent(new Event('change'));
    expect(edits).toEqual([{ tokenId: 'n1', label: 'Orc', description: 'Guards the gate' }]);

    const desc = field(el, 'Description') as HTMLTextAreaElement;
    expect(desc.value).toBe('Guards the gate');
    desc.value = 'Angry';
    desc.dispatchEvent(new Event('change'));
    expect(edits[1]).toEqual({ tokenId: 'n1', label: 'Orc', description: 'Angry' });
  });

  it('does not emit when nothing changed, and ignores a blank name', () => {
    const { fixture, el } = setup(npc);
    const edits: unknown[] = [];
    fixture.componentInstance.edited.subscribe((e) => edits.push(e));
    const name = field(el, 'Name') as HTMLInputElement;
    name.value = 'Goblin';
    name.dispatchEvent(new Event('change'));
    name.value = '   ';
    name.dispatchEvent(new Event('change'));
    expect(edits).toEqual([]);
  });

  it('offers to clear the picture only when there is one', () => {
    const withPic = setup({ ...npc, imageId: 'img1' });
    const cleared: string[] = [];
    withPic.fixture.componentInstance.pictureCleared.subscribe((id) => cleared.push(id));
    const button = [...withPic.el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Remove picture',
    ) as HTMLButtonElement;
    expect(button).toBeTruthy();
    button.click();
    expect(cleared).toEqual(['n1']);

    const noPic = setup(npc);
    expect(
      [...noPic.el.querySelectorAll('button')].some(
        (b) => b.textContent?.trim() === 'Remove picture',
      ),
    ).toBe(false);
  });

  it('emits the chosen color when the color picker changes', () => {
    const { fixture, el } = setup(npc);
    const colors: { tokenId: string; color: string }[] = [];
    fixture.componentInstance.colorChange.subscribe((c) => colors.push(c));
    const color = field(el, 'Color') as HTMLInputElement;
    expect(color.value).toBe('#00ff00');
    color.value = '#ff00ff';
    color.dispatchEvent(new Event('change'));
    expect(colors).toEqual([{ tokenId: 'n1', color: '#ff00ff' }]);
  });

  it('lets a player edit the name, color and picture but hides GM-only controls', () => {
    const { el } = setup(
      { ...npc, type: 'PC', ownerParticipantId: 'alice', imageId: 'img1' },
      false,
    );
    expect(field(el, 'Name')).toBeTruthy();
    expect(field(el, 'Color')).toBeTruthy();
    expect(field(el, 'Picture')).toBeTruthy();
    // No description, no "Controlled by", no vision, no remove-from-board for a player.
    expect(field(el, 'Description')).toBeFalsy();
    expect(field(el, 'Controlled by')).toBeFalsy();
    expect(field(el, 'Vision')).toBeFalsy();
    expect([...el.querySelectorAll('button')].map((b) => b.textContent?.trim())).not.toContain(
      'Remove from board',
    );
    // They can still clear their own picture.
    expect(
      [...el.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Remove picture'),
    ).toBe(true);
  });

  it('prompts to select when nothing is selected', () => {
    const { el } = setup(null);
    expect(el.textContent).toContain('Click a token to select it');
  });
});
