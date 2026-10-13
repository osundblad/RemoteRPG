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

const dormantPc: Token = {
  ...npc,
  id: 'pc1',
  type: 'PC',
  visionRadius: 0,
};

function setup(token: Token | null, isGm = true, canRemove = isGm) {
  const fixture = TestBed.createComponent(SelectedTokenPanel);
  fixture.componentRef.setInput('token', token);
  fixture.componentRef.setInput('players', [alice]);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('canRemove', canRemove);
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

  it('lets the GM activate standard vision for a dormant PC', () => {
    const { fixture, el } = setup(dormantPc);
    const changes: { tokenId: string; visionRadius: number }[] = [];
    fixture.componentInstance.visionChange.subscribe((change) => changes.push(change));

    expect(el.textContent).toContain('Vision is inactive while the radius is 0.');
    const activate = [...el.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Activate vision (6 squares)',
    ) as HTMLButtonElement;
    expect(activate).toBeTruthy();

    activate.click();
    expect(changes).toEqual([{ tokenId: 'pc1', visionRadius: 6 }]);
  });

  it('only offers dormant vision activation to the GM for a zero-vision PC', () => {
    const active = setup({ ...dormantPc, visionRadius: 6 });
    expect(active.el.textContent).not.toContain('Vision is inactive');
    expect(active.el.textContent).not.toContain('Activate vision');

    const player = setup(dormantPc, false);
    expect(player.el.textContent).not.toContain('Vision is inactive');
    expect(player.el.textContent).not.toContain('Activate vision');
  });

  it('keeps the numeric vision field available for custom radii and deactivation', () => {
    const { fixture, el } = setup({ ...dormantPc, visionRadius: 6 });
    const changes: { tokenId: string; visionRadius: number }[] = [];
    fixture.componentInstance.visionChange.subscribe((change) => changes.push(change));
    const vision = field(el, 'Vision') as HTMLInputElement;

    vision.value = '12';
    vision.dispatchEvent(new Event('change'));
    vision.value = '0';
    vision.dispatchEvent(new Event('change'));

    expect(changes).toEqual([
      { tokenId: 'pc1', visionRadius: 12 },
      { tokenId: 'pc1', visionRadius: 0 },
    ]);
  });

  it('lets a player edit the name, color and picture but hides GM-only controls', () => {
    const { el } = setup(
      { ...npc, type: 'PC', ownerParticipantId: 'alice', imageId: 'img1' },
      false,
    );
    expect(field(el, 'Name')).toBeTruthy();
    expect(field(el, 'Color')).toBeTruthy();
    expect(el.querySelector('app-image-selector input[type=file]')).toBeTruthy();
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

  it('offers a player the remove button when they may remove the token', () => {
    const { fixture, el } = setup(
      { ...npc, type: 'PC', ownerParticipantId: 'alice' },
      false,
      true,
    );
    const removed: string[] = [];
    fixture.componentInstance.removed.subscribe((id) => removed.push(id));
    const button = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Remove from board',
    ) as HTMLButtonElement;

    button.click();

    expect(removed).toEqual(['n1']);
    expect(field(el, 'Description')).toBeFalsy();
  });

  it('prompts to select when nothing is selected', () => {
    const { el } = setup(null);
    expect(el.textContent).toContain('Click a token to select it');
  });
});
