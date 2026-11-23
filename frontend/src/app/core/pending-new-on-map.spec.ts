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

  it('keeps only the latest, whichever it is', () => {
    const pending = new PendingNewOnMap();
    pending.setSheet(file);
    pending.setObject(chest);
    expect(pending.takeSheet()).toBeNull();

    pending.setSheet(file);
    expect(pending.hasObject()).toBe(false);
  });
});
