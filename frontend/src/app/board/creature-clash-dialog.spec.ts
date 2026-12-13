import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { CreatureLibrary } from '../core/creature-library';
import { Creature } from '../core/models';
import { CreatureClashDialog } from './creature-clash-dialog';
import { CreatureClash, CreatureSaving } from './creature-saving';

const orc = { id: 'c1', name: 'Orc', form: '' } as Creature;

describe('CreatureClashDialog', () => {
  const setup = (library: Creature[] = [orc]) => {
    const clash = signal<CreatureClash | null>({ creature: { ...orc, id: null }, existing: orc });
    const saving = {
      clash,
      replace: vi.fn(async () => clash.set(null)),
      saveAs: vi.fn(async (_name: string) => clash.set(null)),
      cancel: vi.fn(() => clash.set(null)),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: CreatureSaving, useValue: saving },
        { provide: CreatureLibrary, useValue: { creatures: () => library } },
      ],
    });
    const fixture = TestBed.createComponent(CreatureClashDialog);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
    const type = (text: string) => {
      const field = root.querySelector('input') as HTMLInputElement;
      field.value = text;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, root, saving, clash, button, type };
  };

  it('asks whether to replace the creature of the name, and replaces it', () => {
    const { root, saving, button } = setup();
    expect(root.querySelector('h2')?.textContent).toContain('Replace Orc in the library?');
    expect(root.textContent).toContain('The creature library already has a creature named Orc.');
    expect(
      [...root.querySelectorAll('app-modal-actions button')].map((b) => b.textContent?.trim()),
    ).toEqual(['Cancel', 'Save as…', 'Replace']);

    button('Replace')!.click();
    expect(saving.replace).toHaveBeenCalled();
  });

  it('warns that replacing a creature that rolls makes every later one the same, offering Save as… first', () => {
    const { root, saving, clash, fixture } = setup();
    clash.set({
      creature: { ...orc, id: null },
      existing: { ...orc, form: 'stats:\n  STR: ${3T6}\n' },
    });
    fixture.detectChanges();
    expect(root.textContent).toContain(
      "Orc rolls its values. Replacing it saves this NPC's numbers, and every Orc added later is the same.",
    );
    const actions = [...root.querySelectorAll('app-modal-actions button')];
    expect(actions.map((b) => b.textContent?.trim())).toEqual(['Cancel', 'Replace', 'Save as…']);
    expect(actions[2].classList).toContain('primary');
    (actions[1] as HTMLButtonElement).click();
    expect(saving.replace).toHaveBeenCalled();
  });

  it('shows nothing while no creature waits, and Cancel drops the one waiting', () => {
    const { fixture, root, saving, clash, button } = setup();
    button('Cancel')!.click();
    expect(saving.cancel).toHaveBeenCalled();
    fixture.detectChanges();
    expect(root.querySelector('app-modal')).toBeNull();
    expect(clash()).toBeNull();
  });

  it('saves under another name, refusing one that ends in a number or that the library has', async () => {
    const { fixture, root, saving, button, type } = setup([
      orc,
      { ...orc, id: 'c2', name: 'Orc chief' },
    ]);
    button('Save as…')!.click();
    fixture.detectChanges();
    const field = root.querySelector('input') as HTMLInputElement;
    expect(field.value).toBe('Orc ');
    expect(document.activeElement).toBe(field);

    type('Orc 2');
    button('Save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain("can't end in a number");

    type('orc CHIEF');
    expect(root.querySelector('[role=alert]')).toBeNull(); // typing takes the problem away
    button('Save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain(
      'The library already has a creature named orc CHIEF.',
    );

    type('  ');
    expect(button('Save')!.disabled).toBe(true);

    type(' Orc captain ');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    expect(saving.saveAs).toHaveBeenCalledWith('Orc captain');
    expect(saving.saveAs).toHaveBeenCalledTimes(1);
  });

  it("keeps the dialog with the server's reason when it refuses the name", async () => {
    const { fixture, root, saving, button, type } = setup();
    saving.saveAs.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 400, error: { message: 'Too long' } }),
    );
    button('Save as…')!.click();
    fixture.detectChanges();
    type('Orc chief');
    button('Save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Too long');
    expect(root.querySelector('input')).not.toBeNull();
  });
});
