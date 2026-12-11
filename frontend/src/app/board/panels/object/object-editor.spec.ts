import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { provideBoardActions } from '../../../../testing/board-actions';
import { mapObject } from '../../../../testing/pixi-board';
import { MapObject } from '../../../core/models';
import { ObjectEditor, objectCommand } from './object-editor';

const crate = mapObject({ id: 'o1', name: 'Crate', description: 'Old.', rotation: 30 });

describe('objectCommand', () => {
  it('keeps every field of the object but the ones changed', () => {
    expect(objectCommand(crate, { revealed: false })).toEqual({
      objectId: 'o1',
      name: 'Crate',
      imageId: crate.imageId,
      width: crate.width,
      height: crate.height,
      playersCanMove: crate.playersCanMove,
      locked: crate.locked,
      revealed: false,
      blocksVision: crate.blocksVision,
      round: crate.round,
      color: crate.color,
      description: 'Old.',
      visionLimit: crate.visionLimit,
      opacity: crate.opacity,
      overheadImageId: crate.overheadImageId,
      light: null,
    });
  });

  it('sends an object without a name or description with empty ones', () => {
    const command = objectCommand(
      { ...crate, name: null, description: null } as unknown as MapObject,
      {},
    );
    expect([command.name, command.description]).toEqual(['', '']);
  });
});

describe('ObjectEditor', () => {
  function create(object: MapObject = crate) {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(ObjectEditor);
    const root = fixture.nativeElement as HTMLElement;
    document.body.append(root); // attached, so the editor can take the focus as it opens
    fixture.componentRef.setInput('object', object);
    fixture.detectChanges();
    const field = (text: string) =>
      [...root.querySelectorAll('label')]
        .find((l) => l.textContent?.trim().startsWith(text))
        ?.querySelector('input, textarea') as HTMLInputElement;
    const change = (input: HTMLInputElement, value: string | boolean) => {
      if (typeof value === 'boolean') {
        input.checked = value;
      } else {
        input.value = value;
      }
      input.dispatchEvent(new Event('change'));
    };
    return { fixture, root, actions, field, change };
  }

  it('renames the object when the name is left, keeping the old name for a blank one', () => {
    const { field, change, actions } = create();
    const name = field('Name');

    change(name, '  Crate  ');
    expect(actions.updateObject).not.toHaveBeenCalled();
    change(name, '   ');
    expect(name.value).toBe('Crate');
    expect(actions.updateObject).not.toHaveBeenCalled();
    change(name, ' Chest ');

    expect(actions.updateObject).toHaveBeenCalledWith(objectCommand(crate, { name: 'Chest' }));
  });

  it('sends a description only when it changed', () => {
    const { field, change, actions } = create();

    change(field('Description'), ' Old. ');
    change(field('Description'), 'New.');

    expect(actions.updateObject).toHaveBeenCalledTimes(1);
    expect(actions.updateObject).toHaveBeenCalledWith(
      objectCommand(crate, { description: 'New.' }),
    );
  });

  it('lets players move it, locks it, shows it to them and makes it block vision with its checkboxes', () => {
    const { field, change, actions } = create();

    change(field('Players can move and turn it'), true);
    change(field('Locked in place'), true);
    change(field('Shown to the players'), false);
    change(field('Blocks field of vision'), true);

    expect(actions.updateObject.mock.calls.map(([command]) => command)).toEqual([
      objectCommand(crate, { playersCanMove: true }),
      objectCommand(crate, { locked: true }),
      objectCommand(crate, { revealed: false }),
      objectCommand(crate, { blocksVision: true }),
    ]);
  });

  it('turns the object only when the rotation changed, writing it back within one turn', () => {
    const { field, change, actions } = create();
    const rotation = field('Rotation');

    change(rotation, '390');
    expect(rotation.value).toBe('30');
    change(rotation, '-90.123');

    expect(rotation.value).toBe('269.88');
    expect(actions.rotateObjectTo).toHaveBeenCalledTimes(1);
    expect(actions.rotateObjectTo).toHaveBeenCalledWith('o1', 269.88);
  });

  it('heads the editor with the object’s name and puts the focus on the name as it opens', async () => {
    const { fixture, root, field } = create();
    await fixture.whenStable();

    expect(root.querySelector('legend')?.textContent?.trim()).toBe('Edit Crate');
    expect(document.activeElement).toBe(field('Name'));
    root.remove();
  });

  it('closes with Done', () => {
    const { fixture, root } = create();
    let done = 0;
    fixture.componentInstance.done.subscribe(() => done++);

    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Done')!.click();

    expect(done).toBe(1);
    root.remove();
  });

  const torch = { range: 4, color: '#ffcc88', intensity: 1, shadows: true, lit: true };

  it('gives an object light', () => {
    const { actions, field, change } = create();
    change(field('Gives light'), true);
    expect(actions.updateObject.mock.calls.at(-1)![0].light).toEqual(torch);
  });

  it('puts the light away from an object that becomes darkness', () => {
    const { actions, field, change } = create({ ...crate, light: torch });
    change(field('Darkness'), true);
    expect(actions.updateObject.mock.calls.at(-1)![0]).toMatchObject({
      visionLimit: 0,
      light: null,
    });
  });

  it("shows how far is seen inside darkness in the map's unit", () => {
    const { root } = create({ ...crate, visionLimit: 2 });
    const label = [...root.querySelectorAll('label')]
      .map((l) => l.textContent!.replace(/\s+/g, ' ').trim())
      .find((t) => t.startsWith('Vision inside'));
    expect(label).toBe('Vision inside (squares) · 3 m');
  });

  it('offers darkness no light', () => {
    expect(create({ ...crate, visionLimit: 2 }).field('Gives light')).toBeUndefined();
  });
});
