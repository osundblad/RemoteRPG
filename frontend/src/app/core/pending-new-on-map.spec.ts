import { describe, expect, it } from 'vitest';
import { PendingNewOnMap } from './pending-new-on-map';

describe('PendingNewOnMap', () => {
  const file = new File(['name: Pip'], 'pip.yaml');
  const chest = {
    name: 'Chest',
    description: null,
    width: 1,
    height: 1,
    round: false,
    color: null,
  };

  it('hands a sheet file or an object over once', () => {
    const pending = new PendingNewOnMap();
    expect(pending.takeSheet()).toBeNull();
    expect(pending.takeObject()).toBeNull();

    pending.setSheet(file);
    expect(pending.takeSheet()).toBe(file);
    expect(pending.takeSheet()).toBeNull();

    pending.setObject(chest);
    expect(pending.hasObject()).toBe(true);
    expect(pending.takeObject()).toBe(chest);
    expect(pending.hasObject()).toBe(false);
    expect(pending.takeObject()).toBeNull();
  });

  it('reads what a form made: a sheet as a file of its own, an object at once', async () => {
    const pending = new PendingNewOnMap();
    expect(pending.setMade('NPC', 'type: NPC\n', 'orc.yaml')).toEqual([]);
    expect(pending.hasSheet()).toBe(true);
    const sheet = pending.takeSheet();
    expect(sheet?.name).toBe('orc.yaml');
    expect(await sheet?.text()).toBe('type: NPC\n');

    expect(pending.setMade('OBJECT', 'type: Object\nname: Chest\n', 'chest.yaml')).toEqual([]);
    expect(pending.takeObject()?.name).toBe('Chest');

    expect(pending.setMade('OBJECT', 'type: "Object', 'chest.yaml')).not.toEqual([]);
    expect(pending.hasObject()).toBe(false);
  });

  it('keeps only the latest, whichever it is', () => {
    const pending = new PendingNewOnMap();
    pending.setSheet(file);
    pending.setObject(chest);
    expect(pending.takeSheet()).toBeNull();

    pending.setSheet(file);
    expect(pending.hasObject()).toBe(false);
  });
});
